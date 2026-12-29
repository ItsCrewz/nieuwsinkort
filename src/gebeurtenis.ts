import { ams } from "./tijd";

type Kaart = { kop?: string; ai?: string; samenvatting?: string; t?: number };
const BANK = /\b(abn amro|ayvens|bng|ing|nibc|rabobank|sns|triodos|asn bank|deutsche bank|lloyds)\b/g;
const CYBER = /cyber(?:aanval|activiteit|dreiging|incident|proble|risico)|ddos|veiligheidsincident|beveiligings(?:incident|probleem)|security[ -]incident/;
const UITVAL = /storing(?:en)?\b|\boffline\b|uitval|inlogproblemen|\bplat\b|\b(?:niet|geen|nergens|onmogelijk)\b.{0,60}\b(?:inloggen|pinnen|betalen|overmaken|openen|toegang|bij (?:hun |het )?spaargeld)\b|\b(?:inloggen|pinnen|betalen|overmaken)\b.{0,40}\b(?:niet|mislukt|uit|onmogelijk)\b/;
const DIENST = /bank|inloggen|pinnen|betalen|overmaken|spaar(?:geld|rekening|platform)/;
const ONTKENNING = /\b(?:ontken\w*|weerspre\w*|logenstraf\w*|betwist\w*|niet waar|onwaar|onjuist|geen (?:sprake van |bank)?(?:storing|uitval))\b/;
const HERSTEL = /\b(?:einde (?:van (?:de )?)?(?:storing|uitval|problemen)|voorbij|opgelost|hersteld|verholpen|(?:werkt|werken|doet het)(?: na (?:de |een )?storing)? weer|(?:weer|opnieuw) (?:beschikbaar|bereikbaar|online|mogelijk|toegang|(?:bij (?:hun |het )?(?:geld|spaargeld))|(?:kunnen )?(?:inloggen|pinnen|betalen|overmaken|bankieren)))\b/;
const NASLEEP = /evalu\w*|compens|vergoed|schadeloos|terugbetal|betaal[^.!?]* terug|excuses|rechtszaak|kamervragen|beboet|\bboete\b/;
const VERVOLG = /gezocht|test\b|misbruiken|\boproep\b|waarschuw|klachten|geeft uitleg|rechter|celstraf|jaarcijfers|investeren|cyberbeveiliging|\beist\b|introduceren|minder storing|uitkering|leefgeld|daklozen|\bgemeenten\b|gemeent\w+.{0,60}(?:vertraag|blijven liggen)|oude (?:bankapp|website)|aandeel|plofkraak|onderhoud|volgend jaar|\bna herstel\b/;
const LAND = /\b(nederland(?:se)?|duitsland|duitse|spanje|spaanse|belgie|belgische|frankrijk|franse|portugal|verenigd koninkrijk)\b/g;
const MAANDEN = "januari februari maart april mei juni juli augustus september oktober november december".split(" ");
const DATUM = new RegExp(`\\b(\\d{1,2}) (${MAANDEN.join("|")})(?: (\\d{4})\\b)?\\b`, "g");
const TERUGBLIK = /terugblik|reconstructie|\b(?:eer)?gister(?:en|ochtend|middag|avond|nacht)\b|\b(?:vorig(?:e)?|afgelopen) (?:jaar|maand|week)\b/;
const LOPEND = /\b(?:nog steeds|nog altijd|op dit moment|blijft|blijven|terwijl|ondertussen)\b/;
const OORZAAK = /\b(telecom|software|netwerk|stroom)[ -]?(?:storing(?:en)?|fout(?:en)?|proble(?:em|men)|uitval|onderbreking)\b/g;
const norm = (tekst: string) => tekst.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const uniek = (waarden: string[]) => [...new Set(waarden)].sort();

export const geldigeGebeurtenisTijd = (t?: number): t is number =>
  typeof t === "number" && t > 0 && Number.isFinite(new Date(t).getTime());
export const gebeurtenisDag = (t?: number) => geldigeGebeurtenisTijd(t) ? ams(t) : undefined;

export type Gebeurtenis = {
  dag: string;
  organisaties: string[];
  aantal?: number;
  storing: boolean;
  dienst?: "digitaal-bankieren" | "geldautomaten" | "hypotheekportaal" | "betaalterminals";
  type: "uitval" | "herstel" | "nasleep" | "onbekend";
  episode?: string;
  oorzaken: string[];
  twijfel: boolean;
  land?: string;
  plaats?: string;
  datum?: string;
  tijd?: string;
  ontkenning: boolean;
};

export function gebeurtenisKenmerken({ kop = "", ai = "", samenvatting = "", t }: Kaart): Gebeurtenis {
  const titel = norm(kop);
  const dag = gebeurtenisDag(t);
  // Achtergrond en ontkende betrokkenheid leveren geen deelnemers of episodebewijs.
  const zinnen = [ai, samenvatting].flatMap((tekst) => tekst.split(/(?<=[.!?;])\s+/))
    .filter((zin) => !/^(?:ook op|dit gebeurt na|vorige?|afgelopen)\b|\b(?:eerder|geen problemen|niet getroffen|probleem niet|is eigenaar|is onderdeel|is een dochter|is gevestigd)\b/i.test(zin));
  const uitleg = zinnen.map(norm);
  const actief = [titel, ...uitleg].join(" ");
  const storingZinnen = zinnen.filter((_, n) => UITVAL.test(uitleg[n]));
  const storingTekst = norm(storingZinnen.join(" "));
  const organisaties = uniek([...actief.matchAll(BANK)].map((m) => m[0]));
  const aantal = /\bdrie (?:nederlandse )?banken\b/.test(titel) ? 3 : undefined;
  const cyber = CYBER.test(titel);
  const uitval = UITVAL.test(actief) || cyber && /problemen/.test(titel);
  const ontkend = ONTKENNING.test(titel);
  const onderzoek = /onderzoek\w*(?!\w| naar (?:een |de )?oplossing)/.test(actief);
  const lopend = [titel, ...uitleg].some((zin) => LOPEND.test(zin) && UITVAL.test(zin));
  const vervolg = ontkend || VERVOLG.test(titel) || NASLEEP.test(actief) || onderzoek && !lopend;
  const herstel = [titel, ...uitleg].some((zin) => zin.split(/\bmaar\b/).some((deel) =>
    HERSTEL.test(deel) && !/\b(?:niet|geen|nooit|verwacht\w*|hoopt?|zodra|totdat)\b/.test(deel)));
  const typeDienst = (zin: string) => /hypotheek[ -]?portaal/.test(zin)
    ? "hypotheekportaal" : /geld[ -]?automat/.test(zin) ? "geldautomaten" :
      /betaalterminal|pin[ -]?(?:automaat|automaten|storing)/.test(zin) ? "betaalterminals" : undefined;
  const bank = organisaties.length || aantal || /\bbanken?\b/.test(titel) && cyber;
  const dienst = typeDienst(titel) || typeDienst(storingTekst) ||
    (bank && (DIENST.test(actief) || uitval || vervolg || herstel) ? "digitaal-bankieren" : undefined);
  const lokaleGevolgen = /pin|betaal|gemeent/.test(titel) && uitleg.some((zin) => /\b(?:leefgeld|daklozen|uitkeringen)\b/.test(zin));
  const type = !dienst ? "onbekend" : vervolg || lokaleGevolgen ? "nasleep" : herstel ? "herstel" : uitval ? "uitval" : "onbekend";
  const episode = actief.match(/\b(?:ransomware|phishing|datalek)\b/g)?.find((woord) => uitleg.some((zin) =>
    zin.includes(woord) && !/\bgeen\b.{0,45}/.test(zin)) || titel.includes(woord));
  const locatie = (zin: string) => [...zin.matchAll(LAND)].map(([land]) =>
    ({ nederlandse: "nederland", duitse: "duitsland", spaanse: "spanje", belgische: "belgie", franse: "frankrijk" })[land] || land)[0];
  const land = locatie(titel.replace(/^gemeente [^:]+:/, "")) ||
    locatie(storingTekst) || uitleg.filter((zin) => /\b(?:vestiging\w*|dochter)\b/.test(zin)).map(locatie).find(Boolean) ||
    (organisaties.length && organisaties.every((o) => o !== "lloyds" && o !== "deutsche bank") ? "nederland" : undefined);
  let twijfel = false;
  const oorzaken = uniek([titel, ...uitleg].flatMap((zin) => zin.split(/[.!?;,]|\bmaar\b/).flatMap((deel) => {
    if (/\b(?:uitgesloten|uitsluiten|geen aanwijzingen|geen sprake|niet (?:de oorzaak|bevestigd)|ontken\w*)\b/.test(deel)) return [];
    const niet = (index: number) => /\b(?:geen|zonder|noch|(?<!lukt |kan |werkt |werken |gaat |ging )niet door) (?:een )?$/.test(deel.slice(0, index));
    const cyber = deel.search(CYBER);
    const oorzaken = [...Array.from(deel.matchAll(OORZAAK)).filter((m) => !niet(m.index)).map((m) => m[1]),
      ...(cyber >= 0 && !niet(cyber) ? ["cyber"] : [])];
    if (oorzaken.length && /\b(?:mogelijk(?:e)?|wellicht|misschien|vermoedelijk|vermoeden)\b/.test(deel)) twijfel = true;
    return oorzaken;
  })));
  const vindPlaats = (zin: string) => zin.match(/\b(?:in|te|[Gg]eldautomaten|[Bb]etaalterminals|[Pp]inautomaten) ((?:Den |De )?\p{Lu}[\p{L}-]+)\b|\b(\p{Lu}[\p{L}-]+)se vestiging/u)?.slice(1).find(Boolean);
  const plaatsNaam = dienst && (vindPlaats(kop) || storingZinnen.map(vindPlaats).find(Boolean));
  const plaats = plaatsNaam ? norm(plaatsNaam) : undefined;
  const andereDatum = (zin: string) => zin.match(TERUGBLIK)?.[0] || [...zin.matchAll(DATUM)].find((m) =>
    !dag || +m[1] !== dag.d || MAANDEN[dag.m - 1] !== m[2] || m[3] && +m[3] !== dag.y)?.[0];
  const datum = andereDatum(titel) || andereDatum(storingTekst);
  const klok = (titel + " " + storingTekst).match(/\b([01]?\d|2[0-3])(?::([0-5]\d)\b|\.([0-5]\d) uur\b)/);
  const tijd = klok ? klok[1].padStart(2, "0") + ":" + (klok[2] || klok[3]) : undefined;
  return { dag: dag?.iso || "", organisaties, aantal, dienst, type, oorzaken, twijfel, storing: uitval || herstel,
    episode: episode || (/\bgegevens\b.{0,30}\bgelekt\b/.test(actief) ? "datalek" : oorzaken.includes("cyber") ? "cyber" : undefined), land, plaats: plaatsNaam && locatie(norm(plaatsNaam)) ? undefined : plaats, datum, tijd,
    ontkenning: ontkend || /\b(?:geen|nooit)\b/.test(titel) };
}

/** Een leesbare sleutel voor kaarten met voldoende bewijs voor een fase van de storing. */
export function gebeurtenisId(k: Gebeurtenis): string | undefined {
  if (!k.dag || k.type !== "uitval" && k.type !== "herstel" || k.twijfel || k.oorzaken.length > 1 || !k.organisaties.length) return;
  return [k.dag, k.organisaties.join("+"), k.dienst, k.episode && k.episode !== "cyber" ? k.type + "-" + k.episode : k.type, k.land || "", k.plaats || "", [k.datum, k.tijd].filter(Boolean).join(" "), k.oorzaken[0] || ""].join("/");
}

/** Expliciete verschillen hebben voorrang op positief matchbewijs. */
export function gebeurtenisVeto(a: Gebeurtenis, b: Gebeurtenis) {
  const uitval = a.type === "uitval" && b.type === "uitval";
  if (!a.dienst || !b.dienst || !a.storing && !b.storing) return;
  if (a.episode !== b.episode && (a.episode && a.episode !== "cyber" || b.episode && b.episode !== "cyber")) return "episode";
  if (a.type === "onbekend" && b.type === "onbekend") return;
  if (a.type !== b.type) return "type";
  if (uitval && (!a.dag || !b.dag)) return "tijd";
  if (uitval && (a.twijfel || b.twijfel || a.oorzaken.length > 1 || b.oorzaken.length > 1 || a.oorzaken[0] && b.oorzaken[0] && a.oorzaken[0] !== b.oorzaken[0])) return "oorzaak";
  if (uitval && a.dienst !== b.dienst) return "dienst";
  if (uitval && ((a.land && b.land && a.land !== b.land) || (a.plaats && b.plaats && a.plaats !== b.plaats))) return "plaats";
  if (a.dag && b.dag && (a.dag !== b.dag || a.datum !== b.datum || a.tijd && b.tijd && a.tijd !== b.tijd)) return "tijd";
  if (!uitval && a.ontkenning !== b.ontkenning) return "strekking";
}

/** Deelberichten hebben bewijs nodig uit een kaart die de organisaties samen noemt. */
export function zelfdeGebeurtenis(a: Gebeurtenis, b: Gebeurtenis, ankers: Gebeurtenis[]): boolean {
  if (a.type !== "uitval" || b.type !== "uitval" || !a.dag || a.dag !== b.dag || gebeurtenisVeto(a, b)) return false;
  if (a.organisaties.length && a.organisaties.join() === b.organisaties.join()) return true;
  if (!a.organisaties.length || !b.organisaties.length) {
    const [naamloos, benoemd] = a.organisaties.length ? [b, a] : [a, b];
    if (!naamloos.land || !naamloos.aantal || naamloos.episode !== "cyber" ||
      !benoemd.organisaties.length && (benoemd.aantal !== naamloos.aantal || benoemd.episode !== "cyber")) return false;
    const passend = ankers.filter((k) => k.organisaties.length === naamloos.aantal && k.episode === "cyber" &&
      benoemd.organisaties.every((o) => k.organisaties.includes(o)) && k.dag === a.dag &&
      !gebeurtenisVeto(a, k) && !gebeurtenisVeto(b, k));
    return new Set(passend.map((k) => k.organisaties.join())).size === 1;
  }
  const samen = uniek([...a.organisaties, ...b.organisaties]);
  const gedeeld = a.organisaties.some((o) => b.organisaties.includes(o));
  return ankers.some((k) => (gedeeld || k.episode === "cyber") && samen.every((o) => k.organisaties.includes(o)) &&
    k.dag === a.dag && !gebeurtenisVeto(a, k) && !gebeurtenisVeto(b, k));
}
