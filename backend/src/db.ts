import { Pool } from "pg";
import { config } from "./config";

export const db = new Pool({ connectionString: config.databaseUrl });

export async function waitForPostgres(): Promise<void> {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await db.query("select 1");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error("Postgres did not become ready");
}
