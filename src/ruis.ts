import { hoofdselectie, isColumnKop, isGelijkeTekst } from "./hoofdselectie";
import { vanVandaag } from "./vandaag";

type Item = { kop: string; ai?: string; samenvatting?: string; cat?: string; t?: number; ruw?: boolean };

function telRuis(items: Item[]) {
  const t = { totaal: items.length, ruw: 0, politiek: 0, column: 0, gelijkeTekst: 0, ruis: 0 };
  for (const i of items) {
    const ruw = !!i.ruw, politiek = i.cat === "politiek", column = isColumnKop(i.kop);
    const gelijk = typeof i.ai === "string" && typeof i.samenvatting === "string" && isGelijkeTekst({ kop: i.kop, ai: i.ai, samenvatting: i.samenvatting });
    if (ruw) t.ruw++;
    if (politiek) t.politiek++;
    if (column) t.column++;
    if (gelijk) t.gelijkeTekst++;
    if (ruw || politiek || column || gelijk) t.ruis++;
  }
  return { ...t, aandeel: t.totaal ? t.ruis / t.totaal : null };
}

/** Telt herkenbare ruis onder de berichten van vandaag. Ongemarkeerde columns of social posts worden niet herkend. */
export function meetRuis(items: unknown[], nu: number) {
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const geldig = items.filter((i): i is Item => !!i && typeof i === "object" && typeof (i as Item).kop === "string" && vanVandaag((i as Item).t, nu));
  return telRuis(geldig);
}

/** Meet de feed van vandaag en de hoofdselectie uit een opgeslagen datarespons. */
export function meetRuisBestand(data: unknown, nu: number) {
  if (!data || typeof data !== "object" || !Array.isArray((data as { items?: unknown }).items)) throw new TypeError("Respons bevat geen items-lijst");
  const items = (data as { items: unknown[] }).items;
  const feed = meetRuis(items, nu);
  const gekozen = hoofdselectie(items.filter((i): i is Item & { bronnen?: { site: string; href: string }[] } => !!i && typeof i === "object" && typeof (i as Item).kop === "string"), nu).items;
  return { ...feed, selectie: telRuis(gekozen) };
}
