import { prepareIndex } from "../ingest/qdrant";
import { NOT_FOUND, streamAnswer, Source } from "./answer";
import { rerank } from "./rerank";
import { searchHybrid } from "./retrieve";
import { routeQuestion } from "./route";
import { selectChunks } from "./tff";

export async function answerQuestion(
  question: string,
  role: string,
  onToken: (text: string) => void,
): Promise<{ sources: Source[] }> {
  const routed = await routeQuestion(question);
  if (routed.route === "direct") {
    onToken(routed.reply);
    return { sources: [] };
  }

  await prepareIndex();
  const fused = await searchHybrid(question, routed.refined, routed.paraphrases, role);
  const ranked = await rerank(question, fused);
  const kept = await selectChunks(ranked.hits, ranked.rerankerOk);
  if (kept.length === 0) {
    onToken(NOT_FOUND);
    return { sources: [] };
  }
  const sources = await streamAnswer(question, kept, onToken);
  return { sources };
}
