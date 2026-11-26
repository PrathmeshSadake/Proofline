import express from "express";
import { config } from "./config";
import { db, waitForPostgres } from "./db";
import { redis, waitForRedis } from "./redis";

const app = express();

app.get("/api/health", async (_req, res) => {
  const checks = { postgres: false, redis: false, qdrant: false };

  try {
    await db.query("select 1");
    checks.postgres = true;
  } catch {
    checks.postgres = false;
  }

  try {
    checks.redis = (await redis.ping()) === "PONG";
  } catch {
    checks.redis = false;
  }

  try {
    const response = await fetch(`${config.qdrantUrl}/readyz`);
    checks.qdrant = response.ok;
  } catch {
    checks.qdrant = false;
  }

  res.json({ ok: checks.postgres && checks.redis && checks.qdrant, checks });
});

app.get("/api/documents", async (_req, res) => {
  try {
    const { rows } = await db.query(
      `select doc_id, filename, status, sensitivity, acl_roles, size_bytes, updated_at
       from documents
       where status <> 'deleted'
       order by filename`,
    );
    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "could not list documents" });
  }
});

async function main(): Promise<void> {
  await waitForPostgres();
  await waitForRedis();
  app.listen(config.port, "0.0.0.0", () => {
    console.log(`api listening on ${config.port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
