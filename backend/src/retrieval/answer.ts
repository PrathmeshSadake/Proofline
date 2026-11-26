import { streamChat } from "./llm";
import { Hit } from "./retrieve";

export const NOT_FOUND = "I can't find this in the documents you are allowed to read.";

export type Source = { section: string; page: number | null; sourceUri: string };

export function sourcesFrom(hits: Hit[]): Source[] {
  return hits.map((hit) => ({
    section: hit.section,
    page: hit.page,
    sourceUri: hit.sourceUri,
  }));
}

// Stream the answer one token at a time. Sources are returned when the model finishes.
export async function streamAnswer(
  question: string,
  hits: Hit[],
  onToken: (text: string) => void,
): Promise<Source[]> {
  const sources = sourcesFrom(hits);
  const context = hits
    .map((hit, index) => `[${index + 1}] ${hit.section}\n${hit.text}`)
    .join("\n\n");
  const answer = await streamChat(
    "Answer only from the numbered sources. If they do not contain the answer, say you cannot find it. Do not use a number that is not in the sources.",
    `Sources:\n${context}\n\nQuestion: ${question}`,
    onToken,
  );
  if (!answer) onToken(NOT_FOUND);
  return sources;
}
