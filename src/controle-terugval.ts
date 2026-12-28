/** Alleen bij een afgekeurde samenvatting of uitval van de controle: oorspronkelijke kop en links naar de uitgevers. */
export function maakControleTerugval<T extends { bronnen: { site: string; href: string }[] }>(item: T, titel?: string) {
  const bronnen = item.bronnen.filter((b) => b && typeof b === "object").map((b) => ({ site: b.site, href: b.href }));
  const eerste = bronnen[0];
  let host = "";
  try { host = new URL(eerste?.href || "").hostname.replace(/^www\./, ""); } catch { /* geen geldige bron */ }
  const naam = (typeof eerste?.site === "string" && eerste.site.trim()) || host || "de uitgever";
  const kop = typeof titel === "string" && titel.trim() ? titel.trim() : `Lees bij ${naam}`;
  return { ...item, kop, ai: `Lees bij ${naam}`, samenvatting: "", punten: [] as string[], alleenLink: true as const, bronnen };
}
