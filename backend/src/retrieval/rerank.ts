import { config } from "../config";
import { Hit } from "./retrieve";

type Encoded = Record<string, unknown>;
type PairModel = {
  tokenizer: (
    text: string,
    options: { text_pair: string; truncation: boolean; padding: boolean; max_length: number },
  ) => Encoded | Promise<Encoded>;
  sequence: (inputs: Encoded) => Promise<{ logits: { data: ArrayLike<number> } }>;
};

let loading: Promise<PairModel> | null = null;

function loadReranker(): Promise<PairModel> {
  if (!loading) {
    loading = import("@huggingface/transformers")
      .then(async ({ env, AutoTokenizer, AutoModelForSequenceClassification }) => {
        env.cacheDir = process.env.HF_CACHE ?? "/app/.cache";
        const tokenizer = await AutoTokenizer.from_pretrained(config.rerankModel);
        const sequence = await AutoModelForSequenceClassification.from_pretrained(config.rerankModel);
        return {
          tokenizer: tokenizer as unknown as PairModel["tokenizer"],
          sequence: sequence as unknown as PairModel["sequence"],
        };
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

// The model returns one logit. A positive logit means the passage answers the question.
function sigmoid(value: number): number {
  if (value > 20) return 1;
  if (value < -20) return 0;
  return 1 / (1 + Math.exp(-value));
}

export async function rerank(
  question: string,
  hits: Hit[],
): Promise<{ hits: Hit[]; rerankerOk: boolean }> {
  if (hits.length === 0) return { hits, rerankerOk: true };
  try {
    const { tokenizer, sequence } = await loadReranker();
    const scored: Hit[] = [];
    for (const hit of hits) {
      const passage = `${hit.section}\n${hit.text}`.slice(0, 1800);
      const encoded = await tokenizer(question, {
        text_pair: passage,
        truncation: true,
        padding: true,
        max_length: 256,
      });
      const output = await sequence(encoded);
      const score = sigmoid(output.logits.data[0] ?? 0);
      scored.push({ ...hit, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return { hits: scored, rerankerOk: true };
  } catch (error) {
    console.error("rerank failed, keeping retrieval order", error);
    return { hits, rerankerOk: false };
  }
}
