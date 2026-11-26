import { QdrantClient } from "@qdrant/js-client-rest";
import { config } from "../config";
import { ChildChunk } from "./chunk";

const COLLECTION = "kb_chunks";
const DENSE_SIZE = 1536; // text-embedding-3-small.

const qdrant = new QdrantClient({ url: config.qdrantUrl, checkCompatibility: false });

// Create the collection once. Later calls see it and return.
export async function ensureCollection(): Promise<void> {
  const existing = await qdrant.getCollections();
  const found = existing.collections.some((item) => item.name === COLLECTION);
  if (found) return;
  await qdrant.createCollection(COLLECTION, {
    vectors: { dense: { size: DENSE_SIZE, distance: "Cosine" } },
  });
  // acl_roles and doc_id must be indexes or a later filter on them is slow.
  await qdrant.createPayloadIndex(COLLECTION, {
    field_name: "acl_roles",
    field_schema: "keyword",
  });
  await qdrant.createPayloadIndex(COLLECTION, {
    field_name: "doc_id",
    field_schema: "keyword",
  });
  await qdrant.createPayloadIndex(COLLECTION, {
    field_name: "is_latest",
    field_schema: "bool",
  });
}

let preparing: Promise<void> | null = null;

export function prepareIndex(): Promise<void> {
  if (!preparing) {
    preparing = ensureCollection().catch((error: unknown) => {
      preparing = null;
      throw error;
    });
  }
  return preparing;
}

// Qdrant point ids are UUIDs. Spread the 32 hex chars into the 8-4-4-4-12 shape.
function asUuid(hex24: string): string {
  const hex = createPad(hex24);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function createPad(hex24: string): string {
  return (hex24 + "0".repeat(32)).slice(0, 32);
}

// Old version stays in the collection but is no longer the latest.
export async function retireDoc(docId: string): Promise<void> {
  await qdrant.setPayload(COLLECTION, {
    payload: { is_latest: false },
    filter: { must: [{ key: "doc_id", match: { value: docId } }] },
  });
}

// Remove every point for a file that disappeared from the inbox.
export async function deleteDoc(docId: string): Promise<void> {
  await qdrant.delete(COLLECTION, {
    filter: { must: [{ key: "doc_id", match: { value: docId } }] },
  });
}

export async function upsertChunks(input: {
  docId: string;
  version: number;
  sourceUri: string;
  aclRoles: string[];
  children: ChildChunk[];
  vectors: number[][];
}): Promise<void> {
  const points = input.children.map((child, index) => ({
    id: asUuid(child.chunkId),
    vector: { dense: input.vectors[index] },
    payload: {
      doc_id: input.docId,
      chunk_id: child.chunkId,
      parent_id: child.parentId,
      version: input.version,
      is_latest: true,
      acl_roles: input.aclRoles, // copied from the documents row. Query will filter on this later.
      source_uri: input.sourceUri,
      section_path: child.sectionPath,
      page_start: child.page,
      page_end: child.page,
      content_type: child.kind,
      text: child.text,
    },
  }));
  // 64 points per request keeps the body small.
  for (let i = 0; i < points.length; i += 64) {
    await qdrant.upsert(COLLECTION, { points: points.slice(i, i + 64) });
  }
}
