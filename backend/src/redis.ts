import Redis from "ioredis";
import { config } from "./config";

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 2 });

export async function waitForRedis(): Promise<void> {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      if ((await redis.ping()) === "PONG") return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error("Redis did not become ready");
}
