import { gewisseldeNaam, voorwaardeFout } from "../../src/feitcontrole";
import { gemengdeAlarmnummersFout } from "./alarmnummers";
// Controle van een AI-samenvatting (#476): pure module (geen Worker-API's), getest in tests/somcheck.test.ts.
// Een kleine model gaf eens kern = kop, een samenvatting van 5 woorden en punten ["Florida","Florida"]; dat werd gecachet en elke run hergebruikt.
// Kern (ai) of samenvatting slecht = hele som af; losse slechte punten worden weggelaten (lege punten is een bestaande staat).
export type SomIn = { kop: string; ai: string; samenvatting: string; punten: string[] };
import { isWeigering } from "./weigering";
import { eindigtNetjes, herstelTekst, puntKlaar } from "../../src/afkap";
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

// Meta-zinnen: de AI beschrijft het artikel/de bron of een inhoudsloze liveblog/livestream in plaats van nieuws te brengen (#40 #41 #78 #2512).
// Gelijkgetrokken met de VERBODEN-lijst in worker/src/ai.ts.
const META_RE = [
  /\bstaa[nt]\s+beschreven\s+(?:in|op)\b/i,
  /\b(?:is|zijn)\s+te\s+(?:vinden|lezen|bekijken|volgen)\s+(?:op|in|via)\b/i,
  /\bhoudt\s+een\s+liveblog\b/i,
  /\b(?:is|zijn)\s+live\s+te\s+(?:volgen|bekijken|zien)\b/i,
  /\bvolg\s+(?:het|de|alles|hier)\b[^.!?]{0,40}\b(?:liveblog|livestream|live)\b/i,
  /\bin\s+(?:dit|ons|het)\s+liveblog\b/i,
  /\bliveblog\s*(?::|\b(?:over|van|bij)\b)/i,
  /\b(?:verzorgt|biedt|toont|zendt|heeft)\b[^.!?]{0,25}\blivestream\b/i,
  /\blivestream\b[^.!?]{0,40}\b(?:volgen|bekijken|kijken|via|op|van|over|bij)\b/i,
  /\b\d+\s+punt(?:en)?\s+en\s+\d+\s+reacties?\b/i,
  /\btoespraak\s+is\s+live\b/i,
  /\b(?:het|dit)\s+(?:artikel|bericht|stuk)\s+(?:staat|is)\s+(?:te\b|op\b|in\b|stil\s+bij\b)/i,
  /\b(?:het|dit)\s+(?:artikel|bericht|stuk)\s+(?:beschrijft|bespreekt|gaat\s+(?:over|in\s+op)|behandelt|vertelt\s+over|geeft\s+een\s+overzicht|richt\s+zich\s+op|kijkt\s+naar|belicht|somt\s+op|zet\s+op\s+een\s+rij)\b/i,
  /\bde\s+(?:vernieuwingen|aanbevelingen|bevindingen|details|kenmerken)\s+staan?\s+beschreven\b/i,
  /\bmeer\s+(?:informatie|details|nieuws)\s+(?:is|zijn)\s+te\s+(?:vinden|lezen|bekijken)\b/i,
  /\blees\s+(?:meer|het\s+hele\s+artikel|verder)\s+(?:op|via|in)\b/i,
];

/** Meta-zin detectie (#40 #41 #78 #2512): de tekst beschrijft de bron/liveblog i.p.v. nieuws te brengen. */
export function bevatMetaZin(tekst: string): boolean {
  return META_RE.some((re) => re.test(tekst || ""));
}

// Tegengestelde richting-werkwoorden (#274 #2512): kop/bron en kern spreken elkaar tegen (opent vs sluit, stijgt vs daalt).
// Alleen afkeuren bij aantoonbaar dezelfde grootheid/gebeurtenis en tijd.
const OPEN_RE = /\b(?:opent|opende|openden|gaat\b[^.!?]{0,25}\bopen|open\s+gaat|(?:blijft|blijven)\b[^.!?]{0,25}\b(?:open|geopend)|(?:open|geopend)\s+(?:blijft|blijven)|start(?:te[n]?)?|begint|trapt\s+af\s+voor\s+het\s+eerst|gaat\s+van\s+start|gelanceerd)\b/i;
const SLUIT_RE = /\b(?:sluit\b[^.!?]{0,25}\b(?:af|definitief|deuren)|sloot\b[^.!?]{0,25}\b(?:af|definitief|deuren)|gaat\b[^.!?]{0,25}\bdicht|stopt|stopte|eindigde?|beëindigde?|is\s+afgelopen|gestopt|gesloten)\b/i;
const STIJGT_RE = /\b(stijgt?|stijgen|groeit|groeien|neemt?\s+toe|nam\s+toe|omhoog|winst|toename)\b/i;
const DAALT_RE = /\b(daalt?|dalen|neemt?\s+af|nam\s+af|omlaag|verlies|afname)\b/i;

// Generiek metriek-verwijswoord: "het cijfer/percentage/niveau..." verwijst naar de eerder genoemde grootheid.
const PROXY_RE = /^(?:cijfer|getal|percentage|aantal|niveau|waarde|koers|stand|score|bedrag)s?$/i;

// Historische context bij een open/start-werkwoord ("opende in 2006", "startte twintig jaar geleden") is geen tegensignaal.
const HIST_RE = /\b(?:in|sinds|vanaf)\s+(?:19|20)\d{2}\b|\b(?:\d+|een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf|dertien|veertien|vijftien|zestien|zeventien|achttien|negentien|twintig|dertig|veertig|vijftig)\s+(?:jaar|jaren|maanden|decennia)\s+geleden\b|\b(?:vroeger|destijds|oorspronkelijk|ooit)\b/i;

// Relatieve en absolute tijdmarkeringen om te voorkomen dat verschillende tijdstippen ("vandaag" vs "morgen") als tegenspraak tellen.
const TIJD_RE = /\b(?:(?:19|20)\d{2}|vandaag|gisteren|eergisteren|morgen|overmorgen|vorige\s+week|volgende\s+week|vorig\s+jaar|volgend\s+jaar|dit\s+jaar|eerder|later|binnenkort|straks)\b/gi;

function tijdMarkers(zin: string): Set<string> {
  return new Set((zin.toLowerCase().match(TIJD_RE) || []).map((t) => t.replace(/\s+/g, " ").trim()));
}

function verschillendeTijd(zinA: string, zinB: string): boolean {
  const tA = tijdMarkers(zinA), tB = tijdMarkers(zinB);
  return tA.size > 0 && tB.size > 0 && ![...tA].some((t) => tB.has(t));
}

/** Laatste inhoudswoord vóór de eerste match van `re` in `tekst` (voor subject-matching stijgt/daalt). */
function subjectVoor(tekst: string, re: RegExp): string {
  const m = re.exec(tekst);
  if (!m) return "";
  const voor = tekst.slice(0, m.index).replace(/[\W_]+/gu, " ").trim().split(" ");
  return (voor.reverse().find((w) => w.length >= 3 && !STOP.has(w.toLowerCase())) || "").toLowerCase();
}

/** De zin waarin `re` voorkomt (voor tijdscontext zoals "opende in 2006"). */
function zinMetMatch(tekst: string, re: RegExp): string {
  const m = re.exec(tekst);
  if (!m) return "";
  const voor = tekst.slice(0, m.index);
  const na = tekst.slice(m.index);
  const start = Math.max(voor.lastIndexOf("."), voor.lastIndexOf("!"), voor.lastIndexOf("?")) + 1;
  const eindeRel = na.search(/[.!?]/);
  return tekst.slice(start, eindeRel < 0 ? tekst.length : m.index + eindeRel + 1).trim();
}

/** Twee inhoudswoorden verwijzen naar dezelfde grootheid (exact of 4-teken-stam). */
function zelfdeGrootheid(a: string, b: string): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  if (PROXY_RE.test(a) || PROXY_RE.test(b)) return true;
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4)));
}

/** Tegengestelde richting (#274 #2512): kop/bron en kern spreken elkaar tegen op dezelfde grootheid/gebeurtenis en tijd. */
export function inconsistenteRichting(a: string, b: string): boolean {
  const aOpen = OPEN_RE.test(a), aSluit = SLUIT_RE.test(a);
  const bOpen = OPEN_RE.test(b), bSluit = SLUIT_RE.test(b);
  if ((aOpen && bSluit && !aSluit) || (aSluit && bOpen && !aOpen)) {
    const openZin = aOpen ? zinMetMatch(a, OPEN_RE) : zinMetMatch(b, OPEN_RE);
    const sluitZin = aSluit ? zinMetMatch(a, SLUIT_RE) : zinMetMatch(b, SLUIT_RE);
    // Historisch begin ("begon/startte twintig jaar geleden", "opende in 2006") of andere tijd is geen tegenspraak
    if (!HIST_RE.test(openZin) && !HIST_RE.test(sluitZin) && !verschillendeTijd(openZin, sluitZin)) {
      // Controleer of beide zinnen over dezelfde gebeurtenis/entiteit gaan (minstens één gedeelde inhoudsstam)
      const wO = inhoudsWoorden(openZin.replace(OPEN_RE, " "));
      const wS = inhoudsWoorden(sluitZin.replace(SLUIT_RE, " "));
      if (!wO.length || !wS.length || heeftOverlap(wO, wS) > 0) return true;
    }
  }
  const aStijgt = STIJGT_RE.test(a), aDaalt = DAALT_RE.test(a);
  const bStijgt = STIJGT_RE.test(b), bDaalt = DAALT_RE.test(b);
  if ((aStijgt && bDaalt && !aDaalt) || (aDaalt && bStijgt && !aStijgt)) {
    const reA = aStijgt ? STIJGT_RE : DAALT_RE;
    const reB = bStijgt ? STIJGT_RE : DAALT_RE;
    const zinA = zinMetMatch(a, reA), zinB = zinMetMatch(b, reB);
    const subjA = subjectVoor(a, reA);
    const subjB = subjectVoor(b, reB);
    // Verschillende concrete grootheden (bv. "omzet stijgt" vs "winst daalt") zijn niet tegenstrijdig
    if (subjA && subjB && !zelfdeGrootheid(subjA, subjB)) return false;
    // Als de grootheid uit A niet terugkomt in B (en B geen proxy gebruikt), geen tegenspraak
    if (subjA && !PROXY_RE.test(subjA) && !new RegExp(`\\b${subjA.slice(0, Math.max(4, subjA.length))}`, "i").test(b) && !(subjB && PROXY_RE.test(subjB))) return false;
    // Verschillende tijdstippen ("vandaag" vs "morgen", "2026" vs "2024") zijn niet tegenstrijdig
    if (verschillendeTijd(zinA, zinB)) return false;
    return true;
  }
  return false;
}

// Nederlandse telwoorden en rangtelwoorden voor brongebonden cijfer- en rangordecontrole (#2512).
const TELWOORDEN: Record<string, number> = {
  nul: 0, een: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10,
  elf: 11, twaalf: 12, dertien: 13, veertien: 14, vijftien: 15, zestien: 16, zeventien: 17, achttien: 18, negentien: 19,
  twintig: 20, dertig: 30, veertig: 40, vijftig: 50, zestig: 60, zeventig: 70, tachtig: 80, negentig: 90, honderd: 100, duizend: 1000,
};
const RANGWOORDEN: Record<string, string> = {
  eerste: "1", tweede: "2", derde: "3", vierde: "4", vijfde: "5", zesde: "6", zevende: "7", achtste: "8", negende: "9", tiende: "10",
  elfde: "11", twaalfde: "12", dertiende: "13", veertiende: "14", vijftiende: "15", zestiende: "16", zeventiende: "17", achttiende: "18", negentiende: "19", twintigste: "20",
};

const normGetal = (raw: string) => raw.replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", ".");

/** Ontleedt uitgeschreven Nederlandse samengestelde telwoorden (bv. "negenhonderdduizend" -> 900000, "veertigduizend" -> 40000, "tweehonderd" -> 200). */
function parseNlTelwoord(w: string): number | null {
  if (w in TELWOORDEN) return TELWOORDEN[w];
  const mDuizend = w.match(/^(.+?)duizend(.*)$/);
  if (mDuizend) {
    const voor = mDuizend[1] ? parseNlTelwoord(mDuizend[1]) : 1;
    const na = mDuizend[2] ? parseNlTelwoord(mDuizend[2]) : 0;
    if (voor !== null && na !== null) return voor * 1000 + na;
  }
  const mHonderd = w.match(/^(.+?)honderd(.*)$/);
  if (mHonderd) {
    const voor = mHonderd[1] ? parseNlTelwoord(mHonderd[1]) : 1;
    const na = mHonderd[2] ? parseNlTelwoord(mHonderd[2]) : 0;
    if (voor !== null && na !== null) return voor * 100 + na;
  }
  const mEn = w.match(/^(een|twee|drie|vier|vijf|zes|zeven|acht|negen)en(twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig)$/);
  if (mEn) return TELWOORDEN[mEn[1]] + TELWOORDEN[mEn[2]];
  return null;
}

function bronGetallen(brontekst: string): Set<string> {
  const set = new Set<string>();
  const s = (brontekst || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  for (const m of s.matchAll(/\b(\d+(?:[.,]\d+)*)(?:\s+(duizend|miljoen|miljard))?\b/g)) {
    const raw = m[1], norm = normGetal(raw), kaal = raw.replace(/[.,]/g, "");
    set.add(raw); set.add(norm); set.add(kaal);
    const num = Number(norm);
    if (Number.isFinite(num) && m[2]) {
      const mul = m[2] === "duizend" ? 1e3 : m[2] === "miljoen" ? 1e6 : 1e9;
      set.add(String(Math.round(num * mul)));
    }
  }
  const ws = woorden(s);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (RANGWOORDEN[w]) set.add(RANGWOORDEN[w]);
    const val = parseNlTelwoord(w);
    if (val !== null) {
      set.add(String(val));
      const next = ws[i + 1];
      if (next === "duizend") set.add(String(val * 1000));
      else if (next === "miljoen") set.add(String(val * 1e6));
      else if (next === "miljard") set.add(String(val * 1e9));
    }
  }
  return set;
}

/** Cijfercontrole tegen de bron (#2512): elk getal (cijfer of groot uitgeschreven telwoord) in de som moet in de bron voorkomen. */
export function verzonnenCijfer(som: SomIn, brontekst: string): boolean {
  if (!brontekst || inhoudsWoorden(brontekst).length < 6) return false;
  const bronSet = bronGetallen(brontekst);
  const somTekst = [som.kop, som.ai, som.samenvatting, ...(som.punten || [])].filter(Boolean).join(" ");
  const s = somTekst.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  for (const m of s.matchAll(/\b(\d+(?:[.,]\d+)*)(?:\s+(duizend|miljoen|miljard))?\b/g)) {
    const raw = m[1], norm = normGetal(raw), kaal = raw.replace(/[.,]/g, "");
    const num = Number(norm);
    const geschaald = Number.isFinite(num) && m[2] ? String(Math.round(num * (m[2] === "duizend" ? 1e3 : m[2] === "miljoen" ? 1e6 : 1e9))) : "";
    if (bronSet.has(raw) || bronSet.has(norm) || bronSet.has(kaal) || (geschaald && bronSet.has(geschaald))) continue;
    return true;
  }
  // Controleer ook uitgeschreven samengestelde/grote telwoorden (bv. "negenhonderdduizend", "driehonderd", "vijftigduizend")
  const ws = woorden(s);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w === "een" || w === "honderden" || w === "duizenden") continue;
    const val = parseNlTelwoord(w);
    if (val === null) continue;
    const next = ws[i + 1];
    const geschaald = next === "duizend" ? val * 1000 : next === "miljoen" ? val * 1e6 : next === "miljard" ? val * 1e9 : val;
    if (geschaald >= 100 && !bronSet.has(String(geschaald)) && !bronSet.has(String(val))) return true;
  }
  return false;
}

function parseLijstEntries(brontekst: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const m of brontekst.matchAll(/(?:^|\n)\s*(\d{1,3})\.\s+([^\n]+)/g)) {
    const ws = inhoudsWoorden(m[2]);
    if (ws.length) map.set(m[1], ws);
  }
  return map;
}

function extractRangZinnen(tekst: string): { rang: string; zin: string }[] {
  const out: { rang: string; zin: string }[] = [];
  const zinnen = (tekst || "").replace(/\b(nr|no)\.\s*(\d)/gi, "$1 $2").split(/(?<=[.!?])\s+|\n+/);
  for (const zin of zinnen) {
    const s = zin.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (const m of s.matchAll(/\b(?:plek|plaats|positie|nummer|nr\.?|no\.?)\s*(\d{1,3})\b/g)) out.push({ rang: m[1], zin });
    for (const m of s.matchAll(/\b(\d{1,3})(?:e|ste|de)\s+(?:plek|plaats|positie|rang)\b/g)) out.push({ rang: m[1], zin });
    for (const m of s.matchAll(/\b(eerste|tweede|derde|vierde|vijfde|zesde|zevende|achtste|negende|tiende|elfde|twaalfde|dertiende|veertiende|vijftiende|zestiende|zeventiende|achttiende|negentiende|twintigste)\s+(?:plek|plaats|positie|rang)\b/g)) {
      if (RANGWOORDEN[m[1]]) out.push({ rang: RANGWOORDEN[m[1]], zin });
    }
    for (const m of s.matchAll(/\b(?:op|naar|staat|eindigt|eindigde|komt|kwam|wordt|werd)\s+(?:de\s+)?(eerste|tweede|derde|vierde|vijfde|zesde|zevende|achtste|negende|tiende)\b/g)) {
      if (RANGWOORDEN[m[1]]) out.push({ rang: RANGWOORDEN[m[1]], zin });
    }
  }
  return out;
}

/** Rangordecontrole tegen de bron (#2512): zowel rangnummer zelf als koppeling tussen entiteit en rangnummer uit lijstjes. */
export function rangordeWijktAf(som: SomIn, brontekst: string): boolean {
  if (!brontekst || inhoudsWoorden(brontekst).length < 6) return false;
  const somTekst = [som.kop, som.ai, som.samenvatting, ...(som.punten || [])].filter(Boolean).join(". ");
  const somRangen = extractRangZinnen(somTekst);
  if (!somRangen.length) return false;
  const bronSet = bronGetallen(brontekst);
  const lijst = parseLijstEntries(brontekst);
  for (const { rang, zin } of somRangen) {
    if (!bronSet.has(rang)) return true;
    // Als de bron een genummerde lijst heeft met o.a. deze rang: controleer of een entiteit uit de zin niet bij een ANDERE rang hoort
    if (lijst.size >= 2 && lijst.has(rang)) {
      // Filter gemeenschappelijke kolomwoorden weg die in >= 2 lijstregels staan (bv. "reizigers", "centraal", "euro")
      const freq = new Map<string, number>();
      for (const ws of lijst.values()) for (const w of new Set(ws)) freq.set(w, (freq.get(w) || 0) + 1);
      const onderscheidend = (ws: string[]) => ws.filter((w) => (freq.get(w) || 0) === 1);
      const zinW = inhoudsWoorden(zin);
      const uniekDeze = onderscheidend(lijst.get(rang)!);
      for (const [andereRang, andereW] of lijst) {
        if (andereRang === rang) continue;
        const uniekAnder = onderscheidend(andereW);
        if (uniekAnder.length && heeftOverlap(zinW, uniekAnder) > 0 && (!uniekDeze.length || heeftOverlap(zinW, uniekDeze) === 0)) return true;
      }
    }
  }
  return false;
}

const ENG_STOP = new Set("the and with from that this have has was were are for will their about into after over more than across several through during before under between while".split(" "));
const NL_STOP = new Set("het een van voor met bij naar door over uit aan ook dat die dit deze zijn was waren wordt worden heeft hebben".split(" "));

function isEngelseBron(tekst: string): boolean {
  const w = woorden(tekst);
  let en = 0, nl = 0;
  for (const x of w) { if (ENG_STOP.has(x)) en++; if (NL_STOP.has(x)) nl++; }
  return en >= 2 && en > nl * 1.5;
}

function inhoudsWoorden(tekst: string): string[] {
  return [...new Set(woorden(tekst).filter((w) => w.length >= 4 && !STOP.has(w) && !ENG_STOP.has(w)))];
}

function heeftOverlap(somWoorden: string[], bronWoorden: string[]): number {
  let n = 0;
  for (const sw of somWoorden) {
    const stam = sw.slice(0, Math.min(5, sw.length));
    if (bronWoorden.some((bw) => bw === sw || bw.startsWith(stam) || sw.startsWith(bw.slice(0, Math.min(5, bw.length))))) n++;
  }
  return n;
}

/** Onderwerpcontrole tegen de bron (#2512): keurt hallucinaties af waarbij de samenvatting over een totaal ander onderwerp gaat (ook bij Engelse bronnen). */
export function onderwerpWijktAf(som: SomIn, brontekst: string): boolean {
  if (!brontekst) return false;
  const bronW = inhoudsWoorden(brontekst);
  if (bronW.length < 6) return false;
  const kernW = inhoudsWoorden(`${som.kop || ""} ${som.ai || ""}`);
  if (kernW.length < 4) return false;
  const allesW = inhoudsWoorden(`${som.kop || ""} ${som.ai || ""} ${som.samenvatting || ""}`);
  if (isEngelseBron(brontekst)) {
    // Bij Engelse bronnen met eigennamen/merken/getallen moet minstens één daarvan (of een cognaat) terugkomen in de vertaling;
    // generieke teksten zonder eigennamen (bv. "heavy rain, flooding" -> "hevige neerslag, overstromingen") niet vals-positief afkeuren.
    const entiteiten = [...new Set((brontekst.match(/\b(?:[A-Z][a-zA-Z0-9-]{2,}|[A-Z]{2,}|\d{2,})\b/g) || [])
      .map((w) => w.toLowerCase())
      .filter((w) => !ENG_STOP.has(w) && !/^(?:the|this|that|there|these|those|when|where|while|after|before|since|heavy|local|officials|people|police|government|report|new|more|many|some|most|first|last|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(w)))];
    if (!entiteiten.length) {
      // Zinsbegin is geen bewijs voor een eigennaam; namen midden in een zin en acroniemen wel.
      const zinnen = [som.kop, som.ai, som.samenvatting].join(". ").split(/[.!?]\s+/);
      const somEntiteiten = zinnen.flatMap((zin) => [
        ...(zin.replace(/^\s*\S+/, "").match(/\b[A-Z][a-zA-Z-]{2,}\b/g) || []),
        ...(zin.match(/\b[A-Z]{2,}\b/g) || []),
      ]).map((w) => w.toLowerCase()).filter((w) => !STOP.has(w));
      return somEntiteiten.length > 0 && heeftOverlap(somEntiteiten, bronW) === 0;
    }
    return heeftOverlap(allesW, entiteiten) === 0 && heeftOverlap(allesW, bronW) === 0;
  }
  if (heeftOverlap(kernW, bronW) === 0) return true;
  return allesW.length >= 8 && heeftOverlap(allesW, bronW) < 2;
}


// ---- Telefoonnummers en spoednummer-verwisseling (o.a. 0900-0904 vs 112) ----
const TEL_RE = /\b(?:0\d{2,3}[-\s]?\d{4,7}|\+31[-\s]?\d{1,3}[-\s]?\d{6,8})\b/g;
const GEEN_SPOED_RE = /\b(?:geen\s+spoed|niet[-\s]?spoed(?:eisend(?:e)?)?|zonder\s+spoed)\b/i;
const ALLEEN_SPOED_RE = /\b(?:bij\s+spoed|levensbedreigend(?:e)?|acuut\s+gevaar|noodgevallen?)\b/i;
const NIET_112_RE = /\b(?:bel\s+niet\s+112|geen\s+112|niet\s+112|alleen\s+(?:bij\s+)?spoed[^.!?]{0,20}112|112\s+alleen\s+(?:bij\s+)?spoed)\b/i;

function extractTelefoons(tekst: string): Set<string> {
  const out = new Set<string>();
  for (const m of (tekst || "").matchAll(TEL_RE)) out.add(m[0].replace(/[-\s]/g, ""));
  return out;
}

/** Controleert of telefoonnummers exact overeenkomen met de bron en niet met 112 zijn verwisseld (bv. 0900-0904 vs 112). */
export function telefoonnummerFout(som: SomIn, brontekst: string): boolean {
  if (!brontekst) return false;
  const somTekst = [som.kop, som.ai, som.samenvatting, ...(som.punten || [])].filter(Boolean).join(". ");
  const bronTels = extractTelefoons(brontekst);
  const somTels = extractTelefoons(somTekst);
  for (const t of somTels) if (!bronTels.has(t)) return true;
  // 0900-0904 / 112 verwisseling: bron noemt 0900-nummer voor geen spoed, som koppelt 112 aan geen spoed (of 0900 aan spoed).
  const bronHeeft0900 = [...bronTels].some((t) => t.startsWith("0900"));
  const bronHeeft112 = /\b112\b/.test(brontekst);
  if (bronHeeft0900 || bronHeeft112) {
    for (const zin of somTekst.split(/(?<=[.!?])\s+|\n+/)) {
      if (/\b112\b/.test(zin) && /\b0900[-\s]?\d{4}\b/.test(zin) && gemengdeAlarmnummersFout(zin)) return true;
      if (/\b112\b/.test(zin) && GEEN_SPOED_RE.test(zin) && !NIET_112_RE.test(zin) && !/\b0900[-\s]?\d{4}\b/.test(zin)) return true;
      if (/\b0900[-\s]?\d{4}\b/.test(zin) && ALLEEN_SPOED_RE.test(zin) && !GEEN_SPOED_RE.test(zin) && !/\b112\b/.test(zin)) return true;
    }
  }
  return false;
}

// ---- Ongesourced commentaar, opvulling en herhaling ----
const OPVULLING_RE = [
  /\b(?:dit|dat)\s+(?:is\s+(?:erg\s+|heel\s+)?belangrijk|gaat\s+over)\b/i,
  /\b(?:dat|dit)\s+(?:blijkt\s+uit|meldt|schrijft|staat\s+in)\s+(?:het|dit)\s+(?:artikel|bericht|stuk)\b/i,
];
const ONGESOURCED_RE = [
  /\bhet\s+is\s+(?:nog\s+)?(?:onduidelijk|afwachten|de\s+vraag)\s+(?:wat|of|hoe)\b/i,
  /\b(?:een\s+)?(?:belangrijke|opvallende|interessante|grote)\s+(?:ontwikkeling|gebeurtenis|stap)\b/i,
];

export function bevatOpvulling(som: SomIn, brontekst?: string): boolean {
  const velden = [som.kop, som.ai, som.samenvatting].filter(Boolean).join(" ");
  if (OPVULLING_RE.some((re) => re.test(velden))) return true;
  if (brontekst && ONGESOURCED_RE.some((re) => re.test(velden) && !re.test(brontekst))) return true;
  // Dubbele/herhalende zinnen binnen kern of binnen samenvatting
  for (const veld of [som.ai, som.samenvatting]) {
    const zinnen = (veld || "").split(/(?<=[.!?])\s+/).map((z) => z.trim()).filter((z) => woorden(z).length >= 5);
    for (let i = 0; i < zinnen.length; i++) {
      for (let j = i + 1; j < zinnen.length; j++) {
        if (woorden(zinnen[i]).join(" ") === woorden(zinnen[j]).join(" ")) return true;
      }
    }
  }
  return false;
}

/** `brontekst` is optioneel: als opgegeven, worden ook richting, cijfers, rangorde en onderwerp tegen de bron gecontroleerd (#2512). */
export function controleerSom(som: SomIn, brontekst?: string): SomUitslag {
  const kop = som.kop || "", ai = som.ai || "", sam = som.samenvatting || "";
  if (!woorden(kop).length) return { ok: false, reden: "kop leeg" };
  if (!woorden(ai).length) return { ok: false, reden: "kern leeg" };
  // Afgebroken tekst (#2612): kern en samenvatting zijn lopende zinnen en eindigen op een eindteken (niet op "dr."); anders nooit publiceren.
  if (!eindigtNetjes(ai) || (sam && !eindigtNetjes(sam))) return { ok: false, reden: "afgebroken tekst" };
  if (bijnaGelijk(ai, kop)) return { ok: false, reden: "kern gelijk aan kop" };
  // Een korte kern die niets aan de kop toevoegt is het Florida-defect (kern = kop + een woord). Lange kernen en de bewust lege samenvatting (dunne bron, bijv. NRC-puzzels) blijven ongemoeid.
  if (woorden(ai).length <= MAX_KORTE_KERN && woorden(sam).length && nieuweWoorden(ai, kop) < MIN_NIEUW) return { ok: false, reden: "kern voegt niets toe aan kop" };
  // Leeg bij een inhoudelijke kern (≥ 6 woorden) is het eerlijke antwoord op een te dunne bron (bijv. NRC-puzzels); kort maar niet leeg is verdacht.
  const nSam = woorden(sam).length;
  if (nSam < MIN_WOORDEN_SAMENVATTING && !(nSam === 0 && woorden(ai).length >= MIN_WOORDEN_SAMENVATTING)) return { ok: false, reden: "samenvatting leeg of te kort" };
  if (nSam && (bijnaGelijk(sam, kop) || bijnaGelijk(sam, ai))) return { ok: false, reden: "samenvatting gelijk aan kop of kern" };
  // Meta-zinnen: AI beschrijft de bron/liveblog i.p.v. nieuws (#40 #41 #78 #2512); tegengestelde richting kop/kern (#274).
  if (bevatMetaZin(kop) || bevatMetaZin(ai) || bevatMetaZin(sam)) return { ok: false, reden: "meta-zin in samenvatting" };
  if (bevatOpvulling(som, brontekst)) return { ok: false, reden: "opvulling of herhaling in samenvatting" };
  if (inconsistenteRichting(kop, ai)) return { ok: false, reden: "tegengestelde richting kop/kern" };
  const gezien: string[] = [], punten: string[] = [];
  for (const p of som.punten || []) {
    if (woorden(p).length < MIN_WOORDEN_PUNT || !puntKlaar(p)) continue; // afgebroken kernpunt weglaten (#2612)
    if (bevatMetaZin(p)) continue; // meta-punt weglaten (#2512)
    if ([kop, ai].some((t) => bijnaGelijk(p, t)) || bijnaGelijk(p, sam, false) || gezien.some((g) => bijnaGelijk(p, g) || bijnaGelijk(g, p))) continue;
    gezien.push(p); punten.push(p);
  }
  const opgeschoond: SomIn = { ...som, punten };
  if (brontekst && woorden(brontekst).length >= 4) {
    if (inconsistenteRichting(brontekst, `${kop}. ${ai}`)) return { ok: false, reden: "tegengestelde richting vs bron" };
    if (onderwerpWijktAf(opgeschoond, brontekst)) return { ok: false, reden: "verkeerd onderwerp vs bron" };
    if (rangordeWijktAf(opgeschoond, brontekst)) return { ok: false, reden: "rangorde wijkt af van bron" };
    if (telefoonnummerFout(opgeschoond, brontekst)) return { ok: false, reden: "verkeerd telefoonnummer vs bron" };
    const voorwaarde = voorwaardeFout(opgeschoond, brontekst);
    if (voorwaarde) return { ok: false, reden: voorwaarde };
    if (gewisseldeNaam(opgeschoond, brontekst)) return { ok: false, reden: "gewisselde naam vs bron" };
    if (verzonnenCijfer(opgeschoond, brontekst)) return { ok: false, reden: "verzonnen cijfer vs bron" };
  }
  return { ok: true, som: opgeschoond };
}

export const samenvattingOk = (som: SomIn, brontekst?: string) => controleerSom(som, brontekst).ok;

/** Gecachete som hergebruiken (#476 #2512): slecht = null (wordt opnieuw gemaakt), anders de som met opgeschoonde punten. */
export function zuiverSom<T extends SomIn>(som: T | null | undefined, brontekst?: string): T | null {
  if (!som || isWeigering(som)) return null;
  // Eerder gecachete, afgebroken tekst: eerst terug tot de laatste hele zin; blijft er geen kern over dan telt de som als afwezig (#2612).
  const h = (t: string) => (!t || eindigtNetjes(t) ? t : herstelTekst(t)); // ongewijzigd laten wat al klopt (geen hash-churn)
  const heel = { ...som, ai: h(som.ai), samenvatting: h(som.samenvatting) };
  const c = controleerSom(heel, brontekst);
  return c.ok ? { ...heel, punten: c.som.punten } : null;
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
