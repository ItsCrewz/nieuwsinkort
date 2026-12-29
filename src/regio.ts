// Nederland of Buitenland? Pure module (geen DOM), gedeeld door worker en frontend (net als bronlink.ts).
// De feedgroep "nl" bevat ook buitenlandfeeds (NOS/NU.nl Buitenland) en algemene feeds; de AI classificeert niet.
// Regels (volgorde telt):
// 1. Per bron een signaal: buitenlandfeed of heel padsegment buitenland/world/... = "buiten"; binnenland/regio/politiek = "binnen";
//    sport/entertainment/... = "neutraal" (zegt niets over land); verder geen signaal.
// 2. Een Nederlands anker in de kop houdt het bij Nederland. Bij een duidelijke buitenlandse plaats in de kop volstaat een los Nederlands anker in de context niet.
//    De feedomschrijving (#476) telt alleen mee als kop, ai én omschrijving zelf geen NL-anker hebben, en dan alleen via BUITEN_LOCATIE.
// 3. Nederlandse plaatsen in het onderwerp houden het bij Nederland, ook bij een buitenlandsectie. Anders: meer buiten- dan binnensignalen = Buitenland. Een duidelijk buitenlands onderwerp in de kop = Buitenland, ongeacht de bronsectie (behalve sport).
//    Zonder buiten/binnen en zonder neutraal signaal beslissen landnamen (BUITEN_WOORD).
// Alleen cat "nl" wordt ooit herindeeld; andere rubrieken blijven ongemoeid.
// Eindgrens via lookahead: \b ziet ë (België, Servië) niet als woordteken. Geen NAVO: dat kan ook Nederlands zijn.
// Hoofdletterongevoelig (#1156): "israël" telt als "Israël". Dubbelzinnige woorden blijven hoofdlettergevoelig; voor polen telt de context mee.
import { NL_PLAATSEN, NL_NAAMGENOTEN } from "./nl-plaatsen";

import { BUITEN_WOORD, BUITEN_LOCATIE, nlAnker } from "./regio-woorden";
export { BUITEN_WOORD, BUITEN_LOCATIE, heeftNlAnker } from "./regio-woorden";

// Buitenlandse bedrijven en markten zijn alleen bij economisch nieuws een regio-aanwijzing.
const BUITEN_ECONOMIE = /\b(Binance|Wall Street|Nasdaq|Dow Jones|S&P 500)\b/;
const ECONOMIE = /\b(beurs\w*|aandelen\w*|koers\w*|markt\w*|crypto\w*|bitcoin\w*|handelsplatform\w*|winst\w*|verlies\w*|boete\w*|failliet\w*|handel\w*|investeer\w*|belegger\w*)\b/i;

type BronIn = { href: string; buitenFeed?: boolean };
type Signaal = "buiten" | "binnen" | "neutraal" | null;

const BUITEN_SECTIE = new Set(["buitenland", "world", "wereld", "internationaal", "international", "verkiezingen-vs", "spanningen-oekraine", "oorlog-in-oekraine", "midden-oosten"]);
const BINNEN_SECTIE = new Set(["binnenland", "regio", "politiek"]);
const NEUTRAAL_SECTIE = new Set(["sport", "voetbal", "formule-1", "autosport", "schaatsen", "tennis", "wielrennen", "boulevard", "entertainment", "sterren", "lifestyle", "vrouw", "puzzels", "het-woord"]);

export function bronSignaal(b: BronIn): Signaal {
  if (b.buitenFeed) return "buiten";
  let pad: string[];
  try { pad = new URL(b.href).pathname.toLowerCase().split("/").filter(Boolean); } catch { return null; }
  // Hele padsegmenten, geen substring: "/nederland-groeit-door-buitenlandse-migratie" zegt niets.
  const heeft = (lijst: Set<string>) => pad.some((s) => lijst.has(s));
  if (heeft(BUITEN_SECTIE)) return "buiten";
  if (heeft(BINNEN_SECTIE)) return "binnen";
  if (heeft(NEUTRAAL_SECTIE)) return "neutraal";
  return null;
}

// Extra landen en steden. Dubbelzinnige stadsnamen (Café Berlijn, musical Chicago) tellen alleen als locatie of bijvoeglijk naamwoord.
const BUITEN_PLAATS = /(?<![\p{L}\d])(?:(?:in|bij|rond|nabij|vanuit|buiten|te)\s+(?:Parijs|Berlijn|Rome|Madrid|Barcelona|Brussel|Antwerpen)|Parijs(?:e|enaar|enaren)|Berlijnse?(?! Muur)|Antwerpse?n?|Brusselse?|Charleroi|(?:Zuid-Afrika|Taiwan|Noorwegen|Noorse|Zwitser|Oostenrijk|Hongarije|Marokko|Macron|Witte Huis|Pentagon|Dubai|Hongkong)\p{L}*)(?![\p{L}\d])/iu;
// Nederlandse plaatsen, partijen en instellingen beschermen binnenlands nieuws wanneer de bronsectie niet beslist.
const NL_CONTEXT = /(?<![\p{L}\d])(?<!Nieuw-)(?:(?:Tilburg|Leiden|Leidse|Zwolle|Nijmegen|Nijmeegs|Maastricht|Breda|Arnhem|Enschede|Almere|Delft|Dordrecht|Amersfoort|Den Bosch|'s-Hertogenbosch|Leeuwarden|Apeldoorn|Alkmaar|Hilversum|Deventer|Efteling|Limburg|Brabant|Friesland|Friese|Zeeland|Gelderland|Overijssel|Drenthe|Flevoland|Holland|Assen|Emmen|Hengelo|Helmond|Venlo|Venray|Roermond|Heerlen|Sittard|Oss|Uden|Gouda|Zoetermeer|Leidschendam|Rijswijk|Vlaardingen|Schiedam|Spijkenisse|Capelle|Zaanstad|Zaandam|Purmerend|Hoorn|Heerhugowaard|Den Helder|Lelystad|Alphen|Katwijk|Noordwijk|Woerden|Nieuwegein|Houten|Zeist|Veenendaal|Ede|Wageningen|Harderwijk|Kampen|Meppel|Hoogeveen|Drachten|Sneek|Heerenveen|Middelburg|Vlissingen|Terneuzen|Goes|Bergen op Zoom|Roosendaal|Oosterhout|Waalwijk|Weert|Kerkrade|Landgraaf|Texel|Terschelling|Ameland|Urk|Zeewolde|Dronten|Winschoten|Veendam|Delfzijl|Hoek van Holland|Scheveningen|IJmuiden|Zandvoort|Beverwijk|Heemskerk|Hoofddorp|Amstelveen|Diemen|Zwijndrecht|Gorinchem|Barendrecht|Ridderkerk|Poortugaal|Hoogvliet|Twente|Achterhoek|Betuwe|Veluwe|Westland|Zaanstreek|VVD|CDA|PVV|D66|GroenLinks|PvdA|BBB|JA21|Kamerlid|Kamerleden|Oranje)(?:s|se|sche|er|ers|enaar|enaren|aar|aren|e|en|erlands|erlandse|isch|ische|ies|ese)?(?![\p{L}\d]))(?![\p{L}\d])/u;
const SPORT_SECTIE = /\/(?:sport|voetbal|formule-1|autosport|schaatsen|tennis|wielrennen)(?:\/|$)/i;
const sportBron = (b: BronIn) => { try { return SPORT_SECTIE.test(new URL(b.href).pathname); } catch { return false; } };

// Buitenlandse context per land, om gelijknamige plaatsen te onderscheiden.
const LAND_CONTEXT: Record<string, RegExp> = {
  BE: /Belg|Vlaams|Vlaanderen/iu,
  DE: /Duits/iu,
  NO: /(?<![\p{L}])Noor(?:s\p{L}*|wegen|wegers?)?(?![\p{L}])/iu,
  IT: /Itali/iu,
  CH: /Zwitser/iu,
  FR: /Frankrijk|Frans/iu,
  ZA: /Zuid-Afri/iu,
  NG: /Nigeria/iu,
  GB: /Brit|Engeland|Engels/iu,
  US: /Amerika|(?<![\p{L}])VS(?![\p{L}])|Verenigde Staten/u,
  GY: /Guyana/iu,
  ET: /Ethiopi/iu,
  CW: /Cura[cç]ao/iu,
};
// Een eenduidige Nederlandse provincie of regio bepaalt de ligging, ook bij een dubbelzinnige plaatsnaam.
const NL_PROVINCIE = /(?<![\p{L}])(?:Noord-Brabant\p{L}*|Noord-Holland\p{L}*|Zuid-Holland\p{L}*|Gelderland\p{L}*|Overijssel\p{L}*|Drenthe|Drentse|Friesland|Friese|Flevoland\p{L}*|Twente|Achterhoek|Betuwe|Veluwe)(?![\p{L}])/u;
function zonderBuitenlandseNaamgenoten(t: string, geheel: string): string {
  if (NL_PROVINCIE.test(geheel)) return t;
  return t.replace(/(?<![\p{L}-])\p{Lu}[\p{L}]*(?![\p{L}-])/gu, (w: string, offset: number) => {
    if (w === "Bergen" && t.slice(offset).startsWith("Bergen op Zoom")) return w;
    let landen = Object.prototype.hasOwnProperty.call(NL_NAAMGENOTEN, w) ? NL_NAAMGENOTEN[w] : undefined;
    if (!landen && /^(?:Limburg|Brabant)(?:s|se|er|ers)$/u.test(w)) landen = ["BE"];
    return landen && landen.some((c) => LAND_CONTEXT[c]?.test(geheel)) ? " " : w;
  });
}

// Herken Nederlandse plaatsen wanneer ze als locatie worden gebruikt, niet elk willekeurig woord ("Brand", "Een").
const NL_LOCATIE = /(?<![\p{L}\d])(?:(?:in|bij|nabij|rond|rondom|vanuit|uit|te|naar|richting)|(?:gemeente|gemeenteraad|provincie|burgemeester|wethouder|station|centrum)(?:\s+van)?)\s+((?:(?:de|het|'t|den|der)\s+)?[\p{Lu}'][\p{L}'’-]*)/giu;
function nederlandsePlaats(t: string): boolean {
  for (const m of t.matchAll(NL_LOCATIE)) {
    const start = (m.index || 0) + m[0].length - m[1].length;
    const rest = t.slice(start);
    const woorden = rest.match(/^[\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,3}/u)?.[0].split(/\s+/) || [];
    for (let k = Math.min(4, woorden.length); k >= 1; k--) {
      const kandidaat = woorden.slice(0, k).join(" ");
      if (NL_PLAATSEN.has(kandidaat)) return true;
      const zonder = kandidaat.replace(/^(?:de|het|'t|den|der)\s+/i, "");
      if (zonder !== kandidaat && NL_PLAATSEN.has(zonder)) return true;
    }
  }
  // Plaats als aanhef van een kop of zin: "Doetinchem: Duitse automobilist aangehouden".
  for (const m of t.matchAll(/(?:^|[.!?]\s+)([\p{Lu}'][\p{L}'’-]*(?:\s+[\p{Lu}][\p{L}'’-]*){0,2})\s*[:|–—]\s*/gu)) {
    if (NL_PLAATSEN.has(m[1])) return true;
  }
  return false;
}

// Bijvoeglijke naamwoorden en inwonersnamen afgeleid van Nederlandse plaatsen: Groningse, Haarlemse, Zutphense.
let nlAfleidingen: Set<string> | undefined;
function afleidingen(): Set<string> {
  if (nlAfleidingen) return nlAfleidingen;
  const set = new Set<string>();
  const voeg = (stam: string) => {
    // Alleen bijvoeglijke naamwoorden; inwonersnamen op -er lijken te vaak op gewone namen (Miller).
    for (const uitgang of ["s", "se"]) {
      const w = stam + uitgang;
      if (w.length >= 6) set.add(w);
    }
  };
  for (const plaats of NL_PLAATSEN) {
    if (plaats.length < 5 || plaats.includes(" ")) continue;
    voeg(plaats);
    if (plaats.endsWith("en")) voeg(plaats.slice(0, -2));
    if (plaats.endsWith("e")) voeg(plaats.slice(0, -1));
  }
  for (const w of "Haags Haagse Hagenaar Hagenaren Bossche Bossche Bossenaar Leidse Leids Leidenaar Goudse Gouds Bredase Bredaas Zwolse Zwols Drentse Drents Zeeuwse Zeeuws Gelderse Gelderlandse Friese Fries Twentse Twents Almeerse Almeers Nijmeegse Nijmeegs Dordtse Dordts Groninger Groningers Groningse Gronings".split(" ")) set.add(w);
  nlAfleidingen = set;
  return set;
}
function nederlandseAfleiding(t: string): boolean {
  const set = afleidingen();
  for (const m of t.matchAll(/(?<![\p{L}\d-])\p{Lu}\p{L}+(?![\p{L}\d])/gu)) {
    if (set.has(m[0])) return true;
  }
  return false;
}

// Herkomst ("uit Amsterdam") is niet de plaats van de gebeurtenis.
function zonderHerkomst(t: string): string {
  return t.replace(/(?<![\p{L}])uit\s+(?:(?:de|het|'t)\s+)?[\p{L}'’-]+(?:\s+op\s+Zoom)?/giu, " ");
}

// Een reactie op de gebeurtenis is geen aanwijzing voor de plaats ervan.
const VOLGT_GEBEURTENIS = /\b(?:volgt|volgen|volgde|volgden|gevolgd|houdt|houden|hield|hielden)\b[^.!?]{0,40}\b(?:de (?:gesprekken|ontwikkelingen|situatie|zaak|gebeurtenissen)|het overleg)\b|\b(?:kennis\s*genomen|kennisgenomen|neemt kennis|nam kennis)\b|\b(?:reageert|reageerde|reageren|veroordeelt|veroordeelde|betreurt|betreurde)\b/iu;

// Bij een buitenlands onderwerp is een latere zin achtergrond ("In Nederland gebeurde eerder ...", "het AEX-bedrijf Prosus"):
// die telt alleen mee als zij een Nederlandse plaats als locatie noemt. De eerste zin telt altijd.
function zonderAchtergrond(t: string): string {
  return t.split(/(?<=[.!?])\s+/u).filter((zin, n) => n === 0 || nederlandsePlaats(zin.replace(/\bNederland\b/giu, " "))).join(" ");
}

export function isBuitenland(it: { kop?: string; ai?: string; omschrijving?: string; samenvatting?: string; bronnen?: BronIn[] }): boolean {
  const kop = it.kop || "";
  const tekst = [kop, it.ai || ""].join(" ");
  const buitenGebeurtenis = BUITEN_PLAATS.test(kop) || BUITEN_WOORD.test(kop);
  // Pas dezelfde normalisatie toe op kop, AI-tekst, omschrijving en samenvatting.
  const plaatsTekst = (t: string) => buitenGebeurtenis ? zonderHerkomst(t) : t;
  const kopPlaats = plaatsTekst(kop);
  const aiPlaats = plaatsTekst(it.ai || "");
  if (nlAnker(kopPlaats)) return false;
  // In "moeder van in Oekraïne vermiste man doet oproep" hoort de plaats bij de vermissing.
  const buitenPlaatsKop = buitenGebeurtenis && buitenlandseGebeurtenisplaats(kopPlaats.replace(/\bvan\s+(?:de\s+)?in\s+/giu, "van "));
  if (!buitenPlaatsKop && nlAnker(aiPlaats)) return false;
  const oms = plaatsTekst(it.omschrijving || ""), sam = plaatsTekst(it.samenvatting || "");
  const omsBuiten = !!oms && !nlAnker(oms) && BUITEN_LOCATIE.test(oms);
  const bronnen = it.bronnen || [];
  const s = bronnen.map(bronSignaal);
  const b = s.filter((x) => x === "buiten").length, n = s.filter((x) => x === "binnen").length;
  const buitenOnderwerp = buitenGebeurtenis || BUITEN_WOORD.test(it.ai || "");
  const context = (buitenOnderwerp ? [oms, sam].map(zonderAchtergrond) : [oms, sam]).join(" ");
  // Algemene bestuurswoorden (gemeente, burgemeester, provincie) zeggen op zichzelf niets over het land.
  const geheel = [kop, it.ai || "", it.omschrijving || "", it.samenvatting || ""].join(" ");
  const nlKopTekst = zonderBuitenlandseNaamgenoten(kopPlaats, geheel);
  const rest = [aiPlaats, context].join(" ");
  const plaatsContext = buitenPlaatsKop
    ? rest.split(/(?<=[.!?])\s+/u).filter((zin) => !VOLGT_GEBEURTENIS.test(zin)).join(" ").replace(/\bNederland\b/giu, " ")
    : rest;
  const nlRestTekst = zonderBuitenlandseNaamgenoten(plaatsContext, geheel);
  const nlKop = NL_CONTEXT.test(nlKopTekst) || nederlandsePlaats(nlKopTekst) || nederlandseAfleiding(nlKopTekst);
  const nlContext = nlKop || (!buitenPlaatsKop && nlAnker(context)) || NL_CONTEXT.test(nlRestTekst) || nederlandsePlaats(nlRestTekst) || nederlandseAfleiding(nlRestTekst);
  const plaats = !nlContext && BUITEN_PLAATS.test(kop);
  // Ook een buitenlandsectie of buitenlandfeed is alleen een terugval: Nederlands onderwerp blijft Nederland.
  if (b > n) return !nlContext;
  // Het onderwerp bepaalt de rubriek; de sectie van de uitgever (/politiek/, /binnenland/, /boulevard/) is alleen een terugval.
  if (b + n === 0 && !s.includes("neutraal")) {
    if (nlContext) return false;
    return BUITEN_WOORD.test(tekst) || plaats || omsBuiten || (BUITEN_ECONOMIE.test(tekst) && ECONOMIE.test(tekst));
  }
  if (!nlContext && (plaats || BUITEN_WOORD.test(kop)) && !bronnen.some(sportBron)) return true;
  return false;
}

// Een incident uit Auto wordt ook op basis van de omschrijving naar Nederland of Buitenland gezet.
export function incidentBuitenland(it: Parameters<typeof isBuitenland>[0]): boolean {
  if (isBuitenland(it)) return true;
  const kop = it.kop || "";
  const context = [it.ai || "", it.omschrijving || "", it.samenvatting || ""].join(" ");
  const buitenContext = [...context.matchAll(/(?<![\p{L}])(?:in|bij|nabij|vanuit)\s+([\p{L}-]+)/giu)]
    .some((m) => BUITEN_WOORD.test(m[1]) || /^(?:Parijs|Berlijn|Rome|Madrid|Barcelona|Brussel|Antwerpen|Charleroi)$/u.test(m[1]))
    || /(?<![\p{L}])Charleroi(?![\p{L}])/u.test(context);
  const oorspronkelijk = [kop, context].join(" ");
  const geheel = buitenContext || BUITEN_WOORD.test(kop) || BUITEN_PLAATS.test(kop) ? zonderHerkomst(oorspronkelijk) : oorspronkelijk;
  const schoon = zonderBuitenlandseNaamgenoten(geheel, oorspronkelijk);
  if (nlAnker(geheel) || NL_CONTEXT.test(schoon) || nederlandsePlaats(schoon) || nederlandseAfleiding(schoon)) return false;
  if (BUITEN_WOORD.test(kop) || BUITEN_PLAATS.test(kop)) return false;
  return buitenContext;
}

function buitenlandseGebeurtenisplaats(t: string): boolean {
  const schoon = zonderHerkomst(t);
  if (BUITEN_PLAATS.test(schoon) || BUITEN_LOCATIE.test(schoon)) return true;
  for (const m of schoon.matchAll(/(?<![\p{L}])(?:in|bij|nabij|rond|rondom|te|op)\s+(?:(?:de|het)\s+)?([\p{L}-]+)/giu)) {
    if (BUITEN_WOORD.test(m[1])) return true;
  }
  return false;
}

// Herkomst, bestemming en nationaliteit van betrokkenen zeggen niet waar de gebeurtenis plaatsvond.
function nederlandseGebeurteniscontext(t: string): string {
  return t
    .replace(/(?<![\p{L}])(?:uit|vanuit|naar|richting)\s+(?:(?:de|het|'t|den|der)\s+)?[\p{L}'’-]+(?:\s+op\s+Zoom)?/giu, " ")
    .replace(/(?<![\p{L}])(?:woonachtig|woont|wonen|woonde|woonden)\s+in\s+(?:(?:de|het|den|der)\s+)?[\p{L}'’-]+(?:\s+op\s+Zoom)?/giu, " ")
    .replace(/(?<![\p{L}])(\p{Lu}\p{L}*)\s+(?:(?:\d+|twee|drie|jonge|oudere)\s+)?(?:toerist\p{L}*|man|mannen|vrouw\p{L}*|jongen\p{L}*|meisje\p{L}*|kind\p{L}*|gezin\p{L}*|familie\p{L}*|echtpaar|reiziger\p{L}*|vakantieganger\p{L}*|slachtoffer\p{L}*|burger\p{L}*|inwoner\p{L}*|automobilist\p{L}*|bestuurder\p{L}*|fietser\p{L}*|voetganger\p{L}*|student\p{L}*|journalist\p{L}*|werknemer\p{L}*|verdachte\p{L}*|onderdaan|onderdanen|militair\p{L}*|soldaat|soldaten|supporter\p{L}*|bezoeker\p{L}*|passagier\p{L}*)(?![\p{L}])/gu,
      (m, woord: string) => /(?:s|se|er|ers|isch|ische)$/u.test(woord) ? " " : m)
    .replace(/(?<![\p{L}])Nederland(?:er|ers)(?![\p{L}])/giu, " ");
}

// Opgeslagen Buitenland-kaarten terugzetten als de kop of de context een duidelijk Nederlands onderwerp noemt.
export function opgeslagenNederlandsOnderwerp(it: { kop?: unknown; ai?: unknown; samenvatting?: unknown; omschrijving?: unknown; bronnen?: unknown }): boolean {
  if (typeof it.kop !== "string" || !it.kop) return false;
  const kop = it.kop;
  const ai = typeof it.ai === "string" ? it.ai : "";
  const sam = typeof it.samenvatting === "string" ? it.samenvatting : "";
  const oms = typeof it.omschrijving === "string" ? it.omschrijving : "";
  const bronnen = Array.isArray(it.bronnen) ? it.bronnen.filter((b): b is { href?: unknown; fd?: unknown; buitenFeed?: unknown } => !!b && typeof b === "object") : [];
  const beschrijvingen = [oms, ...bronnen.map((b) => typeof b.fd === "string" ? b.fd : "")].filter(Boolean).join(" ");
  const buitenOnderwerp = BUITEN_WOORD.test(kop) || BUITEN_WOORD.test(ai);
  const context = [ai, ...(buitenOnderwerp ? [sam, beschrijvingen].map(zonderAchtergrond) : [sam, beschrijvingen])].filter(Boolean).join(" ");

  // Bestaande correctie op basis van de kop behouden.
  const kopGeheel = [kop, ai, sam].join(" ");
  const schoon = zonderBuitenlandseNaamgenoten(kop, kopGeheel);
  if (NL_CONTEXT.test(schoon) || nederlandsePlaats(schoon) || nederlandseAfleiding(schoon)) {
    let buitenKop = BUITEN_PLAATS.test(kop) || BUITEN_LOCATIE.test(kop);
    for (const m of kop.matchAll(/(?<![\p{L}])(?:in|bij|nabij|rond|te)\s+([\p{L}-]+)/giu)) {
      if (BUITEN_WOORD.test(m[1])) buitenKop = true;
    }
    const kopZonderHerkomst = zonderHerkomst(schoon);
    if (!buitenKop && (NL_CONTEXT.test(kopZonderHerkomst) || nederlandsePlaats(kopZonderHerkomst) || nederlandseAfleiding(kopZonderHerkomst))) return true;
  }

  if (!context) return false;
  // Een expliciet genoemde buitenlandse gebeurtenisplaats houdt de opgeslagen kaart bij Buitenland.
  if (buitenlandseGebeurtenisplaats(kop) || buitenlandseGebeurtenisplaats(context)) return false;
  const nlContext = zonderBuitenlandseNaamgenoten(nederlandseGebeurteniscontext(context), [kop, context].join(" "));
  if (!(nlAnker(nlContext) || NL_CONTEXT.test(nlContext) || nederlandsePlaats(nlContext) || nederlandseAfleiding(nlContext))) return false;
  // Alleen terugzetten als de gedeelde indeling het bericht ook als Nederland ziet; zo blijft opnieuw uitgeven stabiel.
  return !isBuitenland({
    kop, ai, samenvatting: sam, omschrijving: beschrijvingen,
    bronnen: bronnen.filter((b) => typeof b.href === "string").map((b) => ({ href: b.href as string, buitenFeed: b.buitenFeed === true })),
  });
}

export function herindeel<T extends { cat: string; kop?: string; ai?: string; omschrijving?: string; samenvatting?: string; bronnen?: BronIn[] }>(it: T): T {
  if (it.cat === "buitenland" && /\b(?:AEX|(?:in|te) Amsterdam)\b/i.test(it.kop || "")) return { ...it, cat: "nl" };
  return it.cat === "nl" && isBuitenland(it) ? { ...it, cat: "buitenland" } : it;
}
