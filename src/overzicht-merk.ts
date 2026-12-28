/** Markering van een dag- of taboverzicht na beide verplichte controles, of van een overzicht uit gecontroleerde berichten. */
export function overzichtMerk(tekst: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < tekst.length; i++) {
    const ch = tekst.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return "v1:" + (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export function overzichtGecontroleerd(tekst: unknown, merk: unknown): boolean {
  return typeof tekst === "string" && !!tekst && typeof merk === "string" && merk === overzichtMerk(tekst);
}
