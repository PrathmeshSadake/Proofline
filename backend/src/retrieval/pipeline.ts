import { answerFromHits, NOT_FOUND } from "./answer";
import { rerank } from "./rerank";
import { searchHybrid } from "./retrieve";
import { routeQuestion } from "./route";
import { selectChunks } from "./tff";
import { prepareIndex } from "../ingest/qdrant";

export async function answerQuestion(question: string, role: string) {
  const routed = await routeQuestion(question);
  if (routed.route === "direct") {
    return { answer: routed.reply, sources: [], route: "direct" as const, rerankerOk: true };
  }

  await prepareIndex();
  const fused = await searchHybrid(question, routed.refined, routed.paraphrases, role);
  const ranked = await rerank(question, fused);
  const kept = await selectChunks(ranked.hits, ranked.rerankerOk);
  if (kept.length === 0) {
    return { answer: NOT_FOUND, sources: [], route: "retrieve" as const, rerankerOk: ranked.rerankerOk };
  }
  const reply = await answerFromHits(question, kept);
  return { ...reply, route: "retrieve" as const, rerankerOk: ranked.rerankerOk };
}
