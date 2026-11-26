import { config } from "../config";
import { Hit } from "./retrieve";

type LabelScore = { label: string; score: number };
type RerankPipeline = (
  text: string,
  options: { text_pair: string; top_k: number },
) => Promise<LabelScore | LabelScore[]>;

let loading: Promise<RerankPipeline> | null = null;

function loadReranker(): Promise<RerankPipeline> {
  if (!loading) {
    loading = import("@huggingface/transformers")
      .then(async ({ pipeline, env }) => {
        env.cacheDir = process.env.HF_CACHE ?? "/app/.cache";
        const model = await pipeline("text-classification", config.rerankModel);
        return model as unknown as RerankPipeline;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

function relevance(raw: LabelScore | LabelScore[]): number {
  const rows = Array.isArray(raw) ? raw : [raw];
  const positive = rows.find(
    (row) => row.label === "LABEL_1" || row.label.toLowerCase() === "relevant",
  );
  if (positive && Number.isFinite(positive.score)) return positive.score;
  const negative = rows.find((row) => row.label === "LABEL_0");
  if (negative && Number.isFinite(negative.score)) return 1 - negative.score;
  return rows[0]?.score ?? 0;
}

// Cross-encoder. Scores each query and chunk together, then sorts.
// A failed load keeps the retrieval order and reports rerankerOk false.
export async function rerank(
  question: string,
  hits: Hit[],
): Promise<{ hits: Hit[]; rerankerOk: boolean }> {
  if (hits.length === 0) return { hits, rerankerOk: true };
  try {
    const model = await loadReranker();
    const scored: Hit[] = [];
    for (const hit of hits) {
      const passage = `${hit.section}\n${hit.text}`.slice(0, 1800);
      const raw = await model(question, { text_pair: passage, top_k: 2 });
      const score = Math.min(1, Math.max(0, relevance(raw)));
      scored.push({ ...hit, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return { hits: scored, rerankerOk: true };
  } catch (error) {
    console.error("rerank failed, keeping retrieval order", error);
    return { hits, rerankerOk: false };
  }
}
