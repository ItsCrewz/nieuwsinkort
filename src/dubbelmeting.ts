import { titleTokens } from "./dedup";
import { alleenVandaag, vanVandaag } from "./vandaag";
import { zelfdeVerhaal } from "./verhaaldubbel";

type Item = { kop: string; t?: number; ai?: string; samenvatting?: string; cat?: string; ruw?: boolean; bronnen?: { site: string; href: string }[] };

const MIN_GEDEELD = 4;
const MIN_JACCARD = 0.6;

// Zelfde gebeurtenis: veel gedeelde titelwoorden (Jaccard) of een herkend rechtszaak-/wedstrijdverhaal. Strikt, zodat korte koppen niet samenvallen.
function zelfde(a: Item, b: Item): boolean {
  const x = titleTokens(a.kop), y = titleTokens(b.kop);
  const Y = new Set(y);
  const gedeeld = x.filter((w) => Y.has(w)).length;
  if (gedeeld >= MIN_GEDEELD && gedeeld / (x.length + y.length - gedeeld) >= MIN_JACCARD) return true;
  return zelfdeVerhaal({ kop: a.kop, tijd: a.t ?? 0 }, { kop: b.kop, tijd: b.t ?? 0 });
}

/** Groepen (twee of meer) volgens de strenge titelregel. */
export function meetDubbelGroepen<T extends Item>(items: T[]): T[][] {
  const ouder = items.map((_, i) => i);
  const wortel = (i: number): number => (ouder[i] === i ? i : (ouder[i] = wortel(ouder[i])));
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (zelfde(items[i], items[j])) ouder[wortel(j)] = wortel(i);
  const groepen = new Map<number, T[]>();
  items.forEach((item, i) => { const w = wortel(i); groepen.set(w, [...(groepen.get(w) || []), item]); });
  return [...groepen.values()].filter((g) => g.length > 1);
}

function tel(items: Item[]) {
  const dubbel = meetDubbelGroepen(items);
  const overbodig = dubbel.reduce((s, g) => s + g.length - 1, 0);
  return { totaal: items.length, groepen: dubbel.length, overbodig, aandeel: items.length ? overbodig / items.length : null };
}

const geldig = (i: unknown): i is Item => !!i && typeof i === "object" && typeof (i as Item).kop === "string";

/** Telt herkenbare dubbele gebeurtenissen onder de berichten van vandaag. Parafrases met weinig gedeelde woorden worden niet herkend, dus 0% is hiermee niet aangetoond. */
export function meetDubbels(items: unknown[], nu: number) {
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  return tel(items.filter(geldig).filter((i) => vanVandaag(i.t, nu)));
}

/** Meet de feed van vandaag en de hoofdselectie uit een opgeslagen datarespons. */
export function meetDubbelsBestand(data: unknown, nu: number) {
  if (!data || typeof data !== "object" || !Array.isArray((data as { items?: unknown }).items)) throw new TypeError("Respons bevat geen items-lijst");
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const respons = data as { items: unknown[]; hoofdselectie?: { items?: unknown } };
  const items: unknown[] = alleenVandaag(respons, nu).items;
  const selectie = respons.hoofdselectie?.items;
  return { ...tel(items.filter(geldig)), selectie: tel(Array.isArray(selectie) ? selectie.filter(geldig) : []) };
}
