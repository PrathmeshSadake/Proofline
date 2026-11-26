import OpenAI from "openai";
import { config } from "../config";

const client = new OpenAI({
  apiKey: config.gatewayKey || "missing",
  baseURL: config.llmBaseUrl, // http://langfuse-ai-gateway:3031/openai/v1 inside Docker Compose.
});

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const response = await client.embeddings.create({
    model: config.embedModel,
    input: texts,
  });
  return response.data
    .sort((a, b) => a.index - b.index)
    .map((row) => row.embedding);
}
