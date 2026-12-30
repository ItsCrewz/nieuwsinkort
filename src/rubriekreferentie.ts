// Automatische referenties voor offline metingen. Zie docs/rubriekmeting.md.
import bronnenlijst from "../public/bronnen.json";
import { bronSleutel } from "./uitgever";
import type { CatSource } from "./sources";
import type { Cat } from "./types";

export type RubriekBron = { site?: string; href?: string };
type Bron = { naam: string; groepen: Set<string> };
const opNaam = new Map<string, Bron>();
const opHost = new Map<string, Bron>();
const catalog: { groepen: { id: string; bronnen: CatSource[] }[] } = bronnenlijst;
for (const groep of catalog.groepen) {
  for (const bron of groep.bronnen) {
    const naam = bronSleutel(bron.naam);
    const regel = opNaam.get(naam) ?? { naam: bron.naam, groepen: new Set<string>() };
    regel.groepen.add(groep.id);
    opNaam.set(naam, regel);
    for (const alias of bron.alias ?? []) opNaam.set(bronSleutel(alias), regel);
    for (const host of bron.hosts ?? []) opHost.set(host, regel);
  }
}

// De acht bestaande primaire bronnen en de vier aparte tekstbronnen uit #1636.
const primair = ["haarlem.nl", "rijksoverheid.nl", "cbs.nl", "knmi.nl", "om.nl", "nvwa.nl", "igj.nl", "ilent.nl"];
const sinds1636 = ["tweedekamer.nl", "afm.nl", "autoriteitpersoonsgegevens.nl", "rechtspraak.nl"];
export const officieleBronnen = [...primair, ...sinds1636].map((host) => ({
  host, naam: opHost.get(host)?.naam ?? host, groep: sinds1636.includes(host) ? "#1636" : "primair",
}));

function bronUrl(href?: string) {
  try {
    const url = new URL(href ?? "");
    return ["https:", "http:"].includes(url.protocol) ? url : null;
  } catch { return null; }
}

function domeinVan(host: string) {
  const delen = host.replace(/\.$/, "").split(".");
  return delen.map((_, n) => delen.slice(n).join(".")).find((domein) => opHost.has(domein));
}

export function rubriekBron(b: RubriekBron) {
  const host = domeinVan(bronUrl(b.href)?.hostname ?? "");
  return { host, bron: (host && opHost.get(host)) || opNaam.get(bronSleutel(b.site?.split(" · ")[0] ?? "")) };
}

const secties = new Map<string, Cat>([
  ["binnenland", "nl"], ["buitenland", "buitenland"], ["wereld", "buitenland"],
  ["voetbal", "voetbal"], ["formule-1", "f1"], ["auto", "auto"],
  ["achterklap", "showbizz"], ["entertainment", "showbizz"], ["show", "showbizz"],
  ["tech", "tech"], ["haarlem", "haarlem"],
]);
const redactioneleDomeinen = new Set(["nos.nl", "nu.nl", "ad.nl", "rtl.nl", "nrc.nl", "telegraaf.nl", "volkskrant.nl", "trouw.nl", "rodi.nl", "espn.nl"]);
const specialistisch = new Set(["tech", "auto", "voetbal", "f1", "showbizz", "haarlem"]);

function labelVanBron(b: RubriekBron): Cat | null {
  const { host, bron } = rubriekBron(b);
  if (!bron) return null;
  if (host && sinds1636.includes(host)) return "nl";
  if (host && primair.includes(host)) return host === "haarlem.nl" ? "haarlem" : "nl";
  if (host && redactioneleDomeinen.has(host)) {
    const pad = bronUrl(b.href)?.pathname.toLowerCase().split("/").filter(Boolean) ?? [];
    const sectie = host === "rtl.nl" && pad[0] === "boulevard" ? "showbizz" : secties.get(pad[0] ?? "");
    if (sectie) return sectie;
  }
  const [groep] = bron.groepen;
  return bron.groepen.size === 1 && specialistisch.has(groep) ? groep as Cat : null;
}

function enigLabel(labels: (Cat | null)[]) {
  const gevonden = new Set(labels.filter((label): label is Cat => label !== null));
  return gevonden.size === 1 ? [...gevonden][0] : null;
}

// Sterke koptermen. Bij meerdere onderwerpsignalen onthoudt de regel zich.
const onderwerpen: [Cat, RegExp][] = [
  ["f1", /\b(?:formule[- ]1|f1|max verstappen|grand prix)\b/iu],
  ["voetbal", /\b(?:eredivisie|premier league|champions league|voetballers?|voetbalclub|voetbalwedstrijd|voetbalcoach|voetbaltrainer)\b/iu],
  ["sport", /\b(?:darts?|darttoernooi|schaatsen|schaatser|tennis|tennisser|wielrennen|wielrenner|veldrijden|basketbal|hockey|marathonloper)\b/iu],
  ["auto", /\b(?:crashtest|actieradius|proefrit|showroom|stekkermodel|autoverkoop|autofabrikant)\b/iu],
  ["tech", /\b(?:android|iphone|ios|malware|ransomware|zero[- ]day|softwarelek|processor|smartphone|usb-c|linux|kwetsbaarheid in)\b/iu],
  ["showbizz", /\b(?:actrice|acteur|zangeres|zanger|filmfestival|filmtrailer|realityserie|realityster|televisieserie|tv-serie|concerttournee)\b/iu],
  ["politiek", /\b(?:fractie verklaart|partijstandpunt)\b/iu],
];
const misdaad = /\b(?:arrestatie|arrestaties|veroordeeld|celstraf|doodgeschoten|schietpartij|moordzaak|witwassen)\b/iu;
const lokaal = /\b(?:haarlem(?:s|se|mer|mers)?)\b/iu;
const nederlands = /\b(?:nederland(?:s|se)?|amsterdam|rotterdam|utrecht|den haag|doetinchem|binnenhof|tweede kamer|nederlandse toezichthouder|hoge raad|openbaar ministerie|cbs|nvwa|knmi)\b/iu;
const buitenlands = /\b(?:gaza|oekraïne|taiwan|groenland|venezuela|somalië|somaliland|sudan|buitenlandse|belgië|duitsland|frankrijk|washington|berlijn|londen|verenigde staten|brazilië|moskou|china|rusland|israël|spanje|italië|japan|myanmar|ira(n|k)|turkije|noord-korea|zuid-korea)\b/iu;

export function rubriekUitKop(kop: string): Cat | null {
  const thema = onderwerpen.filter(([cat, patroon]) => !(cat === "showbizz" && misdaad.test(kop)) && patroon.test(kop));
  if (thema.length) return thema.length === 1 ? thema[0][0] : null;
  const buiten = buitenlands.test(kop);
  if (lokaal.test(kop)) return buiten ? null : "haarlem";
  const binnen = nederlands.test(kop);
  return binnen === buiten ? null : binnen ? "nl" : "buitenland";
}

export function rubriekUitBronnen(bronnen: RubriekBron[]): Cat | null {
  return enigLabel(bronnen.map(labelVanBron));
}
