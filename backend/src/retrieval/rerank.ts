import { chatJson } from "./llm";
import { Hit } from "./retrieve";

function clamp(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(1, Math.max(0, score));
}

function readScores(raw: unknown, count: number): number[] | null {
  if (!raw || typeof raw !== "object") return null;
  const scores = (raw as { scores?: unknown }).scores;
  if (!Array.isArray(scores)) return null;
  if (scores.every((item) => typeof item === "number")) {
    return scores.slice(0, count).map((item) => clamp(item));
  }
  const out = new Array<number>(count).fill(0);
  let seen = 0;
  for (const item of scores) {
    if (!item || typeof item !== "object") continue;
    const row = item as { i?: unknown; index?: unknown; score?: unknown };
    const index = typeof row.i === "number" ? row.i : row.index;
    if (typeof index !== "number" || typeof row.score !== "number") continue;
    if (index < 0 || index >= count) continue;
    out[index] = clamp(row.score);
    seen += 1;
  }
  return seen > 0 ? out : null;
}

// Ask the gateway to score each chunk from 0 to 1.
// A failed call keeps fusion order and reports rerankerOk false.
export async function rerank(
  question: string,
  hits: Hit[],
): Promise<{ hits: Hit[]; rerankerOk: boolean }> {
  if (hits.length === 0) return { hits, rerankerOk: true };
  try {
    const passages = hits
      .map((hit, index) => `[${index}] ${hit.section}\n${hit.text.slice(0, 700)}`)
      .join("\n\n");
    const raw = await chatJson(
      'Score how well each passage answers the question. Reply JSON {"scores":[{"i":0,"score":0}]} with one score per passage index. 0 is irrelevant. 1 answers the question. Do not add passages.',
      `Question: ${question}\n\n${passages}`,
    );
    const scores = readScores(raw, hits.length);
    if (!scores) throw new Error("reranker returned no scores");
    const ranked = hits
      .map((hit, index) => ({ ...hit, score: scores[index] ?? 0 }))
      .sort((a, b) => b.score - a.score);
    return { hits: ranked, rerankerOk: true };
  } catch (error) {
    console.error("rerank failed, keeping fusion order", error);
    return { hits, rerankerOk: false };
  }
}
