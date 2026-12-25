// Controle van een AI-samenvatting (#476): pure module (geen Worker-API's), getest in tests/somcheck.test.ts.
// Een kleine model gaf eens kern = kop, een samenvatting van 5 woorden en punten ["Florida","Florida"]; dat werd gecachet en elke run hergebruikt.
// Kern (ai) of samenvatting slecht = hele som af; losse slechte punten worden weggelaten (lege punten is een bestaande staat).
export type SomIn = { kop: string; ai: string; samenvatting: string; punten: string[] };
import { isWeigering } from "./weigering";
export type SomUitslag = { ok: true; som: SomIn } | { ok: false; reden: string };

const MIN_WOORDEN_SAMENVATTING = 6, MIN_WOORDEN_PUNT = 2, GELIJK = 0.8, MIN_NIEUW = 3, MAX_KORTE_KERN = 10;

/** Kleine letters, accenten en leestekens weg; losse woorden. */
const woorden = (s: string) => (s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** Een oordeel of onbepaald woord zonder toelichting aan het einde van een kop. */
export function vageKop(kop: string): boolean {
  const w = woorden(kop);
  if (w.some((x) => /^(niet|geen|nooit)$/.test(x))) return false;
  if (w.slice(-3).join(" ") === "internet der dingen") return false;
  return /^(erg|raar|gek|bizar|vreemd|iets|dingen)$/.test(w.at(-1) || "");
}

/** (Bijna) gelijk: woord-Jaccard ≥ 0,8, of (met `deelvan`) `a` bestaat helemaal uit woorden van `b` (a ⊂ b). Lege tekst is nooit "gelijk". */
export function bijnaGelijk(a: string, b: string, deelvan = true): boolean {
  const x = new Set(woorden(a)), y = new Set(woorden(b));
  if (!x.size || !y.size) return false;
  let gedeeld = 0;
  for (const w of x) if (y.has(w)) gedeeld++;
  return (deelvan && gedeeld === x.size) || gedeeld / (x.size + y.size - gedeeld) >= GELIJK;
}

// Woorden zonder inhoud (lidwoorden, voorzetsels, hulpwerkwoorden); woorden korter dan 3 tekens tellen niet (getallen wel: leeftijd, aantal).
const STOP = new Set("een het van voor met bij naar door over uit aan ook dat die dit deze zijn was waren wordt worden werd heeft hebben had hij zij haar hun niet maar als dan nog wel per zal zou kan kunnen moet wil gaat".split(" "));
/** Aantal inhoudswoorden van `a` dat niet in `b` staat: een kern die bijna niets aan de kop toevoegt is geen kern. */
const nieuweWoorden = (a: string, b: string) => { const y = new Set(woorden(b)); return new Set(woorden(a).filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP.has(w) && !y.has(w))).size; };

// Meta-zinnen: de AI beschrijft het artikel/de bron in plaats van nieuws te brengen (#40 #41 #78).
// Patronen: "staat beschreven op", "is te vinden op", "houdt een liveblog", "X punten en Y reacties", enz.
const META_RE = [
  /\bstaa[nt]\s+beschreven\s+(in|op)\b/i,
  /\bis\s+te\s+(vinden|lezen|bekijken)\s+op\b/i,
  /\bhoudt\s+een\s+liveblog\b/i,
  /\bis\s+live\s+te\s+volgen\b/i,
  /\b\d+\s+punt(?:en)?\s+en\s+\d+\s+reacties?\b/i,
  /\btoespraak\s+is\s+live\b/i,
  /\bhet\s+artikel\s+(staat|is)\s+(te\b|op\b)/i,
  /\bde\s+(?:vernieuwingen|aanbevelingen|bevindingen|details|kenmerken)\s+staan?\s+beschreven\b/i,
  /\bliveblog\s+over\s+de\b/i,
];

/** Meta-zin detectie (#40 #41 #78): de AI beschrijft de bron i.p.v. nieuws te brengen. */
export function bevatMetaZin(tekst: string): boolean {
  return META_RE.some((re) => re.test(tekst));
}

// Tegengestelde richting-werkwoorden (#274): kop en kern spreken elkaar tegen (opent vs sluit, stijgt vs daalt).
// Conservatief: alleen duidelijk tegengestelde paren; subject-matching ontbreekt, dus alleen sterke aanwijzingen.
const OPEN_RE = /\b(opent|opende|openden|start(?:te[n]?)?|begint|begon|trapt\s+af\s+voor\s+het\s+eerst|gaat\s+van\s+start|gelanceerd)\b/i;
const SLUIT_RE = /\b(sluit\s+af|sloot\s+af|stopt|stopte|eindigde?|beëindigde?|is\s+afgelopen|gestopt|gesloten)\b/i;
const STIJGT_RE = /\b(stijgt?|stijgen|groeit|groeien|neemt?\s+toe|nam\s+toe|omhoog|winst|toename)\b/i;
const DAALT_RE = /\b(daalt?|dalen|neemt?\s+af|nam\s+af|omlaag|verlies|afname)\b/i;

/** Tegengestelde richting: kop heeft 'open' maar ai heeft 'sluit' (of omgekeerd) → waarschijnlijk verkeerd (#274). */
export function inconsistenteRichting(kop: string, ai: string): boolean {
  if ((OPEN_RE.test(kop) && SLUIT_RE.test(ai)) || (SLUIT_RE.test(kop) && OPEN_RE.test(ai))) return true;
  if ((STIJGT_RE.test(kop) && DAALT_RE.test(ai)) || (DAALT_RE.test(kop) && STIJGT_RE.test(ai))) return true;
  return false;
}

export function controleerSom(som: SomIn): SomUitslag {
  const kop = som.kop || "", ai = som.ai || "", sam = som.samenvatting || "";
  if (!woorden(kop).length) return { ok: false, reden: "kop leeg" };
  if (!woorden(ai).length) return { ok: false, reden: "kern leeg" };
  if (bijnaGelijk(ai, kop)) return { ok: false, reden: "kern gelijk aan kop" };
  // Een korte kern die niets aan de kop toevoegt is het Florida-defect (kern = kop + een woord). Lange kernen en de bewust lege samenvatting (dunne bron, bijv. NRC-puzzels) blijven ongemoeid.
  if (woorden(ai).length <= MAX_KORTE_KERN && woorden(sam).length && nieuweWoorden(ai, kop) < MIN_NIEUW) return { ok: false, reden: "kern voegt niets toe aan kop" };
  // Leeg bij een inhoudelijke kern (≥ 6 woorden) is het eerlijke antwoord op een te dunne bron (bijv. NRC-puzzels); kort maar niet leeg is verdacht.
  const nSam = woorden(sam).length;
  if (nSam < MIN_WOORDEN_SAMENVATTING && !(nSam === 0 && woorden(ai).length >= MIN_WOORDEN_SAMENVATTING)) return { ok: false, reden: "samenvatting leeg of te kort" };
  if (nSam && (bijnaGelijk(sam, kop) || bijnaGelijk(sam, ai))) return { ok: false, reden: "samenvatting gelijk aan kop of kern" };
  // Meta-zinnen: AI beschrijft de bron i.p.v. nieuws (#40 #41 #78); tegengestelde richting kop/kern (#274).
  if (bevatMetaZin(ai) || bevatMetaZin(sam)) return { ok: false, reden: "meta-zin in samenvatting" };
  if (inconsistenteRichting(kop, ai)) return { ok: false, reden: "tegengestelde richting kop/kern" };
  const gezien: string[] = [], punten: string[] = [];
  for (const p of som.punten || []) {
    if (woorden(p).length < MIN_WOORDEN_PUNT) continue;
    if ([kop, ai].some((t) => bijnaGelijk(p, t)) || bijnaGelijk(p, sam, false) || gezien.some((g) => bijnaGelijk(p, g) || bijnaGelijk(g, p))) continue;
    gezien.push(p); punten.push(p);
  }
  return { ok: true, som: { ...som, punten } };
}

export const samenvattingOk = (som: SomIn) => controleerSom(som).ok;

/** Gecachete som hergebruiken (#476): slecht = null (wordt opnieuw gemaakt), anders de som met opgeschoonde punten. */
export function zuiverSom<T extends SomIn>(som: T | null | undefined): T | null {
  if (!som || isWeigering(som)) return null;
  const c = controleerSom(som);
  return c.ok ? { ...som, punten: c.som.punten } : null;
}

/** Kerngetallen van een brontekst (#488): de eerste twee verschillende getallen (≥ 2 cijfers, geen jaartal) uit de eerste vier zinnen, zonder punt/komma erin ("4.900" → "4900"). */
export function kernGetallen(brontekst: string): string[] {
  const zinnen = (brontekst || "").split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'‘“(])/u).slice(0, 4).join(" ");
  const uit: string[] = [];
  for (const m of zinnen.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const g = m[0].replace(/[.,]/g, "");
    if (g.length < 2 || (g.length === 4 && /^(19|20)/.test(g) && g === m[0]) || uit.includes(g)) continue;
    uit.push(g);
    if (uit.length === 2) break;
  }
  return uit;
}

/** Kernfeit ontbreekt (#488): de bron noemt een duidelijk getal vooraan, maar geen van die getallen staat in ai of samenvatting. Alleen een controle (geen afkeuring, geen extra AI). */
export function kernfeitOntbreekt(som: Pick<SomIn, "ai" | "samenvatting">, brontekst: string): boolean {
  const g = kernGetallen(brontekst);
  if (!g.length) return false;
  const tekst = `${som.ai || ""} ${som.samenvatting || ""}`.replace(/(\d)[.,](?=\d)/g, "$1");
  return !g.some((x) => new RegExp(`(?<!\\d)${x}(?!\\d)`).test(tekst));
}
