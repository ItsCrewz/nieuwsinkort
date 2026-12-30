// Gerichte controles op aantoonbare claimversterking. Vergelijk per zin, ook voor los getoonde koppen en punten.
export type FeitVelden = { kop?: string; ai?: string; samenvatting?: string; punten?: readonly string[] };
export type VoorwaardeFout = "spoedvoorwaarde" | "medische onzekerheid" | "medische doelgroep" | "geldigheidsvoorwaarde" | "wetsstatus" | "ontkenning" | "toeschrijving";

export const feitVelden = (s: FeitVelden) => [s.kop, s.ai, s.samenvatting, ...(Array.isArray(s.punten) ? s.punten : [])]
  .filter((x): x is string => typeof x === "string" && !!x.trim());
// Een punt in een getal of afkorting is geen bruikbare zinsgrens.
export const feitzinnen = (tekst: string) => tekst.trim().split(/(?<=[!?])\s+|(?<!\b\p{L}\.)(?<=\.)\s+(?=[\p{Lu}\d“'"])|\n+|\s*\/\/\s*/u);
const tokens = (s: string) => new Set(s.match(/[\p{L}\p{N}]{4,}/gu) || []);
const overlap = (a: Set<string>, b: string) => [...tokens(b)].filter((w) => a.has(w)).length;

const MEDISCH = /\b(?:medicijn\w*|geneesmiddel\w*|vaccin\w*|behandeling\w*|bijwerking\w*|patiënt\w*|besmetting\w*|infectie\w*)\b/;
const ONZEKER = /\b(?:kan|kunnen|mogelijk\w*|vermoedelijk|wellicht|waarschijnlijk|lijkt|lijken|zou|zouden)\b/;
const DOELGROEP = /\b(?:alleen|uitsluitend) (?:voor|bij) ([^.!?;,]+)/;
const MEDISCHE_GROEP = /\b(?:kinderen|jongeren|volwassenen|ouderen|zwangeren|zwangere vrouwen|patiënten met [\p{L}-]+)\b/u;
const BEDRAG = /(?:€\s*\d+(?:[.,]\d+)*|\b\d+(?:[.,]\d+)*\s*(?:euro\b|procent\b|%))/g;
const TERMIJN = /\b(vanaf|tot en met|tot|alleen voor|uitsluitend voor|met ingang van) ([^!?;,]+?)(?=\.(?!\d)|$|[,!?;]| (?:vanaf|tot|alleen|uitsluitend|met ingang van) )/g;
const GROEP_STOP = new Set(["mensen", "personen", "geldt", "bedraagt", "bedrag", "wordt", "worden", "gebruikt", "toegekend"]);
const DATUMDEEL = /^(?:(?:\d{1,2} )?(?:januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)(?: \d{4})?|\d{1,2}[-/]\d{1,2}(?:[-/]\d{4})?|\d{4})\b/;
// In de AFM-feed staan de grens en het percentage in opeenvolgende zinnen.
const RENTE = /\btoetsrente\b/;
const RENTE_PCT = /\btoetsrente\b.*(?:%|\bprocent\b)|(?:%|\bprocent\b).*\btoetsrente\b/;
const RENTE_BEREIK = /\bvoor hypotheken met een rentevastperiode korter dan (tien|10) jaar\b/;
const RENTE_BEHOUDEN = /\brentevast(?:e|periode)?\b.*\b(?:korter|minder) dan (?:tien|10) jaar\b/;
const WET = /\b(?:wet|wetsvoorstel|wetgeving|regeling|verbod|maatregel)\w*\b/;
const VOORSTEL = /\b(?:wetsvoorstel|voorstel|voorgesteld|stelt voor|wil|plan)\b/;
const AANGENOMEN = /\b(?:aangenomen|goedgekeurd)\b/;
const GELDT = /\b(?:geldt|is van kracht|is in werking getreden|is verplicht)\b/;
const wetsStatus = (s: string) => GELDT.test(s) ? 2 : AANGENOMEN.test(s) ? 1 : 0;
const ONTKENNING = /\b(?:geen|niet|nooit)\b/;
const ONTKENDE_CLAIM = /\b(?:is|zijn|was|waren|heeft|hebben|wordt|worden) (?:nog )?(?:geen|niet) ([^.!?;,]+)/;
const TOESCHRIJVING = /\b[Vv]olgens\s+((?:de |het )?[\p{Lu}][\p{L}-]*(?:\s+[\p{Lu}][\p{L}-]*)*|de politie|de brandweer|de minister|het onderzoek)(?=\W|$)/u;
const SPOED = /\b(?:spoed|spoedeisend\w*|nood\w*|direct gevaar|acuut gevaar|levensgevaar|levensbedreigend\w*|brand|gewonden)\b/;
const ZONDER_SPOED = /\b(?:geen|zonder|niet[- ]?)\s*spoed\w*\b/;
const BEL_112 = /\b(?:bel|bellen|belt|bel je|bel dan)\s+(?:altijd\s+)?112\b/;
const NIET_BELLEN = /\b(?:bel niet|geen|niet)\s+112\b/;

const naamParen = (s: string) => [...s.matchAll(/\b(\p{Lu}[\p{Ll}-]{2,})[ \t]+(\p{Lu}[\p{Ll}-]{2,})\b/gu)];
export function gewisseldeNaam(som: FeitVelden, bron: string): boolean {
  const bronNamen = naamParen(bron);
  return feitVelden(som).some((veld) => naamParen(veld).some(([naam, voornaam, achternaam]) =>
    bronNamen.some(([, voor, achter]) => achter === achternaam && voor !== voornaam) &&
    !bronNamen.some(([n]) => n === naam)));
}

const kleineLetters = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const bedragSleutels = (s: string) => (s.match(BEDRAG) || []).map((b) => b.match(/\d+(?:[.,]\d+)*/)?.[0] + (/%|procent/.test(b) ? "%" : " euro"));
const toeschrijver = (s: string) => kleineLetters(s.match(TOESCHRIJVING)?.[1] || "").replace(/^(?:de|het) /, "");

function termijnOntbreekt(bron: string, tekst: string): boolean {
  for (const [, signaal, voorwaarde] of bron.matchAll(TERMIJN)) {
    const tijd = /^(?:vanaf|tot|tot en met|met ingang van)$/.test(signaal);
    const datum = tijd ? voorwaarde.match(DATUMDEEL)?.[0] : undefined;
    const groep = tijd ? [] : [...tokens(voorwaarde)].filter((w) => !GROEP_STOP.has(w));
    if (!datum && !groep.length) continue;
    const behouden = [...tekst.matchAll(TERMIJN)].some(([, soort, inhoud]) =>
      (soort === signaal || (["vanaf", "met ingang van"].includes(soort) && ["vanaf", "met ingang van"].includes(signaal)) ||
        (["alleen voor", "uitsluitend voor"].includes(soort) && ["alleen voor", "uitsluitend voor"].includes(signaal))) &&
      (tijd ? inhoud.match(DATUMDEEL)?.[0] === datum : groep.every((w) => tokens(inhoud).has(w))));
    if (!behouden) return true;
  }
  return false;
}

export function voorwaardeFout(som: FeitVelden, bron: string): VoorwaardeFout | null {
  const bronKlein = kleineLetters(bron);
  if (!/\b112\b|0900|volgens|(?:geen|niet) |€|euro|procent|%/.test(bronKlein) && !MEDISCH.test(bronKlein) && !WET.test(bronKlein)) return null;
  const stukken = feitzinnen(bron).map((origineel) => ({ origineel, tekst: kleineLetters(origineel) }));
  const renteBereik = RENTE_BEREIK.test(bronKlein) && RENTE.test(bronKlein);
  const spoedBron = /\b112\b/.test(bronKlein) && SPOED.test(bronKlein);
  for (const veld of feitVelden(som)) {
    for (const origineel of feitzinnen(veld)) {
      const tekst = kleineLetters(origineel);
      if (spoedBron && NIET_BELLEN.test(tekst) && SPOED.test(tekst) && !ZONDER_SPOED.test(tekst)) return "spoedvoorwaarde";
      if (spoedBron && BEL_112.test(tekst) && !NIET_BELLEN.test(tekst) &&
          (!SPOED.test(tekst) || (ZONDER_SPOED.test(tekst) && !/\b0900[- ]?\d{4}\b/.test(tekst)))) return "spoedvoorwaarde";
      if (/\b0900[- ]?\d{4}\b.*\bin plaats van 112\b/.test(tekst) && !ZONDER_SPOED.test(tekst)) return "spoedvoorwaarde";
      if (renteBereik && RENTE_PCT.test(tekst) && !RENTE_BEHOUDEN.test(tekst)) return "geldigheidsvoorwaarde";
      const woorden = tokens(tekst), bedragen = bedragSleutels(tekst);
      const status = WET.test(tekst) && !/\b(?:als|indien|zodra)\b|\bnog niet\b/.test(tekst) ? wetsStatus(tekst) : 0;
      const genoemd = toeschrijver(origineel);
      for (const stuk of stukken) {
        const referentie = stuk.tekst;
        if (tekst === referentie || tekst.replace(/[.!?]$/, "") === referentie.replace(/[.!?]$/, "")) continue;
        const gelijk = overlap(woorden, referentie);
        if (gelijk < 2) continue;
        // Bij meerdere bronzinnen kan een even specifieke, volledige zin de herformulering dragen.
        const alternatief = (test: (x: typeof stuk) => boolean) => stukken.some((x) =>
          x !== stuk && overlap(woorden, x.tekst) >= gelijk && test(x));
        if (MEDISCH.test(referentie) && MEDISCH.test(tekst) && gelijk >= 3) {
          if (ONZEKER.test(referentie) && !ONZEKER.test(tekst) && !alternatief((x) => !ONZEKER.test(x.tekst))) return "medische onzekerheid";
          const doelgroep = referentie.match(DOELGROEP)?.[1].match(MEDISCHE_GROEP)?.[0];
          if (doelgroep && !tekst.includes(doelgroep)) return "medische doelgroep";
        }
        if (bedragen.length && bedragSleutels(referentie).some((b) => bedragen.includes(b)) && termijnOntbreekt(referentie, tekst)) return "geldigheidsvoorwaarde";
        if (status && WET.test(referentie) && (VOORSTEL.test(referentie) || AANGENOMEN.test(referentie)) &&
            wetsStatus(referentie) < status && !alternatief((x) => wetsStatus(x.tekst) >= status)) return "wetsstatus";
        const negatief = referentie.match(ONTKENDE_CLAIM)?.[1];
        if (gelijk >= 3 && negatief && overlap(woorden, negatief) >= 1 && !ONTKENNING.test(tekst) &&
            !alternatief((x) => !ONTKENNING.test(x.tekst))) return "ontkenning";
        const spreker = toeschrijver(stuk.origineel);
        if (gelijk >= 3 && spreker && spreker !== genoemd && (genoemd || !tekst.includes(spreker)) &&
            !alternatief((x) => genoemd ? toeschrijver(x.origineel) === genoemd : !toeschrijver(x.origineel))) return "toeschrijving";
      }
    }
  }
  return null;
}
