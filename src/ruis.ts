import { isColumnKop, isGelijkeTekst } from "./hoofdselectie";
import { alleenVandaag, vanVandaag } from "./vandaag";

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
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const respons = data as { items: unknown[]; hoofdselectie?: { items?: unknown } };
  const geldig = (i: unknown): i is Item => !!i && typeof i === "object" && typeof (i as Item).kop === "string";
  const feed = alleenVandaag(respons, nu).items.filter(geldig);
  const selectie = respons.hoofdselectie?.items;
  return { ...telRuis(feed), selectie: telRuis(Array.isArray(selectie) ? selectie.filter(geldig) : []) };
}
