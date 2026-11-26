export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgresql://postgres:Prathmesh@127.0.0.1:5434/app",
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6380/0",
  qdrantUrl: process.env.QDRANT_URL ?? "http://127.0.0.1:6333",
  inboxDir: process.env.INBOX_DIR ?? "data/inbox",
  llmBaseUrl: process.env.LLM_BASE_URL ?? "http://127.0.0.1:3031/openai/v1",
  gatewayKey: process.env.GATEWAY_KEY ?? "",
  chatModel: process.env.CHAT_MODEL ?? "gpt-4.1-mini",
  embedModel: process.env.EMBED_MODEL ?? "text-embedding-3-small",
  rerankModel: process.env.RERANK_MODEL ?? "Xenova/ms-marco-MiniLM-L-6-v2",
  authSecret:
    process.env.BETTER_AUTH_SECRET || process.env.JWT_SECRET || "change-me",
  authUrl: process.env.BETTER_AUTH_URL ?? "http://localhost",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  allowSignup: process.env.ALLOW_SIGNUP !== "false",
  adminEmail: process.env.ADMIN_EMAIL ?? "",
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
};
