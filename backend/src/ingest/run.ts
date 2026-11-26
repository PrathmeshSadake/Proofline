import fs from "fs";
import path from "path";
import { config } from "../config";
import { db } from "../db";
import { redis } from "../redis";
import { chunkDocument } from "./chunk";
import { embedTexts } from "./embed";
import { parseFile } from "./parse";
import { deleteDoc, prepareIndex, retireDoc, upsertChunks } from "./qdrant";

type Job = {
  sourceUri: string; // "inbox/company/handbook.md"
  aclRoles: string[]; // already chosen by the folder in worker.ts
  deleted?: boolean; // true when the watcher saw the file disappear.
};

export async function consumeForever(): Promise<void> {
  await prepareIndex();
  for (;;) {
    const item = await redis.brpop("inbox:jobs", 0);
    if (!item) continue;
    const job = JSON.parse(item[1]) as Job;
    try {
      if (job.deleted) await removeDocument(job);
      else await ingestDocument(job);
    } catch (error) {
      console.error(`ingest failed ${job.sourceUri}`, error);
      await db.query(
        `update documents set status = 'failed', updated_at = now() where source_uri = $1`,
        [job.sourceUri],
      );
    }
  }
}

async function ingestDocument(job: Job): Promise<void> {
  const relative = job.sourceUri.replace(/^inbox\//, "");
  const fullPath = path.join(config.inboxDir, relative);
  const row = await db.query<{ doc_id: string; version: number }>(
    `select doc_id, version from documents where source_uri = $1`,
    [job.sourceUri],
  );
  const docId = row.rows[0]?.doc_id;
  const version = row.rows[0]?.version ?? 1;
  if (!docId) return; // the watcher always inserts the row first.

  await db.query(
    `update documents set status = 'parsing', updated_at = now() where doc_id = $1`,
    [docId],
  );
  const parsed = await parseFile(fullPath);
  const { children, parents, dropped } = chunkDocument(parsed, docId, version);

  const totalChars = parsed.blocks.reduce((sum, block) => sum + block.text.length, 0);
  const droppedChars = dropped.reduce(
    (sum, item) => sum + (parsed.blocks[item.index]?.text.length ?? 0),
    0,
  );
  const loss = totalChars === 0 ? 1 : droppedChars / totalChars;
  if (loss > 0.3) {
    await db.query(
      `update documents set status = 'needs_review', updated_at = now() where doc_id = $1`,
      [docId],
    );
    console.log(
      `${job.sourceUri} needs review. Dropped ${droppedChars} of ${totalChars} characters.`,
    );
    return; // do not index a file that lost more than 30 percent of its text.
  }

  await retireDoc(docId); // previous points for this doc_id are no longer is_latest.

  const vectors: number[][] = [];
  for (let i = 0; i < children.length; i += 64) {
    const batch = children.slice(i, i + 64).map((child) => child.embedText);
    vectors.push(...(await embedTexts(batch)));
  }

  await upsertChunks({
    docId,
    version,
    sourceUri: job.sourceUri,
    aclRoles: job.aclRoles,
    children,
    vectors,
  });

  await db.query(`delete from chunk_parents where doc_id = $1`, [docId]);
  for (const parent of parents) {
    await db.query(
      `insert into chunk_parents (parent_id, doc_id, text) values ($1, $2, $3)`,
      [parent.parentId, docId, parent.text],
    );
  }

  await db.query(
    `update documents set status = 'indexed', updated_at = now() where doc_id = $1`,
    [docId],
  );
  console.log(
    `indexed ${job.sourceUri} version ${version} chunks ${children.length}`,
  );
}

async function removeDocument(job: Job): Promise<void> {
  const row = await db.query<{ doc_id: string }>(
    `select doc_id from documents where source_uri = $1`,
    [job.sourceUri],
  );
  const docId = row.rows[0]?.doc_id;
  if (!docId) return;
  await deleteDoc(docId);
  await db.query(`delete from chunk_parents where doc_id = $1`, [docId]);
  console.log(`removed points for ${job.sourceUri}`);
}

void fs;
