// Meet-only (#1616): herkent hetzelfde nieuwsfeit op meerdere kaarten, ook met andere woorden. Verandert niets aan de site en is geen
// productie-matcher (dat is #1608). Kent alleen bankuitval en de uitkeringsvertraging die daarop volgt, plus de strenge titelregel van de
// oude teller voor kaarten zonder bank. Bij twijfel apart: liever een gemiste dubbel dan een valse.
import { meetDubbelGroepen } from "./dubbelmeting";
import { ams } from "./tijd";

export type MeetKaart = { id: string; kop: string; ai?: string; samenvatting?: string; punten?: string[]; t?: number; feitContext?: string[] };
export type FeitGroep = { soort: "bankuitval" | "uitkering" | "titel"; ids: string[]; koppen: string[] };

const BANK = /\b(ABN[ -]AMRO|Ayvens|BNG|ING|NIBC|Rabobank|SNS|Triodos|ASN|Lloyds)\b|\b(Bank Nederlandse Gemeenten|Deutsche Bank)\b/g;
// Zinnen die een bank noemen zonder dat die getroffen is.
const NIET_GETROFFEN = /geen problemen|niet getroffen|speelt dit (?:probleem )?niet|onderdeel van|dochter van|eigenaar van|Nederlandsche Bank|Europese Centrale Bank/i;
const DRIE = /\b(?:drie|3) (?:Nederlandse )?banken\b/i;
const UITVAL = /storing|cyber|ransomware|ddos|offline|\bplat\b|niet (?:meer )?(?:kunnen |kan )?(?:in ?loggen|betalen|pinnen)|kunnen (?:\S+ )?niet|kunnen (?:nergens|geen)\b|niet bij (?:hun )?(?:spaar)?geld|(?:in ?loggen|pinnen|betalen)\b.*(?:mislukt|lukt niet)|inloggen uit\b|geen toegang|problemen|uit de lucht|onbereikbaar/i;
const TOEGANG = /in ?loggen|ingelogd|betalen|pinnen|overmaken|offline|rekening|spaargeld|\bapps?\b|bankapp|bankieren|toegang|geldautoma|terminal|portaal|systemen|cyber|storing/i;
// Vervolg, nasleep, herstel, beleid of buitenland in de kop: een ander feit dan de lopende uitval.
const KOP_ANDERS = /gisteren|gisteravond|vorig\w* (?:jaar|week|maand)|afgelopen|terugblik|reconstructie|na (?:de |een )?(?:storing|uitval)|\bweer\b(?! (?:offline|plat))|herstel|verholpen|opgelost|voorbij|\beinde\b|\bgeen storing|ontken|weerspreek|niet waar|verdacht|rechter|rechtszaak|celstraf|\beist\b|boete|beboet|kamervragen|invest|versterken|\btest\b|waarschuw|nepmails|oplichters|misbruik|vergoed|compens|excuses|terugbetalen|schadeloos|betaalt .*terug|klachten|klagen|uitleg over|adviseert|\badvies\b|onderzoek(?![^.]*nog (?:steeds )?niet)|evaluatie|oproep|gezocht|kostte|jaarcijfers|introduc|minder storingen|consumentenbond|\boude\b|aandeel|plofkraak|volgend jaar|veroorzaakt door|criminelen|klantgegevens|phishingcampagne|betalingen|\bgemeenten kunnen niet (?:betalen|uitkeren)|vertraag|uitkering|leefgeld|daklozen|Belg|Spanje|Spaans|Duits|Portugal|Portugese|Frankrijk/i;
const TEKST_ANDERS = /\bkunnen (?:inmiddels )?weer\b|werkt (?:\S+ )?weer\b|\b(?:kondigt|zegt) [^.]*(?:onderzoek|evaluatie)[^.]*(?:aan|toe)\b|Duitse dochter/i;
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const DATUM = new RegExp(`\\b(\\d{1,2}) (${MAANDEN.join("|")})(?: (\\d{4}))?`, "i");
const OORZAAK = /ransomware|phishing|softwarefout|stroomstoring|netwerkstoring|telecomstoring|ddos|verlopen certificaat|kapotte router|mislukte update/gi;
const DIENSTEN: [string, RegExp][] = [["automaat", /geldautomaat|geldautomaten/i], ["hypotheek", /hypotheek/i], ["terminal", /betaalterminal/i], ["app", /\bapps?\b|bankapp/i]];
const STEDEN = /\b(Amsterdam|Rotterdam|Den Haag|Utrecht|Eindhoven|Groningen|Haarlem|Nijmegen|Tilburg|Almere|Breda|Arnhem|Leeuwarden|Zwolle)\b/g;
const LAND = /\bin (Spanje|Duitsland|België|Portugal|Frankrijk)\b/g;

const uniek = (s: string[]) => [...new Set(s)].sort();
const zinnen = (s: string) => s.split(/(?<=[.!?])\s+/u).filter(Boolean);

type Kenmerk = { dag: string; soort: "bankuitval" | "uitkering"; banken: string[]; drie: boolean; dims: string[] };

function banken(delen: string[]) {
  return uniek(delen.flatMap(zinnen).filter((z) => !NIET_GETROFFEN.test(z)).flatMap((z) => [...z.matchAll(BANK)].map((m) => {
    const naam = m[0].toLowerCase().replace("-", " ");
    return naam === "bank nederlandse gemeenten" ? "bng" : naam;
  })));
}

function anderDag(kop: string, dag: string) {
  const m = kop.match(DATUM);
  if (!m) return false;
  const iso = `${m[3] || dag.slice(0, 4)}-${String(MAANDEN.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return iso !== dag;
}

// Herstel van een andere bank dan BNG zegt niets over de uitkeringen.
const ANDERE_BANK_HERSTELD = /\b(?:ABN[ -]AMRO|Ayvens|ING|NIBC|Rabobank|SNS|Triodos|ASN|Lloyds) (?:is )?weer (?:in de lucht|online|bereikbaar)\b/g;

/** `null` = geen bankbericht (dan telt de titelregel); `false` = wel een bankbericht maar geen lopende uitval. */
function kenmerk(k: MeetKaart): Kenmerk | false | null {
  const uitleg = [k.ai || "", k.samenvatting || "", ...(k.punten || [])];
  const delen = [k.kop, ...uitleg], tekst = delen.join(" ");
  const namen = banken(delen), drie = DRIE.test(`${k.kop} ${k.ai || ""}`);
  if (!namen.length && !drie && !/\bbanken\b|digitaal bankieren|\b(?:in ?loggen|pinnen)\b/i.test(tekst)) return null;
  if (typeof k.t !== "number" || !(k.t > 0) || !Number.isFinite(new Date(k.t).getTime())) return false;
  const dag = ams(k.t).iso, voorop = `${k.kop} ${k.ai || ""}`;
  if (/uitkering|leefgeld/i.test(voorop)) {
    // Een opsomming van meerdere gemeenten is landelijk nieuws; één plaats is plaatselijk.
    const lokaal = /\b[Gg]emeente [A-Z]/.test(voorop) || uniek(voorop.match(STEDEN) || []).length === 1;
    const vertraagd = /later|vertra|niet|geen/i.test(voorop) && !/\bweer\b|hersteld|opgelost|daklozen/i.test(voorop.replace(ANDERE_BANK_HERSTELD, ""));
    return !lokaal && vertraagd && /BNG|Bank Nederlandse Gemeenten|\bbanken\b/.test(voorop) ? { dag, soort: "uitkering", banken: ["bng"], drie: false, dims: [] } : false;
  }
  const kopBank = banken([k.kop]);
  if (!UITVAL.test(k.kop) || !TOEGANG.test(tekst) || KOP_ANDERS.test(k.kop) || /daklozen|leefgeld/i.test(voorop) || anderDag(k.kop, dag) || uitleg.some((u) => TEKST_ANDERS.test(u))) return false;
  const alle = namen.length ? namen : kopBank;
  const zuiver = delen.flatMap(zinnen);
  const oorzaken = uniek(zuiver.filter((z) => !/uitgesloten|niet door/i.test(z)).flatMap((z) => z.match(OORZAAK) || []).map((s) => s.toLowerCase()));
  const oorzaak = oorzaken.join("+") + (oorzaken.length && /mogelijk|vermoed|waarschijnlijk/i.test(tekst) ? "?" : "");
  const dienst = DIENSTEN.filter(([, re]) => re.test(tekst)).map(([n]) => n).join("+");
  const plaats = uniek([...(k.feitContext || []).filter((c) => c.startsWith("straat:")), ...zuiver.filter((z) => !/gevestigd|[Gg]emeente/.test(z))
    .flatMap((z) => [...(z.match(STEDEN) || []), ...(z === k.kop || /\bniet\b/.test(z) ? [...z.matchAll(LAND)].map((m) => m[1]) : [])])]).join("+");
  const tijd = uniek([...tekst.matchAll(/\bsinds (\d{1,2})[:.](\d{2})/g)].map((m) => `${+m[1]}:${m[2]}`)).join("+");
  return { dag, soort: "bankuitval", banken: alle, drie: drie || alle.length >= 3, dims: [oorzaak, dienst, plaats, tijd] };
}

function groepeerBank(kaarten: { k: MeetKaart; f: Kenmerk }[]) {
  const overlapt = (a: Kenmerk, b: Kenmerk) => a.banken.some((x) => b.banken.includes(x));
  const past = (a: Kenmerk, b: Kenmerk) => {
    if (a.dag !== b.dag || a.soort !== b.soort) return false;
    if (a.soort === "uitkering") return true;
    // Verschillende banken horen alleen samen als een overzichtskaart (drie of meer banken) ze allebei noemt.
    const overzicht = (x: Kenmerk) => kaarten.some(({ f }) => f.dag === x.dag && f.banken.length >= 3 && [...a.banken, ...b.banken].every((n) => f.banken.includes(n)));
    // Een kaart zonder banknaam telt alleen mee als zij zelf van "drie banken" spreekt.
    const banken = overlapt(a, b) || (a.drie && b.drie && (!a.banken.length || !b.banken.length)) || overzicht(a);
    if (!banken) return false;
    return a.dims.every((va, d) => {
      const vb = b.dims[d];
      if (va && vb) return va === vb;
      const w = va || vb;
      // Een neutrale kaart is geen brug: bestaat er een tegenstrijdige waarde, dan blijft zij los.
      return !w || !kaarten.some(({ f }) => f.dag === a.dag && f.dims[d] && f.dims[d] !== w && (overlapt(f, a) || overlapt(f, b)));
    });
  };
  const groepen: { k: MeetKaart; f: Kenmerk }[][] = [];
  for (const x of kaarten) {
    const g = groepen.find((g) => g.every((y) => past(x.f, y.f)));
    if (g) g.push(x); else groepen.push([x]);
  }
  return groepen.filter((g) => g.length > 1).map((g) => ({ soort: g[0].f.soort, leden: g.map((x) => x.k) }));
}

/** Groepen kaarten met hetzelfde nieuwsfeit; de uitkomst hangt niet van de invoervolgorde af. Elke id telt eenmaal. */
export function feitGroepen(invoer: MeetKaart[]): FeitGroep[] {
  const kaarten = [...new Map(invoer.map((k) => [k.id, k])).values()].sort((a, b) => (a.t || 0) - (b.t || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const metKenmerk = kaarten.map((k) => ({ k, f: kenmerk(k) }));
  const bank = groepeerBank(metKenmerk.filter((x): x is { k: MeetKaart; f: Kenmerk } => !!x.f));
  // Een ontkenning in de ene kop en niet in de andere is nooit hetzelfde feit.
  const ontkent = (k: MeetKaart) => /\b(?:geen|niet|nooit)\b/i.test(k.kop);
  const titel = meetDubbelGroepen(metKenmerk.filter((x) => x.f === null).map((x) => x.k))
    .flatMap((g) => [g.filter(ontkent), g.filter((k) => !ontkent(k))]).filter((g) => g.length > 1).map((leden) => ({ soort: "titel" as const, leden }));
  return [...bank, ...titel].map(({ soort, leden }) => ({ soort, ids: leden.map((k) => k.id), koppen: leden.map((k) => k.kop) }))
    .sort((a, b) => b.ids.length - a.ids.length || (a.ids[0] < b.ids[0] ? -1 : 1));
}
