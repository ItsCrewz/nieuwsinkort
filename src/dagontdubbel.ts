import { openKaart } from "./open-kaart";
import { aparteKaart } from "./aparte-kaart";
import { ams } from "./tijd";
import { normLink } from "./linknorm";
import { goedBeeld } from "./beeld";
import { BUITEN_WOORD, heeftNlAnker } from "./regio";

export type DagKaart = {
  kop?: string; ai?: string; samenvatting?: string; cat?: string; t?: number; tijd?: string;
  bronnen?: { site: string; href: string; ft?: string; fd?: string }[];
  beeld?: string; beelden?: string[]; punten?: string[]; meer?: string; ruw?: boolean;
  /** Alleen veto's, ook na JSON/opslag; nooit extra matchbewijs. */
  feitContext?: string[];
  /** Oorspronkelijke tekstleden: uitsluitend om bruggen na opslag te blijven blokkeren. */
  dagDelen?: DagKaart[];
  /** Vastgestelde rubriek voor een gebundelde Nederlandse bankstoring. */
  dagLand?: "nl";
};
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const uniek = (s: string[]) => [...new Set(s)].sort();
const WOORDGETAL: Record<string, number> = { een: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12 };
/** Haal kosteenbedragen op in euro's uit volledige tekst; puntdecimaal ton is dubbelzinnig en levert niets. */
function bedragEuroUitTekst(t: string): number[] {
  const tLow = t.toLowerCase(), tNorm = norm(t), vals = new Set<number>();
  for (const m of tLow.matchAll(/\b(\d+),(\d+)\s+ton\b/g)) vals.add(Math.round(parseFloat(`${m[1]}.${m[2]}`) * 100000));
  for (const m of tLow.matchAll(/(?<![,.])\b(\d+)\s+ton\b/g)) vals.add(parseInt(m[1], 10) * 100000);
  for (const [w, n] of Object.entries(WOORDGETAL)) if (new RegExp(`\\b${w}\\s+ton\\b`).test(tLow)) vals.add(n * 100000);
  for (const m of tNorm.matchAll(/\b(\d+(?:\s+\d{3})+)\s+euro\b/g)) vals.add(parseInt(m[1].replace(/\s/g, ""), 10));
  for (const m of tNorm.matchAll(/\b(\d{5,})\s+euro\b/g)) vals.add(parseInt(m[1], 10));
  for (const m of tNorm.matchAll(/\b(een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf)\s+miljoen\b/g)) { const n = WOORDGETAL[m[1]] || 0; if (n) vals.add(n * 1000000); }
  vals.delete(0);
  return [...vals];
}
const STOP = new Set("de het een en van voor op in te aan bij met door om uit na over als is zijn was wordt worden heeft hebben er dit dat die deze hun ook nog meer veel tot tijdens niet geen maar wel nu gaat wil moet kan kunnen nieuwe nieuw grote groot volgens meldt zegt zorgt eerste jaar kerst kerstdag kerstdagen nederland nederlandse politie kabinet trump mensen roept spreekt sprak houdt hield vindt begint start werkt nederlanders goed model modellen taak taken test tests terug haalt beste opnieuw overleden verschijnt hij zij haar hem wij we je jou jullie hen ons onze u zichzelf zichzelf jouw mijn uw deze dit dat iets niets iedereen iemand alles andere alle deze daar hier waar wie wat waarom wanneer hoe welke elk ieder weer vrouw man enige steeds dan normaal weer zorgt krijgt krijgen geeft geven brengt brengen doet doen zet zetten komt komen staan staat laat laten maken maakt weten mogelijk miljoen aantal vooral hierdoor daarom daarbij tot tegen toch inmiddels zoals waarin hebben hadden zal zullen zitten gaan liep lopen ruim alle per sinds bijna vertelt vertellen tips advies expert experts artikel bekeken kijken bekend bekendgemaakt bekendmaking genoemd noemt heeft kunnen onze onze dit moeten heel erg belangrijkste dezelfde om gaan kop tekst uitleg bron bericht vandaag gebeurde bevestigd".split(" "));
// Taalvarianten, geen gebeurtenis- of dagsleutels. Samenstellingen leveren ook hun kernwoord.
const STAM: Record<string, string> = {
  huizen: "woning", huis: "woning", woningen: "woning", woningbrand: "brand", bovenwoning: "woning", woningblok: "woning",
  verwoest: "verwoest", onbewoonbaar: "verwoest", ontruimd: "verwoest", daken: "dak",
  canadese: "canada", canadezen: "canada", amerikaanse: "amerika", amerikaans: "amerika", vs: "amerika",
  russische: "rusland", russisch: "rusland", syrische: "syrie", syrisch: "syrie", finse: "finland", fins: "finland",
  europese: "europa", europeseproducenten: "producent", kazen: "kaas", kaasnamen: "kaas", parmezaan: "kaas", parmesan: "kaas", feta: "kaas",
  winterstorm: "storm", stormen: "storm", stormachtig: "storm", winterweer: "storm", vliegtuigen: "vlucht", vluchten: "vlucht",
  geschrapt: "annulering", geannuleerd: "annulering", geannuleerde: "annulering", annuleringen: "annulering", vertragingen: "vertraging",
  herstellen: "reparatie", repareren: "reparatie", reparatie: "reparatie", hersteld: "reparatie",
  vernielen: "beschadig", vernield: "beschadig", beschadigd: "beschadig", onherstelbaar: "beschadig",
  kruisraket: "raket", kruisvluchtwapen: "raket", onderstation: "station", treinstoring: "trein", treinstoringen: "trein", treinverkeer: "trein", treinen: "trein", stroomstoring: "stroomuitval",
  eieren: "ei", papegaaieneieren: "papegaai", papegaaien: "papegaai", rundercarpaccio: "carpaccio",
  hackers: "hack", hacken: "hack", datalek: "hack", lekt: "lek", gelekt: "lek", gestolen: "stelen",
  verzekerden: "verzeker", verzekeraars: "verzeker", verzekeraar: "verzeker", verzekeringen: "verzeker",
  kersttoespraak: "toespraak", kerstboodschap: "toespraak", boodschap: "toespraak", hoofdtrainer: "trainer", vijftigste: "50", verjaardag: "verjaardag",
  tegenreactie: "verzet", vuurwerkverbod: "vuurwerk", pollenseizoen: "pollen", elzenpollen: "pollen", recordvroege: "vroeg", vroege: "vroeg", eerder: "vroeg",
};
export const dagWoorden = (s: string) => norm(s.replace(/\bVerenigde Staten\b/gi, "Amerika")).split(" ").filter((w) => (w.length > 2 || w in STAM || /^(?:ai|eu|vn|fd|fc)$/.test(w)) && !STOP.has(w)).map((w) => STAM[w] || (w.length > 5 ? w.replace(/(?:eren|en|s)$/, "") : w));
const tekst = (i: DagKaart) => `${i.kop || ""} ${i.ai || ""} ${i.samenvatting || ""}`;
const dag = (i: DagKaart) => typeof i.t === "number" && Number.isFinite(i.t) && i.t > 0 && !isNaN(new Date(i.t).getTime()) ? ams(i.t).iso : "";
const doorsnee = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x));
const overlapt = <T>(a: Set<T>, b: Set<T>) => [...a].some((x) => b.has(x));
const bots = (a: string[], b: string[]) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));
const INCIDENT = /brand|ongeval|aanval|steek|schiet|reanimatie|explosie|overstrom|aardverschuiv/i;

function context(i: DagKaart): string[] {
  const t = tekst(i), k = norm(i.kop || ""), out = [...(i.feitContext || [])];
  const voeg = (type: string, xs: string[]) => out.push(...xs.map((x) => `${type}:${x}`));
  voeg("straat", norm(t).match(/\b[a-z]+(?:straat|laan|weg|plein)\b/g) || []);
  if (INCIDENT.test(k)) {
    voeg("plaats", [...(i.kop || "").matchAll(/\b(?:in|te|op)\s+((?:Den |De |Nieuw-)?\p{Lu}[\p{L}-]+(?:\s+\p{Lu}[\p{L}-]+)?)/gu)].map((m) => norm(m[1])).filter((p) => !STOP.has(p.split(" ")[0])));
    if (/\b(?:meerdere|vier|drie|twee) (?:huizen|woningen)\b/.test(k)) voeg("omvang", ["meerdere"]);
    else if (/\bwoning\b/.test(k)) voeg("omvang", ["een"]);
  }
  // Landen zijn geografische taalcontext, geen nieuwsprofielen.
  const landen: Record<string, string> = { "verenigde staten": "amerika", "amerikaanse": "amerika", "vs": "amerika", "canadese": "canada", "canadezen": "canada", "russische": "rusland", "syrische": "syrie", "finse": "finland" };
  const l = norm(t).replace(/verenigde staten|amerikaanse|\bvs\b|canadese|canadezen|russische|syrische|finse/g, (s) => landen[s]);
  // In de kop is een land het onderwerp, in de uitleg vaak slechts achtergrond.
  const lk = norm(i.kop || "").replace(/verenigde staten|amerikaanse|\bvs\b|canadese|canadezen|russische|syrische|finse/g, (s) => landen[s]);
  voeg("land", lk.match(/\b(?:amerika|canada|rusland|finland|syrie|china|duitsland|frankrijk|belgie|peru|nigeria)\b/g) || []);
  if (/storm|vlucht/.test(k)) voeg("kust", l.match(/\b(?:oostkust|westkust)\b/g) || []);
  if (/\b(?:gelukt|succes|geslaagd)\b/.test(k)) voeg("resultaat", ["goed"]);
  if (/\bmislukt\b|\bniet\b.*(?:reparatie|herst|gelukt)|(?:herst|repar).*\bniet\b/.test(k)) voeg("resultaat", ["mislukt"]);
  // "Geen geld overmaken" of "geen toegang" is een gevolg, geen ontkenning van het nieuws.
  if (/\b(?:geen|nooit)\b/.test(k.replace(/\bgeen (?:geld (?:meer )?(?:overmaken|opnemen|pinnen)|toegang)\b/g, ""))) voeg("ontkenning", ["ja"]);
  if (/\b(?:andere|aparte|tweede|nieuwe) (?:rechtszaak|zaak|procedure|brand|reparatie)\b/.test(k)) voeg("ander", [k]);
  if (/\b(?:serie|seizoen)\b/.test(k)) {
    const m = k.match(/\b(?:tweede|derde|vierde) seizoen\b|\bseizoen [2-9]\b/);
    voeg("vervolg", [m ? m[0] : "basis"]);
    if (/\b(?:acteur|actrice|cast|uitgesteld|geannuleerd|verlaat|stopt)\b/.test(k)) voeg("deelnieuws", [k]);
  }
  if (/\b(?:wedstrijd|verslaat|verliest|verloor|slaat|knock|wint|meter)\b/.test(k)) {
    voeg("afstand", k.match(/\b\d+ meter\b/g) || []);
    const m = k.match(/^(.*?)\s+(verslaat|slaat|verliest|verloor)\s+(?:(?:ruim|thuis|uit|opnieuw|nipt)\s+)*(?:met\s+(\d+)\s+(\d+)\s+)?(?:(?:van|tegen)\s+)?(.*?)(?:\s+(?:in|op|knock|met|na)\b|$)/);
    if (m) {
      const a = dagWoorden(m[1]).join(" "), b = dagWoorden(m[5]).join(" ");
      voeg("deelnemers", [[a, b].sort().join("|")]);
      const score = m[3] ? [m[3], m[4]] : k.match(/\bmet (\d+) (\d+)\b/)?.slice(1);
      // Vergelijk punten per team: omgekeerde kopvolgorde is dezelfde uitslag.
      if (score) voeg("score", [[`${a}=${score[0]}`, `${b}=${score[1]}`].sort().join("|")]);
      const winnaar = score ? Number(score[0]) === Number(score[1]) ? "" : Number(score[0]) > Number(score[1]) ? a : b : /verliest|verloor/.test(m[2]) ? b : a;
      if (winnaar) voeg("winnaar", [winnaar]);
    }
  }
  if (/kosten|rechtszaak|claim/.test(k)) {
    // Gebruik de originele kop (niet genormaliseerd): "1,5 ton" ≠ "5 ton" na norm wordt "1 5 ton" vs "5 ton".
    const kopLower = (i.kop || "").toLowerCase();
    voeg("ton", kopLower.match(/\b(?:\d[\d.,]*|een|twee|drie|vier|vijf|zes|zeven|acht|negen)\s+ton\b/g) || []);
    // Puntdecimaal in de kop is dubbelzinnig.
    if (/\b\d+\.\d+\s+ton\b/.test(kopLower)) voeg("ton_ambigu", ["ja"]);
    // Normaliseer naar euro uit volledige tekst voor kruiseenheidsvergelijking (fuzzy, 10%).
    voeg("bedrag_euro", bedragEuroUitTekst(tekst(i)).map(String));
    voeg("bedrag", k.match(/\b\d+(?: \d{3})+ euro\b/g) || []);
    const p = k.match(/\bzaak tegen (?:de |zijn |haar )?(\w+)/);
    if (p) voeg("partij", [p[1]]);
  }
  // Hetzelfde verlieswerkwoord beschrijft ook transfers en procedures.
  const gebeurtenis = k.match(/\b(?:transfer|ontslag|verkiezing|rechtszaak)\b/g);
  if (gebeurtenis) voeg("gebeurtenis", gebeurtenis);
  const spreker = (i.kop || "").match(/^(.*?)\s+(?:denkt|gelooft)\b/i);
  if (spreker) voeg("spreker", [norm(spreker[1])]);
  if (/\b\w*(?:nachtmis|nacht)\b/i.test(t)) voeg("moment", ["nacht"]);
  else if (/\b\w*(?:zegen|zegening|toespraak|boodschap)\b/i.test(t)) voeg("moment", ["dag"]);
  if (/\bhoe\b.{0,70}\bwerkt\b/i.test(t)) voeg("uitleg", ["ja"]);
  return uniek(out);
}

/** Veto's gelden vóór scoring én voor door AI goedgekeurde paren. */
export function dagFeitenBotsen(a: DagKaart, b: DagKaart): boolean {
  return contextBotst(context(a), context(b));
}
/** Voor een synchrone pass: bereken de onveranderde veto-context één keer. */
export function dagFeitenVergelijker(items: DagKaart[]) {
  const ctx = new Map(items.map((i) => [i, context(i)]));
  return (a: DagKaart, b: DagKaart) => contextBotst(ctx.get(a)!, ctx.get(b)!);
}
function bedragEuroBotst(ca: string[], cb: string[]): boolean {
  const vals = (xs: string[]) => xs.filter((s) => s.startsWith("bedrag_euro:")).map((s) => parseInt(s.split(":")[1], 10)).filter(Number.isFinite);
  const va = vals(ca), vb = vals(cb);
  if (!va.length || !vb.length) return false;
  return !va.some((a) => vb.some((b) => Math.abs(a - b) <= Math.max(a, b) * 0.1));
}
function contextBotst(ca: string[], cb: string[]): boolean {
  for (const type of ["straat", "plaats", "land", "kust", "omvang", "resultaat", "vervolg", "afstand", "score", "deelnemers", "winnaar", "bedrag", "ton", "partij", "moment"]) {
    const waarden = (xs: string[]) => xs.filter((s) => s.startsWith(`${type}:`));
    const va = waarden(ca), vb = waarden(cb);
    if (bots(va, vb) || ["land", "plaats", "straat"].includes(type) && va.some((v) => !vb.includes(v)) && vb.some((v) => !va.includes(v))) return true;
  }
  for (const type of ["ontkenning", "ander", "deelnieuws", "spreker", "uitleg", "gebeurtenis"]) {
    const waarden = (xs: string[]) => xs.filter((s) => s.startsWith(`${type}:`)).join("|");
    if (waarden(ca) !== waarden(cb)) return true;
  }
  // Puntdecimaal ton (dubbelzinnig in NL) vs gekend euro-bedrag: niet samenvoegen.
  if ((ca.includes("ton_ambigu:ja") && cb.some((s) => s.startsWith("bedrag_euro:"))) ||
      (cb.includes("ton_ambigu:ja") && ca.some((s) => s.startsWith("bedrag_euro:")))) return true;
  return bedragEuroBotst(ca, cb);
}

const BANKINCIDENT = /\b(?:cyber[ -]?\w+|beveiligings(?:incident|problem)\w*|veiligheidsincident\w*|security[ -]?incident\w*)\b/i;
const BANKTOEGANG = /\b(?:inlog\w*|spaarplatform|spaartegoed\w*|spaargeld|spaarrekening\w*)\b/i;
const SPAARGELD_GEBLOKKEERD = /\b(?:niet|geen)\b[^.!?;]{0,40}\b(?:bij|toegang (?:meer )?tot)\b[^.!?;]{0,35}\b(?:spaargeld|spaartegoed\w*)\b/i;
const BANKUITVAL = /\b(?:storing\w*|offline(?! (?:betalen|bankieren|betaal\w*)))\b/i;
const TOEGANG_GEBLOKKEERD = /\b(?:niet|onmogelijk|mislukt|uitgeschakeld|uitgezet|geblokkeerd|blokkeer\w*|onbereikbaar|offline)\b/i;
// Vervolgverhalen: eigen kaart, ook als ze de storing en de banken noemen.
const VERVOLGONDERWERP = /\b(?:gedupeerden|oproep|gezocht|jaarcijfers|uitkeringen?|uitbetal\w*|leefgeld\w*)\b/i;
// Een gevolg is pas een eigen verhaal als de kop niet zelf de storing (bij een bank) meldt.
const PINNEN = /\bpinnen\b/i, GEMEENTE = /(?<!Nederlandse )\bgemeenten?\b/i;
const MELDT_STORING = /\b(?:storing\w*|cyber\w*|\w*aanval\w*|\w*incident\w*|hack\w*|uitval\w*|uitgevallen|offline|plat|klanten)\b/i;
// Geld van een gemeente dat blijft liggen is wel een eigen verhaal.
const GEMEENTEGELD = /^(?=.*(?<!Nederlandse )\bgemeenten?\b)(?=.*\b(?:betalen|betaling\w*)\b)/i;
function isVervolg(invoer: string) {
  // "Gemeente X: Bank-storing, ..." noemt alleen de afzender.
  const kop = invoer.replace(/^gemeente [^:]{1,30}:\s*(?=(?:[\w ]+-)?storing\b)(?!.*\bbetaling)/i, "");
  const meldt = MELDT_STORING.test(kop), bank = bankNamen(kop).size;
  return VERVOLGONDERWERP.test(kop) || GEMEENTEGELD.test(kop) ||
    PINNEN.test(kop) && !meldt && !bank || GEMEENTE.test(kop) && !(meldt && bank);
}
const SYMPTOOM = /\b(?:niet|geen|nergens) (?:[\w-]+ ){0,2}(?:inloggen|betalen|pinnen|overmaken)\b|\b(?:inloggen|betalen|pinnen|overmaken)\b[^.!?;:,]{0,40}\b(?:niet|onmogelijk|mislukt)\b/i;
// Een andere oorzaak of toekomstig beleid is geen storing.
const ANDERE_OORZAAK = /\b(?:vanaf|straks|binnenkort|voortaan)\b|\b(?:door|na|wegens|vanwege) (?![^.!?;]{0,30}(?:storing|problemen|cyber|aanval|incident|uitval|hack))/i;
const symptoom = (kop: string) => SYMPTOOM.test(kop) && !ANDERE_OORZAAK.test(kop);
// Een kop die zelf de actuele uitval meldt; nodig om twee berichten over één bank te koppelen.
const MELDKOP = /^(?:(?:opnieuw|weer|grote|landelijke|zware) )*(?:storing|uitval)\b|-storing\b|\b(?:storing|uitval) (?:bij|treft|legt)\b|\b(?:treft|kampt met|heeft|last van|door)\b[^.!?;]{0,25}\bstoring\b|\b(?:offline|plat|uitgevallen)\b/i;
// Nasleep van een storing, tenzij de kop of de uitleg meldt dat iets nu niet werkt.
const NASLEEP = /\bwaarschuw|\b(?:na|over|om|voor|vanwege|wegens) (?:(?:de|een|die|grote|landelijke) )?(?:\w+-)?storing\b/i;
const NOG_UIT = /\b(?:offline|plat|uitgevallen|onbereikbaar|inlogproblemen)\b/i;
const NU_UIT = /\b(?:is|zijn|liggen|ligt)\b[^.!?;]{0,20}\b(?:offline|plat|onbereikbaar)\b|\bkrijgen\b[^.!?;]{0,30}\bgeen toegang\b/i;
// Zo'n oproep binnen een al gebundelde storingskaart telt niet mee en blokkeert die kaart niet.
const OPROEP = /\b(?:oproep|gedupeerden)\b/i;
// "Weer" of "opnieuw storing" kan dezelfde melding zijn; "opnieuw offline" en "na herstel" melden een terugval.
const ANDER_INCIDENT = /\b(?:apart\w*|ander\w*|tweede|volgend\w*) (?:\w+[ -])?(?:(?:cyber|beveiligings|veiligheids|security[ -]?)?incident|storing|cyberaanval)\w*\b|\bopnieuw (?:offline|onbereikbaar)\b|\bna (?:het )?herstel\b[^.!?;]{0,40}\b(?:niet inlog\w*|uitval\w*|uitgevall\w*|storing\w*|offline|(?:cyber|beveiligings|veiligheids)?incident)\b|\b(?:gepland onderhoud|stroomstoring)\b/i;
const TERUGBLIK = /\b(?:terugblik|reconstructie)\b|\b(?:vorige?|afgelopen) (?:week|maand|jaar)\b|\b\d+ (?:dagen|weken|maanden|jaar) geleden\b/i;
// Zijpaden (rechtszaak, geld, test, politiek) zijn geen storing; alleen een actueel signaal verbindt op banknamen.
const ZIJPAD = /\b(?:rechter|rechtbank|rechtszaak|celstraf|verdachten?|invest\w+|test(?:s|en|t)?|kamervra\w+|kamerle\w+|kost(?:en|te|ten)?|jaarcijfers|compens\w+|\w*vergoed\w*|nepmail\w*|oplicht\w+|excuses|klachten|versterk\w*|eis(?:t|en)|minder storingen|schadeclaim\w*|(?:be)?boet(?:e|es|t)|consumentenbond|aande(?:el|len)|beurs\w*|koers\w*|belegger\w*|plofkra\w+|overval\w*|inbraak|introduc\w+|lanceer\w*|lanceren)\b|\b(?:na|om|over|vanwege|wegens)\b[^.!?;]{0,20}\bstoringen\b/i;
// Zelf iets uit de lucht halen zonder incident is een besluit, geen storing.
const BEWUST_OFFLINE = /\b(?:haalt|halen|zet|zetten)\b[^.!?;]{0,40}\boffline\b/i;
const ACTUEEL = /\b(?:inlogproblemen|onbereikbaar|plat|stil|getroffen|treft|kampen|hinder)\b|\b(?:hebben|heeft|is er|zijn er|door)\b[^.!?;]{0,30}(?:(?:cyber|beveiligings|veiligheids|security)[ -]?incident|cyberaanval)/i;
const AANVALSTYPE = /\b(ransomware|phishing|ddos|datalek)\w*\b/gi;
const GELEKT = /\b(?:klant)?gegevens\b[^.!?;]{0,35}\b(?:gelekt|uitgelekt|op straat)\b/i;
const INCIDENTDATUM = /\b(?:(?:op|van|in) (\d{1,2}) |(?:in|van) )(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)(?: (\d{4}))?\b/i;
const MAANDEN = "januari februari maart april mei juni juli augustus september oktober november december".split(" ");
const ACHTERGROND = /^(?:ook|eerder\w*)\b|\bna (?:eerdere )?incidenten\b|\bheeft .* klanten in\b/i;
const OVERZICHT = /\blive(?:blog)?\b|;|\boverzicht\b/i;
const ONTKEND = /\bgeen\b[^.!?;]{0,40}\b(?:ransomware|phishing|ddos|datalek)\w*/gi;
// Waar een bank gevestigd is, zegt niet waar de storing speelt.
const ZETEL = /\b(?:gevestigd|hoofdkantoor)\b[^,.!?;]*/gi;

// Wie de eigenaar is, zegt niet waar het incident speelt.
const EIGENDOM = /\b(?:(?:onderdeel|dochter\w*|eigendom) van|overgenomen door|behoort tot|valt onder|in \p{L}+ handen)\b[^,.!?;]*|[^,.!?;]*\b(?:moeder(?:bedrijf|concern|bank|maatschappij)?|eigenaar)\b[^,.!?;]*/giu;
// Banken die volgens het bericht juist niets merken, zijn niet getroffen.
const BANK = "\\b(?:(?:ayvens|leaseplan|rabobank|triodos|asn|abn amro|bng|nibc|bunq|ing|sns)(?: bank)?)\\b";
const BANKLIJST = `${BANK}(?:(?:\\s*,\\s*|\\s+(?:en|of|noch|als)\\s+)(?:(?:ook|bij)\\s+)?${BANK})*`;
const ONGEMOEID = "\\b(?:geen(?: last van)?(?: (?:de|een|enkele|soortgelijke|vergelijkbare|technische))? (?:problemen|hinder|last|storing\\w*|gevolgen)|niet (?:getroffen|geraakt)|(?:werk\\w*|functione\\w*) (?:gewoon|normaal))\\b";
const TUSSEN = `(?:(?!\\b(?:maar|terwijl|want|en|door)\\b|${BANK})[^,.!?;]){0,40}?`;
const NIET_GETROFFEN = new RegExp(`${BANKLIJST}${TUSSEN}${ONGEMOEID}|${ONGEMOEID}${TUSSEN}${BANKLIJST}`, "giu");

function bankNamen(invoer: string): Set<string> {
  // Toezichthouders en centrale banken zijn geen getroffen bank; "De Bank Nederlandse Gemeenten" is BNG.
  const t = invoer.replace(/\b(?:de )?bank nederlandse gemeenten\b/gi, "BNG").replace(/\b(?:Nederlandsche|Centrale|Nationale) Bank\b/gi, "")
    .replace(NIET_GETROFFEN, "");
  const namen = [
    ...(t.match(/\b(?:ayvens|leaseplan bank|rabobank|triodos|asn bank|abn amro|bng|nibc|bunq)\b/gi) || []),
    ...(t.match(/\b(?:ING|SNS|(?!(?:De|Een|Die|Deze|Bij|Ook) )\p{Lu}[\p{L}-]+ Bank)\b/gu) || []),
  ];
  const aliassen: Record<string, string> = { leaseplan: "ayvens", amro: "abn amro" };
  return new Set(namen.map((n) => norm(n).replace(/ bank$/, "")).map((n) => aliassen[n] || n));
}

type Profiel = { titelInhoud: boolean; dag: string; context: string[]; steun: Set<string>; kop: Set<string>; vol: Set<string>; namen: Set<string>; bigram: Set<string>; };
const delen = (i: DagKaart): DagKaart[] => i.dagDelen?.length ? i.dagDelen : [i];

// Een genoemde incidentdatum van ruim een week eerder is geen storing van nu.
function oudIncident(zin: string, i: DagKaart) {
  const m = zin.match(INCIDENTDATUM), nu = dag(i);
  if (!m || !nu) return false;
  const maand = MAANDEN.indexOf(m[2].toLowerCase()), jaar = m[3] ? +m[3] : +nu.slice(0, 4) - (maand + 1 > +nu.slice(5, 7) ? 1 : 0);
  // Zonder dag telt de laatste dag van die maand.
  return Date.parse(nu) - Date.UTC(jaar, maand + (m[1] ? 0 : 1), m[1] ? +m[1] : 0) > 7 * 86400_000;
}

function bankDeel(i: DagKaart) {
  const kop = i.kop || "";
  const t = [kop, i.ai, i.samenvatting].filter(Boolean).join(". ");
  if (OVERZICHT.test(kop) || isVervolg(kop)) return;
  const types = [...t.replace(ONTKEND, "").matchAll(AANVALSTYPE)].map((m) => m[1].toLowerCase());
  if (GELEKT.test(t)) types.push("datalek");
  const cyber = !!types.length || BANKINCIDENT.test(t);
  const zinnen = t.split(/[.!?;]+/);
  const isUitval = (zin: string) => BANKUITVAL.test(zin) || SPAARGELD_GEBLOKKEERD.test(zin) || BANKTOEGANG.test(zin) &&
    (TOEGANG_GEBLOKKEERD.test(zin) || /\b(?:zet|zetten)\b[^.!?;]{0,40}\buit\b/i.test(zin));
  const uitval = zinnen.some(isUitval) || symptoom(kop);
  const ander = ANDER_INCIDENT.test(t);
  if (!cyber && !uitval && !ander) return;
  const namen = bankNamen(t);
  const buitenland = (zin: string) => BUITEN_WOORD.test(zin.replace(EIGENDOM, "")) && !heeftNlAnker(zin);
  const buiten = buitenland(kop) || zinnen.some((zin) => buitenland(zin) && !ACHTERGROND.test(zin.trim()));
  const plaatsen = [...t.replace(ZETEL, "").matchAll(/\b(?:in|te) ((?:Den )?\p{Lu}[\p{L}-]+)/gu)].map((m) => m[1])
    .filter((p) => BUITEN_WOORD.test(p) || heeftNlAnker(p) && !/^Nederland/i.test(p)).map(norm);
  const aantal = /\b(\d+|twee|drie|vier|vijf) (?:nederlandse banken|banken in nederland)\b/i.exec(t)?.[1];
  const incidentDag = t.match(/\b(?:incident|storing|aanval) van ((?:maan|dins|woens|donder|vrij|zater|zon)dag)\b/i)?.[1].toLowerCase();
  const naamloos = !namen.size && cyber && uitval && aantal ? WOORDGETAL[aantal.toLowerCase()] || Number(aantal) : 0;
  if (!namen.size && naamloos < 2) return;
  const datum = t.match(INCIDENTDATUM);
  const relatief = kop.match(/\b(vandaag|gisteren)\b/i)?.[1] || t.match(/\b(?:incident|storing|aanval) van (vandaag|gisteren)\b/i)?.[1];
  const publicatiedag = relatief && dag(i);
  const gedateerd = datum ? [datum[1] ? +datum[1] : undefined, MAANDEN.indexOf(datum[2].toLowerCase()) + 1, ...(datum[3] ? [+datum[3]] : [])]
    : publicatiedag ? new Date(Date.parse(publicatiedag) - (relatief?.toLowerCase() === "gisteren" ? 86400_000 : 0))
      .toISOString().slice(0, 10).split("-").map(Number).reverse() : [];
  const zijpad = ZIJPAD.test(kop) || /\bOM\b/.test(kop) || BEWUST_OFFLINE.test(kop) && !cyber && !BANKUITVAL.test(t.replace(/\boffline\b/gi, "")) ||
    NASLEEP.test(kop) && !SYMPTOOM.test(kop) && !NOG_UIT.test(kop) && !NU_UIT.test(t);
  // Alleen kop en eerste zin zeggen waar het bericht over gaat; later is "vorige maand" achtergrond.
  const terugblik = [kop, i.ai, i.samenvatting].map((s) => s?.split(/[.!?;]/)[0] || "").some((zin) => TERUGBLIK.test(zin) || oudIncident(zin, i));
  // "Klanten konden gisteren niet pinnen" beschrijft de storing zelf.
  const gisteren = /\b(?:eer)?gisteren\b/i.test(kop) && !symptoom(kop);
  return { namen, cyber, uitval, uitvalkop: MELDKOP.test(kop) || symptoom(kop), gisteren, actueel: uitval || ACTUEEL.test(t), zijpad, naamloos, buiten, types, plaatsen, incidentDag, gedateerd, ander, terugblik };
}

function bankProfiel(i: DagKaart, profielen: Map<DagKaart, ReturnType<typeof bankDeel>>) {
  if (openKaart(i) || aparteKaart(i)) return;
  const datum = dag(i);
  if (!datum) return;
  const inhoud = OPROEP.test(i.kop || "") ? delen(i) : delen(i).filter((deel) => !OPROEP.test(deel.kop || ""));
  const onderdelen = inhoud.map((deel) => dag(deel) === datum ? profielen.get(deel) : undefined);
  if (!onderdelen.every((p) => p !== undefined)) return;
  if (onderdelen.some((p) => p.buiten || p.terugblik || p.ander || p.zijpad)) return;
  if (!onderdelen.some((p) => p.actueel)) return;
  const geldig = onderdelen;
  const namen = new Set(geldig.flatMap((p) => [...p.namen]));
  // Een opgeslagen bundel mag geen los bankincident meenemen: alle delen hangen via banknamen samen.
  const bereikt = new Set(geldig.find((p) => p.namen.size)?.namen);
  for (const _ of geldig) for (const p of geldig) if (overlapt(p.namen, bereikt)) for (const n of p.namen) bereikt.add(n);
  if (bereikt.size !== namen.size) return;
  if (geldig.some((p) => p.naamloos && p.naamloos < namen.size)) return;
  return { datum, namen, cyber: geldig.some((p) => p.cyber), uitval: geldig.some((p) => p.uitval),
    naamloos: geldig.find((p) => p.naamloos)?.naamloos || 0 };
}

type BankProfiel = NonNullable<ReturnType<typeof bankProfiel>>;
function bankKernPast(a: BankProfiel, b: BankProfiel): boolean {
  const gedeeld = doorsnee(a.namen, b.namen).length;
  return a.datum === b.datum && gedeeld >= 2 && gedeeld === Math.min(a.namen.size, b.namen.size)
    && (a.cyber && b.cyber || a.uitval && b.uitval);
}

export function dagVergelijker(items: DagKaart[]) {
  const oorspronkelijkeDelen = new Map(items.map((i) => [i, delen(i)]));
  const alleDelen = [...oorspronkelijkeDelen.values()].flat();
  const veto = new Map([...new Set([...items, ...alleDelen])].map((i) => [i, context(i)]));
  const vergelijk = vergelijkEnkel(alleDelen, veto);
  const bankDelen = new Map([...new Set(alleDelen)].map((i) => [i, bankDeel(i)]));
  const banken = new Map(items.map((i) => [i, bankProfiel(i, bankDelen)]));
  const bankBotst = (a: DagKaart, b: DagKaart) => {
    const x = bankDelen.get(a), y = bankDelen.get(b);
    // Ook zonder eigen storingswoorden blijft een zijpad over dezelfde bank buiten de storingskaart.
    const zijpadNaast = (p: typeof x, q: DagKaart) => !!p && !p.zijpad && ZIJPAD.test(q.kop || "") && overlapt(p.namen, bankNamen(q.kop || ""));
    if (!x || !y) return zijpadNaast(x, b) || zijpadNaast(y, a);
    return (x.ander !== y.ander || x.buiten !== y.buiten || x.terugblik !== y.terugblik || x.zijpad !== y.zijpad || x.gisteren !== y.gisteren ||
      bots(x.types, y.types) || bots(x.plaatsen, y.plaatsen) ||
      !!x.incidentDag && !!y.incidentDag && x.incidentDag !== y.incidentDag ||
      x.gedateerd.some((waarde, n) => waarde !== undefined && y.gedateerd[n] !== undefined && waarde !== y.gedateerd[n]));
  };
  const perDeelpaar = (a: DagKaart, b: DagKaart, toets: (x: DagKaart, y: DagKaart) => boolean) =>
    oorspronkelijkeDelen.get(a)!.some((x) => oorspronkelijkeDelen.get(b)!.some((y) => toets(x, y)));
  // Een vervolgverhaal (kop) over een getroffen bank gaat nooit op in de storingskaart, ook niet na AI.
  const vervolgNaast = (a: DagKaart, b: DagKaart) => {
    if (!isVervolg(b.kop || "") || isVervolg(a.kop || "")) return false;
    const genoemd = bankNamen(tekst(b)), naamloos = !genoemd.size && /\bbank(?:en)?\b/i.test(tekst(b));
    return oorspronkelijkeDelen.get(a)!.some((d) => { const p = bankDelen.get(d); return !!p && !p.zijpad && (naamloos || overlapt(p.namen, genoemd)); });
  };
  const vervolgVeto = (a: DagKaart, b: DagKaart) => vervolgNaast(a, b) || vervolgNaast(b, a);
  const bankVeto = (a: DagKaart, b: DagKaart) => vervolgVeto(a, b) || perDeelpaar(a, b, bankBotst);
  const feitenPassen = (a: DagKaart, b: DagKaart) => !perDeelpaar(a, b, (x, y) => {
    const dx = bankDelen.get(x), dy = bankDelen.get(y);
    return contextBotst(veto.get(x)!, veto.get(y)!) || bankBotst(x, y) ||
      !!(dx?.naamloos && !dy && !OPROEP.test(y.kop || "") || dy?.naamloos && !dx && !OPROEP.test(x.kop || ""));
  });
  const kernen = [...banken].filter((paar): paar is [DagKaart, BankProfiel] => !!paar[1] && paar[1].namen.size >= 2);
  const bankAnkers = new Map<DagKaart, Set<DagKaart>>();
  // Bereken per kernpaar één keer of een deelbericht ze uit elkaar moet houden.
  const strijdig = new Map(kernen.map(([i]) => [i, new Set<DagKaart>()]));
  for (const [n, [a, x]] of kernen.entries()) for (const [b, y] of kernen.slice(n + 1)) {
    if (!bankKernPast(x, y) || !feitenPassen(a, b)) {
      strijdig.get(a)!.add(b);
      strijdig.get(b)!.add(a);
    }
  }
  for (const [i, p] of banken) {
    if (!p) continue;
    const passend = new Set<DagKaart>();
    for (const [anker, kern] of kernen) {
      if (p.datum !== kern.datum) continue;
      const match = p.namen.size >= 2 ? bankKernPast(p, kern)
        : p.namen.size ? p.uitval && kern.uitval && overlapt(p.namen, kern.namen)
        : kern.cyber && p.naamloos === kern.namen.size;
      if (i === anker || match && feitenPassen(i, anker)) passend.add(anker);
    }
    if ([...passend].every((anker) => !overlapt(strijdig.get(anker)!, passend))) bankAnkers.set(i, passend);
  }
  const scorePaar = (a: DagKaart, b: DagKaart) => {
    if (openKaart(a) || openKaart(b) || aparteKaart(a) || aparteKaart(b) || vervolgVeto(a, b)) return 0;
    if (contextBotst(veto.get(a)!, veto.get(b)!) || !feitenPassen(a, b)) return 0;
    const delenA = oorspronkelijkeDelen.get(a)!, delenB = oorspronkelijkeDelen.get(b)!;
    const bankA = bankAnkers.get(a), bankB = bankAnkers.get(b);
    if (bankA && bankB && overlapt(bankA, bankB) &&
        (!strijdig.has(a) || !strijdig.get(a)!.has(b))) return 0.9;
    // Dezelfde ene bank, en beide koppen melden de uitval: dat is dezelfde storing.
    const eenBank = [...delenA, ...delenB].map((d) => bankDelen.get(d));
    if (eenBank.every((p) => p && p.uitvalkop && p.uitval && !p.zijpad && p.namen.size === 1) &&
        new Set(eenBank.flatMap((p) => [...p!.namen])).size === 1 && dag(a) && dag(a) === dag(b)) return 0.9;
    let score = 1;
    for (const x of delenA) for (const y of delenB) {
      const px = bankDelen.get(x), py = bankDelen.get(y);
      if (px && py) {
        const kleiner = Math.min(px.namen.size, py.namen.size);
        const gedeeld = doorsnee(px.namen, py.namen).length;
        if (gedeeld !== kleiner || px.naamloos && py.namen.size || py.naamloos && px.namen.size) return 0;
      }
      score = Math.min(score, vergelijk(x, y));
    }
    return score;
  };
  // Een neutrale kaart hoort niet willekeurig bij een van twee strijdige incidenten.
  const bankKaarten = [...oorspronkelijkeDelen].filter(([, ds]) => ds.some((d) => bankDelen.get(d))).map(([i]) => i);
  const bankConflicten: [DagKaart, DagKaart][] = [];
  for (const [n, a] of bankKaarten.entries()) for (const b of bankKaarten.slice(n + 1)) {
    if (bankVeto(a, b)) bankConflicten.push([a, b]);
  }
  const bankTwijfel = (score: typeof scorePaar) => {
    const dubbelzinnig = new Map(bankKaarten.map((i) => [i, new Set<DagKaart>()]));
    for (const [a, b] of bankConflicten) for (const i of bankKaarten) {
      if (i === a || i === b || score(i, a) < 0.9 || score(i, b) < 0.9) continue;
      dubbelzinnig.get(i)!.add(a);
      dubbelzinnig.get(i)!.add(b);
    }
    return (a: DagKaart, b: DagKaart) => dubbelzinnig.get(a)?.has(b) || dubbelzinnig.get(b)?.has(a);
  };
  const botst = bankTwijfel(scorePaar);
  return Object.assign(
    (a: DagKaart, b: DagKaart) => botst(a, b) ? 0 : scorePaar(a, b),
    { bankVeto: (a: DagKaart, b: DagKaart) => botst(a, b) || bankVeto(a, b), bankTwijfel },
  );
}

function vergelijkEnkel(items: DagKaart[], veto: Map<DagKaart, string[]>) {
  const profielen = new Map<DagKaart, Profiel>();
  const df = new Map<string, number>(), titels = new Set<string>();
  for (const i of new Set(items)) {
    const ks = dagWoorden(i.kop || ""), kop = new Set(ks);
    const namen = new Set(dagWoorden([...(i.kop || "").matchAll(/\b(?:\p{Lu}[\p{L}]+|[a-z]\p{Lu}[\p{L}]+)/gu)]
      .filter((m) => m.index !== 0 || /^\s+(?:(?:de|van|ten|der)\s+)?\p{Lu}/u.test((i.kop || "").slice(m[0].length)))
      .map((m) => m[0]).join(" ")));
    const t = tekst(i), vol = new Set(dagWoorden(t));
    const bigram = new Set(ks.slice(1).map((w, n) => `${ks[n]} ${w}`));
    const steun = new Set(dagWoorden(`${t} ${(i.bronnen || []).map((b) => `${b.ft || ""} ${b.fd || ""} ${b.href.split("/").slice(3).join(" ")}`).join(" ")}`));
    profielen.set(i, { titelInhoud: ks.some((w) => !/^\d+$/.test(w)), steun, dag: dag(i), context: veto.get(i)!, kop, vol, namen, bigram });
    if (!titels.has(norm(i.kop || ""))) for (const w of kop) df.set(w, (df.get(w) || 0) + 1);
    titels.add(norm(i.kop || ""));
  }
  // Begrens IDF: dezelfde kandidaten blijven ook in een kleine uitsnede herkenbaar.
  const gewicht = (w: string) => 1 + Math.min(0.5, Math.log(1 + titels.size / (df.get(w) || 1)) / 10);
  const gewichten = new Map<string, number>(), totalen = new WeakMap<Set<string>, number>();
  const weeg = (w: string) => { if (!gewichten.has(w)) gewichten.set(w, gewicht(w)); return gewichten.get(w)!; };
  const totaal = (xs: Set<string>) => { if (!totalen.has(xs)) totalen.set(xs, [...xs].reduce((s, w) => s + weeg(w), 0)); return totalen.get(xs)!; };
  const overlap = (a: Set<string>, b: Set<string>) => {
    let n = 0, som = 0;
    for (const w of a) if (b.has(w)) { n++; som += weeg(w); }
    const sa = totaal(a), sb = totaal(b);
    return { n, j: som / Math.max(1, sa + sb - som), o: som / Math.max(1, Math.min(sa, sb)) };
  };
  return (a: DagKaart, b: DagKaart): number => {
    const pa = profielen.get(a)!, pb = profielen.get(b)!;
    if (!pa.titelInhoud || !pb.titelInhoud) return 0;
    if (INCIDENT.test(a.kop || "") && INCIDENT.test(b.kop || "")) {
      const waar = (p: Profiel) => p.context.filter((s) => s.startsWith("plaats:"));
      if (bots(waar(pa), waar(pb))) return 0;
    }
    if (!pa.dag || pa.dag !== pb.dag || !a.kop || !b.kop || contextBotst(pa.context, pb.context)) return 0;
    if (OVERZICHT.test(a.kop + " " + b.kop)) return 0;
    const h = overlap(pa.kop, pb.kop), v = overlap(pa.vol, pb.vol);
    const cross = Math.max(overlap(pa.kop, pb.vol).o, overlap(pb.kop, pa.vol).o);
    const names = doorsnee(pa.namen, pb.namen).length, big = doorsnee(pa.bigram, pb.bigram).length;
    // Een extra persoon/organisatie in de kop kan een nieuw deelverhaal zijn.
    // Alleen semantische verificatie mag zo'n onvolledig gedekte kop bundelen.
    const gedeeld = doorsnee(pa.vol, pb.vol);
    const kopInhoud = doorsnee(pa.kop, pb.kop).filter((w) => !pa.namen.has(w) && !pb.namen.has(w) && !/^(?:amerika|canada|rusland|finland|syrie|china|europa)$/.test(w)).length;
    const inhoud = gedeeld.filter((w) => !pa.namen.has(w) && !pb.namen.has(w) && !/^\d+$/.test(w) && !/^(?:amerika|canada|rusland|finland|syrie|china|europa)$/.test(w)).length;
    const werk = /\b(?:serie|film|boek|album)\b/i;
    if (names >= 2 && h.n >= 3 && werk.test(a.kop) && werk.test(b.kop) && big >= 1) return 0.93;
    if (pa.namen.size && pb.namen.size && names === 0) return h.n >= 1 && v.n >= 3 ? 0.4 : 0;
    const extraNaam = (p: Profiel, q: Profiel) => [...p.namen].filter((w) => !q.vol.has(w)).length >= 2;
    if (names >= 2 && (extraNaam(pa, pb) || extraNaam(pb, pa))) return h.n >= 2 && v.n >= 4 ? 0.65 : 0;
    // Losse brede entiteiten en stopwoorden kunnen nooit een kandidaat afdwingen.
    if (h.n < 1 && v.n < 3) return 0;
    if (norm(a.kop) === norm(b.kop) && pa.kop.size >= 3) return 1;
    // Een benoemd werk met dezelfde vorm/aflevering: recensies en première
    // beschrijven hetzelfde werk; castwissels en vervolgen hebben hierboven een veto.

    if (inhoud >= 2 && h.n >= 3 && h.o >= 0.55 && (v.o >= 0.4 || h.j >= 0.4)) return 0.92;

    if (kopInhoud >= 1 && inhoud >= 3 && Math.min(pa.vol.size, pb.vol.size) >= 7 && v.o >= 0.16 && Math.min(pa.kop.size, pb.kop.size) <= 6 && cross >= 0.45) return 0.9;
    if (h.n === 0 && norm(a.kop).split(" ")[0] === norm(b.kop).split(" ")[0] && inhoud >= 3 && v.o >= 0.2 && cross >= 0.45 && overlap(pa.kop, pb.vol).n >= 1 && overlap(pb.kop, pa.vol).n >= 1) return 0.9;
    if (kopInhoud >= 1 && h.n >= 2 && inhoud >= 2 && v.n >= 4 && v.o >= 0.15 && cross >= 0.45 && pa.context.some((x) => x.startsWith("land:") && pb.context.includes(x))) return 0.9;
    if (h.n >= 3 && h.j >= 0.72) return 0.96;
    if (h.n >= 3 && h.o >= 0.8 && v.n >= 5 && v.o >= 0.5) return 0.92;
    if (kopInhoud >= 2 && h.n >= 2 && v.n >= 7 && v.o >= 0.6 && (names >= 1 || big >= 1)) return 0.91;
    if (kopInhoud >= 1 && h.n >= 4 && names >= 2 && big >= 1 && h.o >= 0.45 && v.o >= 0.38) return 0.9;
    const steun = overlap(pa.steun, pb.steun);
    return (h.n >= 2 || h.n >= 1 && steun.n >= 2) ? Math.min(0.89, 0.3 + 0.3 * h.j + 0.3 * steun.o + Math.min(names, 2) * 0.05) : 0;
  };
}

/** Bundel links en foto's, vul ontbrekende kwaliteitsinhoud aan zonder de routine te verdringen. */
export function voegDagSamen<T extends DagKaart>(leden: T[], routineItems: ReadonlySet<T> = new Set()): T {
  if (leden.length === 1) return leden[0];
  const kwaliteit = (i: DagKaart) => (i.ruw ? 0 : 10000) + (i.samenvatting?.length || 0);
  const routine = leden.find((i) => routineItems.has(i));
  const hoofd = [...leden].sort((a, b) => (b.bronnen?.length || 0) - (a.bronnen?.length || 0) || kwaliteit(b) - kwaliteit(a))[0];
  const volgorde = [hoofd, ...leden.filter((i) => i !== hoofd)];
  const gezien = new Set<string>();
  const bronnen = volgorde.flatMap((i) => i.bronnen || []).filter((b) => {
    if (typeof b?.href !== "string" || typeof b.site !== "string") return false;
    const k = normLink(b.href);
    if (gezien.has(k)) return false;
    gezien.add(k); return true;
  });
  const beelden = [...new Set(volgorde.flatMap((i) => [...(i.beelden || []), ...(i.beeld ? [i.beeld] : [])]))];
  const beeld = volgorde.map((i) => i.beeld).find(goedBeeld) || beelden.find(goedBeeld) || hoofd.beeld;
  if (leden.some((i) => (i as any).alleenLink)) {
    // Terugval en samenvatting niet vermengen: één samenhangende kaart, bij voorkeur gecontroleerd.
    const kies = [...leden].sort((a, b) => Number(!!(a as any).alleenLink) - Number(!!(b as any).alleenLink)
      || (b.bronnen?.length || 0) - (a.bronnen?.length || 0))[0];
    const uit: any = { ...kies, bronnen: [...(kies.bronnen || []), ...bronnen.filter((b) => !(kies.bronnen || []).some((x) => normLink(x.href) === normLink(b.href)))],
      ...(beeld ? { beeld } : {}), ...(beelden.length ? { beelden } : {}) };
    return uit as T;
  }
  const beste = [...volgorde].sort((a, b) => Number(!!a.ruw) - Number(!!b.ruw) || (b.samenvatting?.length || 0) - (a.samenvatting?.length || 0))[0];
  const contexten = leden.map(context);
  const snijpunt = new Set(contexten.reduce((a: string[], b: string[]) => a.filter((v) => b.includes(v))));
  const feitContext = uniek([...leden.flatMap((l) => l.feitContext || []), ...contexten.flat().filter((v) => !snijpunt.has(v))]);
  const oorspronkelijkeDelen = leden.flatMap(delen);
  const dagDelen = [...new Map(oorspronkelijkeDelen.map(({ kop, ai, samenvatting, t }) => {
    const d: DagKaart = JSON.parse(JSON.stringify({ kop, ai, samenvatting, t })); return [JSON.stringify(d), d];
  })).values()];
  // Refs #1608: behoud de Nederlandse rubriek en de expliciete beperking voor spaarders.
  const incidentDelen = oorspronkelijkeDelen.filter((i) => !OPROEP.test(i.kop || ""));
  const bankincident = incidentDelen.length > 0 && incidentDelen.every((i) => {
    const p = bankDeel(i);
    return p && !p.buiten && !p.terugblik && !p.ander;
  });
  const cat = bankincident && ["buitenland", "tech"].includes(hoofd.cat || "") && leden.some((i) => i.cat === "nl")
    ? "nl" : hoofd.cat;
  // Buitenlandwoorden en -feeds zijn bij een binnenlands bankincident achtergrond; bij het laden niet verplaatsen.
  const dagLand = bankincident && cat === "nl" ? "nl" : undefined;
  const samenvatting = routine?.samenvatting || beste.samenvatting;
  const punten = routine?.punten?.length ? routine.punten : hoofd.punten?.length ? hoofd.punten : volgorde.find((i) => i.punten?.length)?.punten;
  const beperking = bankincident && ![samenvatting, ...(punten || []).slice(0, 3)].some((s) => SPAARGELD_GEBLOKKEERD.test(s || ""))
    ? [...volgorde, ...oorspronkelijkeDelen].flatMap((i) => [i.kop, i.samenvatting, i.ai, ...(i.punten || [])])
      .flatMap((t) => t?.match(/[^.!?;]+[.!?]?/g) || []).find((zin) => SPAARGELD_GEBLOKKEERD.test(zin))?.trim()
    : undefined;
  return { ...hoofd, ...(cat !== hoofd.cat ? { cat } : {}), ...(dagLand ? { dagLand } : {}), dagDelen, samenvatting, ai: routine?.ai || beste.ai,
    ...(beperking ? { punten: [beperking, ...(punten || [])] } : punten?.length ? { punten } : {}),
    ...(volgorde.some((i) => i.meer) ? { meer: routine?.meer || hoofd.meer || volgorde.find((i) => i.meer)!.meer } : {}),
    bronnen,
    ...(beeld ? { beeld } : {}), ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
}

/** Sterkste paren eerst; complete-link voorkomt bruggen in iedere volgorde (#1027). */
export function dagGroepen<T extends DagKaart>(items: T[], vergelijk: (a: T, b: T) => number): T[][] {
  const uniekItems = [...new Set(items)], groepen = uniekItems.map((i) => [i]);
  const eigenaar = new Map(uniekItems.map((i, n) => [i, n]));
  const paren: { a: T; b: T; score: number }[] = [];
  for (let a = 0; a < uniekItems.length; a++) for (let b = a + 1; b < uniekItems.length; b++) {
    const score = vergelijk(uniekItems[a], uniekItems[b]);
    if (score >= 0.9) paren.push({ a: uniekItems[a], b: uniekItems[b], score });
  }
  for (const { a, b } of paren.sort((a, b) => b.score - a.score)) {
    const ga = eigenaar.get(a)!, gb = eigenaar.get(b)!;
    if (ga === gb || !groepen[ga].every((x) => groepen[gb].every((y) => vergelijk(x, y) >= 0.9))) continue;
    const min = Math.min(ga, gb), max = Math.max(ga, gb);
    groepen[min].push(...groepen[max]);
    for (const i of groepen[max]) eigenaar.set(i, min);
    groepen[max] = [];
  }
  return groepen.filter((g) => g.length).map((g) => g.sort((a, b) => items.indexOf(a) - items.indexOf(b)));
}

export function ontdubbelDag<T extends DagKaart>(items: T[], routineItems: ReadonlySet<T> = new Set()): T[] {
  const geldig = items.filter((i): i is T => !!i && typeof i === "object");
  if (!geldig.length) return geldig;
  const groepen = dagGroepen(geldig, dagVergelijker(geldig));
  if (groepen.length === geldig.length) return geldig.length === items.length ? items : geldig;
  return groepen.map((leden) => voegDagSamen(leden, routineItems));
}
