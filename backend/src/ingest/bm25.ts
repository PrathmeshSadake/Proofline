// BM25 over chunk text. Qdrant 1.15 cannot add a sparse vector to the
// collection that already exists, so keyword scores are computed here.

const K1 = 1.2;
const B = 0.75;

export function tokens(text: string): string[] {
  const lower = text.toLowerCase();
  const codes = lower.match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) ?? [];
  const words = lower.match(/[a-z0-9]+/g) ?? [];
  return [...codes, ...words].filter((token) => token.length >= 2 || /\d/.test(token));
}

export function hasCode(text: string): boolean {
  return (
    /\b[a-z]{1,12}-\d[\w-]*/i.test(text) ||
    /\b(id|code|case)\b/i.test(text) ||
    /\b\d{4,}\b/.test(text)
  );
}

type Counted<T> = T & { terms: string[] };

function counts(terms: string[]): Map<string, number> {
  const found = new Map<string, number>();
  for (const term of terms) found.set(term, (found.get(term) ?? 0) + 1);
  return found;
}

// Higher score means the query's words, including ids, are in that text.
export function rankBm25<T extends { text: string }>(
  docs: T[],
  query: string,
): { item: T; score: number }[] {
  const queryTerms = [...new Set(tokens(query))];
  if (queryTerms.length === 0 || docs.length === 0) return [];

  const counted: Counted<T>[] = docs.map((item) => ({ ...item, terms: tokens(item.text) }));
  const total = counted.length;
  const average = counted.reduce((sum, doc) => sum + doc.terms.length, 0) / total;
  const documentFrequency = new Map<string, number>();
  for (const doc of counted) {
    for (const term of new Set(doc.terms)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }

  const ranked: { item: T; score: number }[] = [];
  for (const doc of counted) {
    const frequency = counts(doc.terms);
    const length = doc.terms.length || 1;
    let score = 0;
    for (const term of queryTerms) {
      const freq = frequency.get(term) ?? 0;
      if (freq === 0) continue;
      const docsWithTerm = documentFrequency.get(term) ?? 0;
      const idf = Math.log((total - docsWithTerm + 0.5) / (docsWithTerm + 0.5) + 1);
      const norm = 1 - B + B * (length / (average || 1));
      score += idf * ((freq * (K1 + 1)) / (freq + K1 * norm));
    }
    if (score > 0) ranked.push({ item: doc, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}
