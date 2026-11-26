import { db } from "../db";
import { Hit } from "./retrieve";

const MIN_SCORE = 0.3;
const TOKEN_BUDGET = 3000;

function tokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// Drop weak reranker scores, keep one child per parent and at most three
// chunks from one document, then swap in parent text up to 3,000 tokens.
export async function selectChunks(hits: Hit[], rerankerOk: boolean): Promise<Hit[]> {
  let ranked = hits;
  if (rerankerOk) {
    const top = hits[0]?.score ?? 0;
    ranked = hits.filter((hit) => hit.score >= MIN_SCORE && hit.score >= top / 2);
  }

  const seenParent = new Set<string>();
  const perDoc = new Map<string, number>();
  const chosen: Hit[] = [];
  for (const hit of ranked) {
    if (hit.parentId && seenParent.has(hit.parentId)) continue;
    const count = perDoc.get(hit.docId) ?? 0;
    if (count >= 3) continue;
    if (hit.parentId) seenParent.add(hit.parentId);
    perDoc.set(hit.docId, count + 1);
    chosen.push(hit);
  }
  if (chosen.length === 0) return [];

  const parentIds = [...new Set(chosen.map((hit) => hit.parentId).filter(Boolean))];
  const parents = new Map<string, string>();
  if (parentIds.length > 0) {
    const { rows } = await db.query<{ parent_id: string; text: string }>(
      `select parent_id, text from chunk_parents where parent_id = any($1::text[])`,
      [parentIds],
    );
    for (const row of rows) parents.set(row.parent_id, row.text);
  }

  const packed: Hit[] = [];
  let used = 0;
  for (const hit of chosen) {
    const text = parents.get(hit.parentId) || hit.text;
    const cost = tokens(text);
    if (packed.length > 0 && used + cost > TOKEN_BUDGET) continue;
    used += cost;
    packed.push({ ...hit, text });
  }
  return packed;
}
