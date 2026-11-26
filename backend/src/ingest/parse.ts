import fs from "fs";
import path from "path";
import mammoth from "mammoth"; // DOCX to HTML, so tables survive.
import pdfParse from "pdf-parse"; // PDF text. Version 1.1.1.
import { normalize } from "./clean";
import { Block, ParsedDoc } from "./types";

function titleFrom(filePath: string): string {
  return path.basename(filePath, path.extname(filePath)).replace(/[-_]/g, " ");
}

function blocksFromMarkdown(raw: string): Block[] {
  const blocks: Block[] = [];
  let heading: string | null = null; // remembered until the next heading.
  const parts = raw.split(/\n\s*\n/); // one part per paragraph or table.
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const lines = trimmed.split("\n").map((line) => line.trim());
    if (lines[0].startsWith("#")) {
      heading = lines[0].replace(/^#+\s*/, ""); // strip the # marks.
      continue; // a heading is not its own chunk.
    }
    const isTable = lines.every((line) => line.startsWith("|"));
    blocks.push({
      kind: isTable ? "table" : "text",
      text: normalize(trimmed),
      page: null,
      heading,
    });
  }
  return blocks;
}

function htmlTableToMarkdown(html: string): string {
  const rows = [...html.matchAll(/<tr[\s\S]*?<\/tr>/gi)];
  return rows
    .map((row) => {
      const cells = [
        ...row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi),
      ].map((cell) => normalize(cell[1].replace(/<[^>]+>/g, " ")));
      return `| ${cells.join(" | ")} |`;
    })
    .join("\n");
}

async function blocksFromDocx(filePath: string): Promise<Block[]> {
  const { value: html } = await mammoth.convertToHtml({ path: filePath });
  const blocks: Block[] = [];
  let heading: string | null = null;
  const pieces = html.split(
    /(<table[\s\S]*?<\/table>|<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>|<p>[\s\S]*?<\/p>)/i,
  );
  for (const piece of pieces) {
    if (/^<h[1-3]/i.test(piece)) {
      heading = normalize(piece.replace(/<[^>]+>/g, " "));
      continue;
    }
    if (/^<table/i.test(piece)) {
      blocks.push({
        kind: "table",
        text: htmlTableToMarkdown(piece),
        page: null,
        heading,
      });
      continue;
    }
    const text = normalize(piece.replace(/<[^>]+>/g, " "));
    if (text) blocks.push({ kind: "text", text, page: null, heading });
  }
  return blocks;
}

async function blocksFromPdf(filePath: string): Promise<Block[]> {
  const data = await pdfParse(await fs.promises.readFile(filePath));
  const pages = data.text.split("\f"); // pdf-parse separates pages with a form feed.
  return pages
    .map((page, index) => ({
      kind: "text" as const,
      text: normalize(page),
      page: index + 1,
      heading: null,
    }))
    .filter((block) => block.text.length > 0);
}

export async function parseFile(filePath: string): Promise<ParsedDoc> {
  const ext = path.extname(filePath).toLowerCase();
  const title = titleFrom(filePath);
  if (ext === ".pdf") return { title, blocks: await blocksFromPdf(filePath) };
  if (ext === ".docx") return { title, blocks: await blocksFromDocx(filePath) };
  const raw = await fs.promises.readFile(filePath, "utf8");
  return { title, blocks: blocksFromMarkdown(raw) };
}
