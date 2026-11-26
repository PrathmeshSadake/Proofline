import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import express from "express";
import { isRole } from "./access";
import { auth } from "./auth";
import { config } from "./config";
import { db, waitForPostgres } from "./db";
import { redis, waitForRedis } from "./redis";
import { answerQuestion } from "./retrieval/pipeline";
const app = express();

// Better Auth reads the raw body. Keep this ahead of any JSON parser.
app.all("/api/auth/*", toNodeHandler(auth));
app.use(express.json());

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

app.get("/api/documents", async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    const role = session?.user.role;
    if (!session || typeof role !== "string" || !isRole(role)) {
      res.status(401).json({ error: "sign in required" });
      return;
    }
    if (role !== "admin") {
      res.status(403).json({ error: "admin only" });
      return;
    }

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

function chatFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/ENOTFOUND|ECONNREFUSED|fetch failed|Connection error/i.test(message)) {
    return "The model gateway is not running, so this question cannot be answered yet.";
  }
  return "Could not answer that question.";
}

app.post("/api/chat", async (req, res) => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  const role = session?.user.role;
  if (!session || typeof role !== "string" || !isRole(role)) {
    res.status(401).json({ error: "sign in required" });
    return;
  }
  const question =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) {
    res.status(400).json({ error: "question is required" });
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const send = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const reply = await answerQuestion(question, role, (text) => {
      send({ type: "token", text });
    });
    send({ type: "sources", sources: reply.sources });
    send({ type: "done" });
  } catch (error) {
    console.error(error);
    send({ type: "error", message: chatFailure(error) });
  } finally {
    res.end();
  }
});

async function ensureAuthSchema(): Promise<void> {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
}

async function ensureAdmin(): Promise<void> {
  if (!config.adminEmail || !config.adminPassword) return;
  const existing = await db.query(`select id from "user" where email = $1`, [
    config.adminEmail,
  ]);
  if (existing.rowCount) return;
  await auth.api.signUpEmail({
    body: {
      email: config.adminEmail,
      password: config.adminPassword,
      name: "Admin",
    },
  });
  await db.query(`update "user" set role = 'admin' where email = $1`, [
    config.adminEmail,
  ]);
  console.log(`created admin ${config.adminEmail}`);
}

async function main(): Promise<void> {
  await waitForPostgres();
  await waitForRedis();
  await ensureAuthSchema();
  await ensureAdmin();
  app.listen(config.port, "0.0.0.0", () => {
    console.log(`api listening on ${config.port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
