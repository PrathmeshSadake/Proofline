import { QdrantClient } from "@qdrant/js-client-rest";
import { config } from "../config";
import { hasCode, rankBm25 } from "../ingest/bm25";
import { embedTexts } from "../ingest/embed";

const qdrant = new QdrantClient({ url: config.qdrantUrl, checkCompatibility: false });
const COLLECTION = "kb_chunks";
const CANDIDATES = 40;
const RRF_K = 60;

export type Hit = {
  chunkId: string;
  parentId: string;
  docId: string;
  text: string;
  section: string;
  page: number | null;
  sourceUri: string;
  score: number;
};

type ScoredList = { hits: Hit[]; weight: number };

function filterFor(role: string) {
  return {
    must: [
      { key: "is_latest", match: { value: true } },
      { key: "acl_roles", match: { any: [role] } },
    ],
  };
}

function toHit(point: {
  score?: number;
  payload?: Record<string, unknown> | null;
}): Hit {
  const payload = point.payload ?? {};
  return {
    chunkId: String(payload.chunk_id ?? ""),
    parentId: String(payload.parent_id ?? ""),
    docId: String(payload.doc_id ?? ""),
    text: String(payload.text ?? ""),
    section: String(payload.section_path ?? ""),
    page: typeof payload.page_start === "number" ? payload.page_start : null,
    sourceUri: String(payload.source_uri ?? ""),
    score: point.score ?? 0,
  };
}

async function denseSearch(vector: number[], role: string): Promise<Hit[]> {
  const found = await qdrant.query(COLLECTION, {
    query: vector,
    using: "dense",
    limit: CANDIDATES,
    with_payload: true,
    filter: filterFor(role),
  });
  return found.points.map(toHit).filter((hit) => hit.chunkId);
}

type Stored = Hit & { roles: string[]; latest: boolean };

let cachedChunks: { at: number; chunks: Stored[] } | null = null;

// Read chunk text once. BM25 then runs in process, filtered by role.
async function loadChunks(): Promise<Stored[]> {
  if (cachedChunks && Date.now() - cachedChunks.at < 30_000) return cachedChunks.chunks;
  const chunks: Stored[] = [];
  let offset: string | number | Record<string, unknown> | null | undefined = undefined;
  for (;;) {
    const page = await qdrant.scroll(COLLECTION, {
      limit: 128,
      offset,
      with_payload: true,
      with_vector: false,
    });
    for (const point of page.points) {
      const hit = toHit(point);
      if (!hit.chunkId) continue;
      const payload = point.payload ?? {};
      const roles = Array.isArray(payload.acl_roles)
        ? payload.acl_roles.filter((role): role is string => typeof role === "string")
        : [];
      chunks.push({
        ...hit,
        text: `${hit.section}\n${hit.text}`,
        roles,
        latest: payload.is_latest === true,
      });
    }
    if (page.next_page_offset == null) break;
    offset = page.next_page_offset;
  }
  cachedChunks = { at: Date.now(), chunks };
  return chunks;
}

async function keywordSearch(text: string, role: string): Promise<Hit[]> {
  const chunks = await loadChunks();
  const allowed = chunks.filter((chunk) => chunk.latest && chunk.roles.includes(role));
  return rankBm25(allowed, text)
    .slice(0, CANDIDATES)
    .map(({ item, score }) => ({ ...item, score }));
}

// Reciprocal rank fusion. Rank is 1-based. A higher weight pulls that list up.
function fuse(lists: ScoredList[]): Hit[] {
  const byId = new Map<string, { hit: Hit; score: number }>();
  for (const list of lists) {
    list.hits.forEach((hit, index) => {
      const added = list.weight / (RRF_K + index + 1);
      const existing = byId.get(hit.chunkId);
      if (!existing) byId.set(hit.chunkId, { hit, score: added });
      else existing.score += added;
    });
  }
  return [...byId.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, CANDIDATES)
    .map(({ hit, score }) => ({ ...hit, score }));
}

async function safe(label: string, run: () => Promise<Hit[]>): Promise<Hit[]> {
  try {
    return await run();
  } catch (error) {
    console.error(label, error);
    return [];
  }
}

// Dense ANN plus BM25. The original wording gets full weight.
// A code or id lifts BM25 to 1.5. Each paraphrase is fused at 0.5.
export async function searchHybrid(
  question: string,
  refined: string,
  paraphrases: string[],
  role: string,
): Promise<Hit[]> {
  const primary = refined || question;
  const keywordWeight = hasCode(question) || hasCode(primary) ? 1.5 : 1;
  const denseTexts = [primary, ...paraphrases];
  const vectors = await embedTexts(denseTexts);
  const lists = await Promise.all([
    ...vectors.map((vector, index) =>
      safe("dense search failed", () => denseSearch(vector, role)).then((hits) => ({
        hits,
        weight: index === 0 ? 1 : 0.5,
      })),
    ),
    safe("bm25 search failed", () => keywordSearch(primary, role)).then((hits) => ({
      hits,
      weight: keywordWeight,
    })),
    ...paraphrases.map((line) =>
      safe("bm25 paraphrase failed", () => keywordSearch(line, role)).then((hits) => ({
        hits,
        weight: 0.5,
      })),
    ),
  ]);
  return fuse(lists);
}
