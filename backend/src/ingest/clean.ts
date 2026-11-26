export function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function rejectReason(
  text: string,
  kind: "text" | "table",
): string | null {
  if (kind === "table") return text.length < 2 ? "empty_table" : null;
  if (text.length < 40) return "too_short";
  const letters = (text.match(/[A-Za-z]/g) ?? []).length;
  if (letters / text.length < 0.3) return "low_alpha";
  return null;
}
