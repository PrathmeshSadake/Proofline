import { Hit } from "./retrieve";
import { chatText } from "./llm";

export const NOT_FOUND = "I can't find this in the documents you are allowed to read.";

// Turn the hits into the JSON the chat page renders.
export async function answerFromHits(
  question: string,
  hits: Hit[],
): Promise<{
  answer: string;
  sources: { section: string; page: number | null; sourceUri: string }[];
}> {
  const sources = hits.map((hit) => ({
    section: hit.section,
    page: hit.page,
    sourceUri: hit.sourceUri,
  }));
  if (hits.length === 0) return { answer: NOT_FOUND, sources: [] };
  const context = hits
    .map((hit, index) => `[${index + 1}] ${hit.section}\n${hit.text}`)
    .join("\n\n");
  const answer = await chatText(
    "Answer only from the numbered sources. If they do not contain the answer, say you cannot find it. Do not use a number that is not in the sources.",
    `Sources:\n${context}\n\nQuestion: ${question}`,
  );
  return { answer: answer || NOT_FOUND, sources };
}
