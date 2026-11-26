import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { accessForRelativePath } from "./access";
import { config } from "./config";
import { db, waitForPostgres } from "./db";
import { redis, waitForRedis } from "./redis";
import { consumeForever } from "./ingest/run";

type Stamp = { size: number; mtimeMs: number };

const seen = new Map<string, Stamp>();

function docId(sourceUri: string): string {
  return createHash("sha1").update(sourceUri).digest("hex").slice(0, 24);
}

async function markDeleted(filename: string): Promise<void> {
  await db.query(
    `update documents set status = 'deleted', updated_at = now() where source_uri = $1`,
    [`inbox/${filename}`],
  );
  await redis.lpush(
    "inbox:jobs",
    JSON.stringify({
      sourceUri: `inbox/${filename}`,
      aclRoles: [],
      deleted: true,
    }),
  );
  seen.delete(filename);
}

async function ensureAccessColumns(): Promise<void> {
  await db.query(
    `update users set role = 'employee' where role not in ('employee', 'hr', 'admin')`,
  );
  await db.query(
    `alter table users drop constraint if exists users_role_check`,
  );
  await db.query(
    `alter table users add constraint users_role_check check (role in ('employee', 'hr', 'admin'))`,
  );
  await db.query(`alter table users alter column role set default 'employee'`);
  await db.query(
    `alter table documents add column if not exists sensitivity text`,
  );
  await db.query(
    `alter table documents add column if not exists acl_roles text[] not null default '{}'`,
  );
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(full, relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

async function consider(relativePath: string): Promise<void> {
  const fullPath = path.join(config.inboxDir, relativePath);
  const stat = await fs.promises.stat(fullPath);
  if (!stat.isFile()) return;

  const prev = seen.get(relativePath);
  if (prev && prev.size === stat.size && prev.mtimeMs === stat.mtimeMs) return;

  const hash = createHash("sha256")
    .update(await fs.promises.readFile(fullPath))
    .digest("hex");
  seen.set(relativePath, { size: stat.size, mtimeMs: stat.mtimeMs });

  const sourceUri = `inbox/${relativePath}`;
  const existing = await db.query<{ content_hash: string | null }>(
    `select content_hash from documents where source_uri = $1`,
    [sourceUri],
  );
  if (existing.rows[0]?.content_hash === hash) return;

  const access = accessForRelativePath(relativePath);
  await db.query(
    `insert into documents (doc_id, source_uri, filename, content_hash, size_bytes, status, sensitivity, acl_roles)
     values ($1, $2, $3, $4, $5, 'queued', $6, $7)
     on conflict (source_uri) do update
       set content_hash = excluded.content_hash,
           size_bytes = excluded.size_bytes,
           sensitivity = excluded.sensitivity,
           acl_roles = excluded.acl_roles,
           version = documents.version + 1,
           status = 'queued',
           updated_at = now()`,
    [
      docId(sourceUri),
      sourceUri,
      relativePath,
      hash,
      stat.size,
      access.sensitivity,
      access.roles,
    ],
  );
  await redis.lpush(
    "inbox:jobs",
    JSON.stringify({
      sourceUri,
      sensitivity: access.sensitivity,
      aclRoles: access.roles,
    }),
  );
  console.log(`queued ${sourceUri} for ${access.roles.join(",")}`);
}

async function tick(): Promise<void> {
  const names = await listFiles(config.inboxDir);
  const live = new Set(names);

  for (const name of names) {
    try {
      await consider(name);
    } catch (error) {
      console.error(`skip ${name}`, error);
    }
  }

  for (const name of seen.keys()) {
    if (!live.has(name)) await markDeleted(name);
  }
}

async function main(): Promise<void> {
  await fs.promises.mkdir(config.inboxDir, { recursive: true });
  await waitForPostgres();
  await waitForRedis();
  await ensureAccessColumns();
  await tick();
  setInterval(() => {
    tick().catch((error: unknown) => console.error(error));
  }, 2000);
  console.log(`watching ${config.inboxDir}`);
  await consumeForever();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
