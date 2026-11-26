import { createHash } from "crypto";
import { rejectReason } from "./clean";
import { Block, ParsedDoc } from "./types";

const CHILD_TOKENS = 256;
const PARENT_TOKENS = 1500;

function tokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function shortId(...parts: string[]): string {
  return createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 24);
}

export type ChildChunk = {
  chunkId: string;
  parentId: string;
  text: string; // the child itself.
  embedText: string; // heading path plus the child. This is what is embedded.
  kind: "text" | "table";
  sectionPath: string;
  page: number | null;
  tokens: number;
};

// Walk blocks. Keep a heading. Pack prose into children of about 256 tokens.
// A table is always its own child and its own parent.
export function chunkDocument(
  doc: ParsedDoc,
  docId: string,
  version: number,
): {
  children: ChildChunk[];
  parents: { parentId: string; text: string }[];
  dropped: { index: number; reason: string }[];
} {
  const children: ChildChunk[] = [];
  const parents: { parentId: string; text: string }[] = [];
  const dropped: { index: number; reason: string }[] = [];
  let bucket: Block[] = []; // prose waiting to be packed into one parent.
  let bucketTokens = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const heading = bucket[0].heading ?? doc.title;
    const sectionPath = `${doc.title} > ${heading}`;
    const parentId = shortId(
      docId,
      String(version),
      sectionPath,
      String(children.length),
    );
    const parentText = bucket
      .map((block) => block.text)
      .join("\n\n")
      .slice(0, PARENT_TOKENS * 4);
    parents.push({ parentId, text: parentText });
    let childText = "";
    for (const block of bucket) {
      const next = childText ? `${childText}\n\n${block.text}` : block.text;
      if (tokens(next) > CHILD_TOKENS && childText) {
        children.push(
          makeChild(
            docId,
            version,
            parentId,
            childText,
            sectionPath,
            block.page,
            "text",
          ),
        );
        childText = block.text;
      } else {
        childText = next;
      }
    }
    if (childText) {
      children.push(
        makeChild(
          docId,
          version,
          parentId,
          childText,
          sectionPath,
          bucket.at(-1)?.page ?? null,
          "text",
        ),
      );
    }
    bucket = [];
    bucketTokens = 0;
  };

  let carry = "";
  doc.blocks.forEach((block, index) => {
    if (block.kind === "text" && rejectReason(block.text, "text") === "too_short") {
      carry = carry ? `${carry}\n${block.text}` : block.text;
      return;
    }
    const reason = rejectReason(block.text, block.kind);
    if (reason) {
      dropped.push({ index, reason });
      return;
    }
    const text = carry ? `${carry}\n${block.text}` : block.text;
    carry = "";
    block = { ...block, text };
    if (block.kind === "table") {
      flush();
      const heading = block.heading ?? doc.title;
      const sectionPath = `${doc.title} > ${heading} > table`;
      const parentId = shortId(docId, String(version), "table", String(index));
      parents.push({ parentId, text: block.text });
      children.push(
        makeChild(
          docId,
          version,
          parentId,
          block.text,
          sectionPath,
          block.page,
          "table",
        ),
      );
      return;
    }
    if (bucketTokens + tokens(block.text) > PARENT_TOKENS) flush();
    bucket.push(block);
    bucketTokens += tokens(block.text);
  });
  if (carry) {
    const last = bucket.at(-1);
    if (last) last.text = `${last.text}\n${carry}`;
    else {
      bucket.push({
        kind: "text",
        text: carry,
        page: null,
        heading: doc.blocks.at(-1)?.heading ?? null,
      });
    }
  }
  flush();
  return { children, parents, dropped };
}

function makeChild(
  docId: string,
  version: number,
  parentId: string,
  text: string,
  sectionPath: string,
  page: number | null,
  kind: "text" | "table",
): ChildChunk {
  return {
    chunkId: shortId(docId, String(version), parentId, text.slice(0, 40)),
    parentId,
    text,
    embedText: `${sectionPath}\n\n${text}`,
    kind,
    sectionPath,
    page,
    tokens: tokens(text),
  };
}
