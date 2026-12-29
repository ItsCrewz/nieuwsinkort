import { ams } from "./tijd";

type Kaart = { kop?: string; ai?: string; samenvatting?: string; t?: number };
const BANK = /\b(abn amro|ayvens|bng|ing|nibc|rabobank|sns|triodos|asn bank|deutsche bank|lloyds)\b/g;
const CYBER = /cyber(?:aanval|activiteit|dreiging|incident|proble|risico)|ddos|veiligheidsincident|beveiligings(?:incident|probleem)|security[ -]incident/;
const UITVAL = /storing(?:en)?\b|\boffline\b|uitval|inlogproblemen|\bplat\b|\b(?:niet|nergens|onmogelijk)\b.{0,60}\b(?:inloggen|pinnen|betalen|overmaken|openen|toegang|bij (?:hun |het )?spaargeld)\b|\b(?:inloggen|pinnen|betalen|overmaken)\b.{0,40}\b(?:niet|mislukt|uit|onmogelijk)\b/;
const DIENST = /bank|inloggen|pinnen|betalen|overmaken|spaar(?:geld|rekening|platform)/;
const VERVOLG = /(?:storing|problemen) (?:is |zijn )?verholpen|weer (?:mogelijk|toegang)|gezocht|test\b|misbruiken|\boproep\b|waarschuw|compens|vergoed|schadeloos|terugbetal|betaal[^.!?]* terug|excuses|klachten|geeft uitleg|rechtszaak|rechter|celstraf|kamervragen|jaarcijfers|investeren|cyberbeveiliging|beboet|\beist\b|introduceren|minder storing|uitkering|leefgeld|daklozen|\bgemeenten\b|gemeent\w+.{0,60}(?:vertraag|blijven liggen)|oude (?:bankapp|website)|aandeel|plofkraak|onderhoud|volgend jaar|\bna herstel\b/;
const LAND = /\b(nederland(?:se)?|duitsland|duitse|spanje|spaanse|belgie|belgische|frankrijk|franse|portugal|verenigd koninkrijk)\b/g;
const TERUGBLIK = /terugblik|reconstructie|\b(?:eer)?gister(?:en|ochtend|middag|avond|nacht)\b|\b(?:vorig(?:e)?|afgelopen) (?:jaar|maand|week)\b|\b\d{1,2} (?:januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\b/;
const norm = (tekst: string) => tekst.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const uniek = (waarden: string[]) => [...new Set(waarden)].sort();

export type Gebeurtenis = {
  dag: string;
  organisaties: string[];
  aantal?: number;
  dienst?: "digitaal-bankieren" | "geldautomaten" | "hypotheekportaal";
  type: "uitval" | "vervolg" | "onbekend";
  episode?: string;
  land?: string;
  plaats?: string;
  datum?: string;
  tijd?: string;
  ontkenning: boolean;
};

export function gebeurtenisKenmerken({ kop = "", ai = "", samenvatting = "", t }: Kaart): Gebeurtenis {
  const titel = norm(kop);
  // Achtergrond en ontkende betrokkenheid leveren geen deelnemers of episodebewijs.
  const zinnen = [ai, samenvatting].flatMap((tekst) => tekst.split(/(?<=[.!?;])\s+/))
    .filter((zin) => !/^(?:ook op|eerder|dit gebeurt na|vorige?|afgelopen)\b|\b(?:geen problemen|niet getroffen|probleem niet|is eigenaar|is onderdeel|is een dochter|is gevestigd)\b/i.test(zin));
  const uitleg = zinnen.map(norm);
  const actief = [titel, ...uitleg].join(" ");
  const storingZinnen = zinnen.filter((_, n) => UITVAL.test(uitleg[n]));
  const storingTekst = norm(storingZinnen.join(" "));
  const organisaties = uniek([...actief.matchAll(BANK)].map((m) => m[0]));
  const aantal = /\bdrie (?:nederlandse )?banken\b/.test(titel) ? 3 : undefined;
  const uitval = UITVAL.test(actief) || CYBER.test(titel) && /bank|incident|aanval/.test(titel);
  const typeDienst = (zin: string) => /hypotheek[ -]?portaal/.test(zin)
    ? "hypotheekportaal" : /geld[ -]?automat/.test(zin) ? "geldautomaten" : undefined;
  const dienst = (organisaties.length || aantal || /\bbanken?\b/.test(titel) && CYBER.test(titel)) && (DIENST.test(actief) || uitval || VERVOLG.test(titel))
    ? typeDienst(titel) || typeDienst(storingTekst) || "digitaal-bankieren" : undefined;
  const lokaleGevolgen = /pin|betaal|gemeent/.test(titel) && uitleg.some((zin) => /\b(?:leefgeld|daklozen|uitkeringen)\b/.test(zin));
  const type = dienst && (VERVOLG.test(titel) || lokaleGevolgen) ? "vervolg" : dienst && uitval ? "uitval" : "onbekend";
  const episode = actief.match(/\b(?:ransomware|phishing|datalek)\b/g)?.find((woord) => uitleg.some((zin) =>
    zin.includes(woord) && !/\bgeen\b.{0,45}/.test(zin)) || titel.includes(woord));
  const locatie = (zin: string) => [...zin.matchAll(LAND)].map(([land]) =>
    ({ nederlandse: "nederland", duitse: "duitsland", spaanse: "spanje", belgische: "belgie", franse: "frankrijk" })[land] || land)[0];
  const land = locatie(titel.replace(/^gemeente [^:]+:/, "")) ||
    locatie(storingTekst) || uitleg.filter((zin) => /\b(?:vestiging\w*|dochter)\b/.test(zin)).map(locatie).find(Boolean) ||
    (organisaties.length && organisaties.every((o) => o !== "lloyds" && o !== "deutsche bank") ? "nederland" : undefined);
  const vindPlaats = (zin: string) => zin.match(/\b(?:in|te) ((?:Den |De )?\p{Lu}[\p{L}-]+)\b|\b(\p{Lu}[\p{L}-]+)se vestiging/u)?.slice(1).find(Boolean);
  const plaatsNaam = dienst && (vindPlaats(kop) || storingZinnen.map(vindPlaats).find(Boolean));
  const plaats = plaatsNaam ? norm(plaatsNaam) : undefined;
  const datum = titel.match(TERUGBLIK)?.[0] || storingTekst.match(TERUGBLIK)?.[0];
  const klok = (titel + " " + storingTekst).match(/\b(\d{1,2})[:.](\d{2}) uur\b/);
  const tijd = klok && klok[1].padStart(2, "0") + ":" + klok[2];
  return { dag: t && t > 0 && Number.isFinite(new Date(t).getTime()) ? ams(t).iso : "", organisaties, aantal, dienst, type,
    episode: episode || (dienst && CYBER.test(actief) ? "cyber" : undefined), land, plaats: plaatsNaam && locatie(norm(plaatsNaam)) ? undefined : plaats, datum, tijd: tijd || undefined,
    ontkenning: /\b(?:geen|nooit)\b/.test(titel) };
}

/** Een leesbare sleutel voor kaarten met voldoende bewijs voor een uitval. */
export function gebeurtenisId(k: Gebeurtenis): string | undefined {
  if (!k.dag || k.type !== "uitval" || !k.organisaties.length) return;
  return [k.dag, k.organisaties.join("+"), k.dienst, k.episode || "uitval", k.land || "", k.plaats || "", [k.datum, k.tijd].filter(Boolean).join(" ")].join("/");
}

/** Expliciete verschillen hebben voorrang op positief matchbewijs. */
export function gebeurtenisVeto(a: Gebeurtenis, b: Gebeurtenis) {
  const uitval = a.type === "uitval" && b.type === "uitval";
  if (uitval && a.episode !== b.episode && (a.episode && a.episode !== "cyber" || b.episode && b.episode !== "cyber")) return "episode";
  if (a.dienst && b.dienst && a.type !== b.type) return "type";
  if (uitval && a.dienst !== b.dienst) return "dienst";
  if (uitval && ((a.land && b.land && a.land !== b.land) || (a.plaats && b.plaats && a.plaats !== b.plaats))) return "plaats";
  if (a.dag && b.dag && (a.dag !== b.dag || a.datum !== b.datum || a.tijd && b.tijd && a.tijd !== b.tijd)) return "tijd";
  if (!uitval && a.ontkenning !== b.ontkenning) return "strekking";
}

/** Deelberichten hebben bewijs nodig uit een kaart die de organisaties samen noemt. */
export function zelfdeGebeurtenis(a: Gebeurtenis, b: Gebeurtenis, ankers: Gebeurtenis[]): boolean {
  if (a.type !== "uitval" || b.type !== "uitval" || !a.dag || gebeurtenisVeto(a, b)) return false;
  if (a.organisaties.length && a.organisaties.join() === b.organisaties.join() && a.episode === b.episode) return true;
  if (!a.organisaties.length || !b.organisaties.length) {
    const [naamloos, benoemd] = a.organisaties.length ? [b, a] : [a, b];
    return !!naamloos.land && naamloos.episode === "cyber" && ankers.some((k) =>
      k.organisaties.length === naamloos.aantal && k.episode === "cyber" &&
      benoemd.organisaties.length > 0 && benoemd.organisaties.every((o) => k.organisaties.includes(o)) &&
      !gebeurtenisVeto(a, k) && !gebeurtenisVeto(b, k));
  }
  const samen = uniek([...a.organisaties, ...b.organisaties]);
  const gedeeld = a.organisaties.some((o) => b.organisaties.includes(o));
  return ankers.some((k) => (gedeeld || k.episode === "cyber") && samen.every((o) => k.organisaties.includes(o)) &&
    !gebeurtenisVeto(a, k) && !gebeurtenisVeto(b, k));
}
