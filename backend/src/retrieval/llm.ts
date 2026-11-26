import OpenAI from "openai";
import { config } from "../config";

const client = new OpenAI({
  apiKey: config.gatewayKey || "missing",
  baseURL: config.llmBaseUrl,
});

export function parseJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("model did not return json");
    return JSON.parse(match[0]);
  }
}

export async function chatJson(system: string, user: string): Promise<unknown> {
  const completion = await client.chat.completions.create({
    model: config.chatModel,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return parseJson(completion.choices[0]?.message?.content ?? "{}");
}

export async function streamChat(
  system: string,
  user: string,
  onToken: (text: string) => void,
): Promise<string> {
  const stream = await client.chat.completions.create({
    model: config.chatModel,
    temperature: 0,
    stream: true,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  let answer = "";
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content ?? "";
    if (!text) continue;
    answer += text;
    onToken(text);
  }
  return answer.trim();
}
