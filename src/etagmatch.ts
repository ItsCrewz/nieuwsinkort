// If-None-Match: een lijst van entity-tags of `*`, met zwakke vergelijking.
const kaal = (t: string) => t.trim().replace(/^W\//, "");
const tagPatroon = '(?:W/)?"[\\x21\\x23-\\x7e\\x80-\\xff]*"';
const lijstPatroon = new RegExp(`^\\s*${tagPatroon}(?:\\s*,\\s*${tagPatroon})*\\s*$`);
export function etagMatch(kop: string | null, tag: string | null): boolean {
  if (!kop || !tag) return false;
  if (kop.trim() === "*") return true;
  if (!lijstPatroon.test(kop)) return false;
  const lijst = kop.match(new RegExp(tagPatroon, "g")) || [];
  const doel = kaal(tag);
  return lijst.some((t) => kaal(t) === doel);
}
