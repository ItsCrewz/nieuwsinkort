import { eindigtNetjes, herstelTekst, puntKlaar } from "./afkap";
import { openKaart } from "./open-kaart";
import { aparteKaart } from "./aparte-kaart";
import { normLink } from "./linknorm";
import { goedBeeld } from "./beeld";
import { geldigeGebeurtenisTijd, gebeurtenisId, gebeurtenisKenmerken, gebeurtenisVeto, zelfdeGebeurtenis, type Gebeurtenis } from "./gebeurtenis";

export type DagKaart = {
  id?: string;
  kop?: string; ai?: string; samenvatting?: string; cat?: string; t?: number; tijd?: string;
  bronnen?: { site: string; href: string; ft?: string; fd?: string }[];
  beeld?: string; beelden?: string[]; punten?: string[]; meer?: string; ruw?: boolean;
  gebeurtenisId?: string;
  gebeurtenisLand?: "nederland";
  /** Alleen veto's, ook na JSON/opslag; nooit extra matchbewijs. */
  feitContext?: string[];
  /** Oorspronkelijke tekstleden: uitsluitend om bruggen na opslag te blijven blokkeren. */
  dagDelen?: DagKaart[];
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
const doorsnee = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x));
const bots = (a: string[], b: string[]) => a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x));
const INCIDENT = /brand|ongeval|aanval|steek|schiet|reanimatie|explosie|overstrom|aardverschuiv/i;

function context(i: DagKaart, storing = false): string[] {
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
  if (/\b(?:geen|nooit)\b/.test(k) || storing && /\bkunnen [^.!?]*\bgeen\b[^.!?]*\b(?:inloggen|pinnen|betalen|overmaken)\b/i.test(t)) voeg("ontkenning", ["ja"]);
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
  return dagFeitenVergelijker([a, b])(a, b);
}
/** Voor een synchrone pass: bereken de onveranderde veto-context één keer. */
export function dagFeitenVergelijker(items: DagKaart[], kenmerken = new Map<DagKaart, Gebeurtenis>()) {
  const feiten = new Map(items.map((i) => [i, delen(i).map((lid) => kenmerken.get(lid) || gebeurtenisKenmerken(lid))]));
  const ctx = new Map(items.map((i) => [i, context(i, feiten.get(i)!.some((k) => k.type === "uitval"))]));
  return (a: DagKaart, b: DagKaart) => feiten.get(a)!.some((x) =>
    feiten.get(b)!.some((y) => gebeurtenisVeto(x, y))) || contextBotst(ctx.get(a)!, ctx.get(b)!);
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

type Profiel = { titelInhoud: boolean; dag: string; context: string[]; steun: Set<string>; kop: Set<string>; vol: Set<string>; namen: Set<string>; bigram: Set<string>; };
function delen(i: DagKaart): DagKaart[] {
  const leden = i.dagDelen;
  if (!leden?.length || !geldigeGebeurtenisTijd(i.t)) return [i];
  // Oude bundels kunnen al een vervolgbron bevatten. De zichtbare kop bepaalt
  // welke leden het incident identificeren. De bronlinks blijven behouden.
  if (!i.gebeurtenisId && leden.some((lid) => lid.kop === i.kop) && gebeurtenisKenmerken(i).type === "uitval") {
    return leden.filter((lid) => {
      const { type } = gebeurtenisKenmerken(lid);
      return type !== "herstel" && type !== "nasleep";
    });
  }
  return leden;
}
const OVERZICHT = /\blive(?:blog)?\b|;|\boverzicht\b/i;
export function dagVergelijker(items: DagKaart[]) {
  const leden = [...new Set(items.flatMap(delen))];
  const feiten = new Map(leden.map((i) => [i, gebeurtenisKenmerken(i)]));
  const vergelijk = vergelijkEnkel(feiten), veto = dagFeitenVergelijker(items, feiten);
  const ankers = [...feiten.values()].filter((k) => k.type === "uitval" && k.organisaties.length);
  return (a: DagKaart, b: DagKaart) => {
    if (openKaart(a) || openKaart(b) || aparteKaart(a) || aparteKaart(b)) return 0;
    if ((feiten.get(delen(a)[0])?.dienst || feiten.get(delen(b)[0])?.dienst) && OVERZICHT.test(a.kop + " " + b.kop)) return 0;
    if (veto(a, b)) return 0;
    let score = 1;
    for (const x of delen(a)) for (const y of delen(b)) {
      if (zelfdeGebeurtenis(feiten.get(x)!, feiten.get(y)!, ankers)) continue;
      score = Math.min(score, vergelijk(x, y));
    }
    return score;
  };
}
function vergelijkEnkel(feiten: Map<DagKaart, Gebeurtenis>) {
  const profielen = new Map<DagKaart, Profiel>();
  const df = new Map<string, number>(), titels = new Set<string>();
  for (const [i, feit] of feiten) {
    const ks = dagWoorden(i.kop || ""), kop = new Set(ks);
    const namen = new Set(dagWoorden([...(i.kop || "").matchAll(/\b(?:\p{Lu}[\p{L}]+|[a-z]\p{Lu}[\p{L}]+)/gu)]
      .filter((m) => m.index !== 0 || /^\s+(?:(?:de|van|ten|der)\s+)?\p{Lu}/u.test((i.kop || "").slice(m[0].length)))
      .map((m) => m[0]).join(" ")));
    const vol = new Set(dagWoorden(tekst(i)));
    const bigram = new Set(ks.slice(1).map((w, n) => `${ks[n]} ${w}`));
    const steun = new Set(dagWoorden(`${tekst(i)} ${(i.bronnen || []).map((b) => `${b.ft || ""} ${b.fd || ""} ${b.href.split("/").slice(3).join(" ")}`).join(" ")}`));
    profielen.set(i, { titelInhoud: ks.some((w) => !/^\d+$/.test(w)), steun, dag: feit.dag, context: context(i, feit.type === "uitval"), kop, vol, namen, bigram });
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

/** Bewaar alle links/foto's, vul ontbrekende kwaliteitsinhoud aan zonder de routine te verdringen. */
export function voegDagSamen<T extends DagKaart>(leden: T[], routineItems: ReadonlySet<T> = new Set()): T {
  if (leden.length === 1) return leden[0];
  const kwaliteit = (i: DagKaart) => (i.ruw ? 0 : 10000) + (i.samenvatting?.length || 0);
  const feiten = leden.flatMap(delen).map(gebeurtenisKenmerken);
  const storing = feiten.every((k) => k.type === "uitval") && feiten.some((k) => k.organisaties.length);
  const sorteer = storing ? rang : () => 0;
  const routine = leden.filter((i) => routineItems.has(i)).sort(sorteer)[0];
  const hoofd = [...leden].sort((a, b) => (b.bronnen?.length || 0) - (a.bronnen?.length || 0) || kwaliteit(b) - kwaliteit(a) || sorteer(a, b))[0];
  const volgorde = [hoofd, ...leden.filter((i) => i !== hoofd).sort(sorteer)];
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
  const contexten = leden.map((i) => context(i, storing));
  const snijpunt = new Set(contexten.reduce((a: string[], b: string[]) => a.filter((v) => b.includes(v))));
  const feitContext = uniek([...leden.flatMap((l) => l.feitContext || []), ...contexten.flat().filter((v) => !snijpunt.has(v))]);
  const dagDelen = [...new Map(leden.flatMap(delen).sort(sorteer).map(({ kop, ai, samenvatting, t }) => {
    const d: DagKaart = JSON.parse(JSON.stringify({ kop, ai, samenvatting, t })); return [JSON.stringify(d), d];
  })).values()];
  const id = storing ? gedeeldeSleutel(feiten) : undefined;
  const nederlands = id?.split("/")[4] === "nederland";
  let punten = routine?.punten?.length ? routine.punten : hoofd.punten?.length ? hoofd.punten : volgorde.find((i) => i.punten?.length)?.punten;
  let samenvatting = routine?.samenvatting || beste.samenvatting;
  let ai = routine?.ai || beste.ai;
  if (id) {
    samenvatting = herstelTekst(samenvatting || "") || volgorde.map((i) => herstelTekst(i.samenvatting || "")).find(Boolean) || samenvatting;
    ai = herstelTekst(ai || "") || volgorde.map((i) => herstelTekst(i.ai || "")).find(Boolean) || ai;
    ({ samenvatting, punten } = behoudVoorwaarden({ kop: hoofd.kop, ai, samenvatting, punten }, volgorde));
  }
  return { ...hoofd, dagDelen, ...(id ? { gebeurtenisId: id } : {}),
    ...(nederlands ? { cat: "nl", gebeurtenisLand: "nederland" as const } : {}), samenvatting, ai,
    ...(punten?.length ? { punten } : {}),
    ...(volgorde.some((i) => i.meer) ? { meer: routine?.meer || hoofd.meer || volgorde.find((i) => i.meer)!.meer } : {}), bronnen,
    ...(beeld ? { beeld } : {}), ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
}

/** Voeg publiceerbare voorwaarden uit andere versies toe aan de gekozen tekst. */
export function behoudVoorwaarden<T extends DagKaart>(kaart: T, leden: DagKaart[]): T {
  const beperkingen = /\b(?:pas na|alleen|uitsluitend|tenzij|mits|voordat|zodra|totdat|als|moet\w*|mag|mogen|verplicht\w*|vereist\w*|nodig|niet mogelijk|tijdelijk geen|voorwaard\w*|beperk\w*|uitzonder\w*|nood\w*|\w*geld|gezondheid|wetgeving)\b/i;
  const zichtbaar = norm([kaart.kop, herstelTekst(kaart.ai || ""), herstelTekst(kaart.samenvatting || "")].join(" "));
  const punten = new Set(kaart.punten || []);
  const zinnen = [];
  const gezien = new Set<string>();
  for (const lid of leden) {
    for (const punt of lid.punten || []) punten.add(punt);
    for (const tekst of [lid.kop, lid.ai, lid.samenvatting]) for (const zin of (tekst || "").split(/(?<=[.!?;])\s+/)) {
      if (!beperkingen.test(zin)) continue;
      const sleutel = norm(zin);
      if (gezien.has(sleutel) || zichtbaar.includes(sleutel)) continue;
      gezien.add(sleutel);
      if (eindigtNetjes(zin)) zinnen.push(zin);
      else {
        const punt = puntKlaar(zin);
        if (punt) punten.add(punt);
      }
    }
  }
  return { ...kaart, ...(zinnen.length ? { samenvatting: [herstelTekst(kaart.samenvatting || ""), ...zinnen].filter(Boolean).join(" ") } : {}),
    ...(punten.size ? { punten: [...punten] } : {}) };
}

function gedeeldeSleutel(feiten: Gebeurtenis[]) {
  const benoemd = feiten.filter((k) => k.organisaties.length);
  const anker = benoemd.sort((a, b) => b.organisaties.length - a.organisaties.length ||
    a.organisaties.join().localeCompare(b.organisaties.join()))[0];
  const oorzaken = uniek(feiten.flatMap((k) => k.oorzaken));
  if (!anker || feiten.some((k) => k.twijfel) || oorzaken.length > 1 || !feiten.every((a, n) =>
    feiten.slice(n + 1).every((b) => zelfdeGebeurtenis(a, b, benoemd)))) return;
  const kern = anker.organisaties.filter((o) => benoemd.every((k) => k.organisaties.includes(o)));
  return gebeurtenisId({ ...anker, oorzaken, organisaties: kern.length ? kern : anker.organisaties,
    plaats: feiten.find((k) => k.plaats)?.plaats, tijd: feiten.find((k) => k.tijd)?.tijd });
}

// De bundelsleutel bevat de actuele oorzaak. Losse of botsende sleutels krijgen
// een kaartanker en zo nodig een volgnummer, ook bij dubbel aangeleverde kaart-ID's.
export function uniekeGebeurtenissen<T extends DagKaart>(items: T[]): T[] {
  const sleutels = items.map((i) => {
    if (openKaart(i) || aparteKaart(i) || OVERZICHT.test(i.kop || "")) return;
    const feiten = delen(i).map(gebeurtenisKenmerken);
    const gedeeld = feiten.length > 1 && gedeeldeSleutel(feiten);
    if (gedeeld) return gedeeld;
    const k = feiten.find((feit) => feit.dienst && feit.dag && (feit.type === "uitval" || feit.type === "herstel"));
    if (!k) return;
    const oorzaken = uniek(feiten.flatMap((feit) => feit.oorzaken));
    const basis = gebeurtenisId({ ...k, oorzaken: [], twijfel: false }) || k.dag;
    return lokaleSleutel(i, basis) + "/" + (oorzaken.length === 1 && !feiten.some((feit) => feit.twijfel) ? oorzaken[0] : "");
  });
  const bezet = new Set<string>(), dubbel = new Set<string>();
  for (const sleutel of sleutels) if (sleutel) {
    if (bezet.has(sleutel)) dubbel.add(sleutel);
    bezet.add(sleutel);
  }
  const volgorde = items.map((_, n) => n);
  if (dubbel.size) volgorde.sort((a, b) => rang(items[a], items[b]));
  const uit = [...items];
  for (const n of volgorde) {
    const i = items[n];
    const sleutel = sleutels[n];
    let id = sleutel;
    if (sleutel && dubbel.has(sleutel)) {
      const basis = lokaleSleutel(i, sleutel);
      id = basis;
      for (let nr = 2; bezet.has(id); nr++) id = basis + "#" + nr;
      bezet.add(id);
    }
    if (i.gebeurtenisId === id && (id || !i.gebeurtenisLand)) continue;
    const kaart = { ...i };
    if (id) kaart.gebeurtenisId = id;
    else {
      delete kaart.gebeurtenisId;
      delete kaart.gebeurtenisLand;
    }
    uit[n] = kaart;
  }
  return uit.every((i, n) => i === items[n]) ? items : uit;
}

const lokaleSleutel = (i: DagKaart, sleutel: string) =>
  sleutel + "#" + encodeURIComponent(i.id || i.bronnen?.[0]?.href || i.kop || "");

const rang = (a: DagKaart, b: DagKaart) =>
  (a.kop || "").localeCompare(b.kop || "") || (a.ai || "").localeCompare(b.ai || "") ||
  (a.bronnen?.[0]?.href || "").localeCompare(b.bronnen?.[0]?.href || "") ||
  (a.samenvatting || "").localeCompare(b.samenvatting || "") || (a.t || 0) - (b.t || 0) || (a.id || "").localeCompare(b.id || "");

/** Sterkste paren eerst; complete-link voorkomt bruggen in iedere volgorde (#1027). */
export function dagGroepen<T extends DagKaart>(items: T[], vergelijk: (a: T, b: T) => number): T[][] {
  const uniekItems = [...new Set(items)], groepen = uniekItems.map((i) => [i]);
  const eigenaar = new Map(uniekItems.map((i, n) => [i, n]));
  const buren = uniekItems.map(() => [] as number[]);
  const storing = uniekItems.map((i) => delen(i).some((lid) => gebeurtenisKenmerken(lid).type === "uitval"));
  const paren: { a: T; b: T; score: number; storing: boolean }[] = [];
  for (let a = 0; a < uniekItems.length; a++) for (let b = a + 1; b < uniekItems.length; b++) {
    const score = vergelijk(uniekItems[a], uniekItems[b]);
    if (score >= 0.9) {
      if (storing[a]) buren[a].push(b);
      if (storing[b]) buren[b].push(a);
      const [x, y] = storing[a] && storing[b] && rang(uniekItems[a], uniekItems[b]) > 0 ? [b, a] : [a, b];
      paren.push({ a: uniekItems[x], b: uniekItems[y], score, storing: storing[a] && storing[b] });
    }
  }
  if (!paren.length) return groepen;
  const botst = dagFeitenVergelijker(uniekItems);
  // Een neutrale kaart met twee expliciet botsende aanknopingspunten blijft los.
  const dubbelzinnig = new Set(uniekItems.filter((_, i) => buren[i].some((x, n) => buren[i].slice(n + 1).some((y) =>
    botst(uniekItems[x], uniekItems[y])))));
  for (const { a, b } of paren.sort((a, b) => b.score - a.score || Number(b.storing) - Number(a.storing) || (a.storing ? rang(a.a, b.a) || rang(a.b, b.b) : 0))) {
    const ga = eigenaar.get(a)!, gb = eigenaar.get(b)!;
    if (dubbelzinnig.has(a) || dubbelzinnig.has(b) || ga === gb || !groepen[ga].every((x) => groepen[gb].every((y) => vergelijk(x, y) >= 0.9))) continue;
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
  const kaarten = groepen.length === geldig.length ? (geldig.length === items.length ? items : geldig) :
    groepen.map((leden) => voegDagSamen(leden, routineItems));
  return uniekeGebeurtenissen(kaarten);
}
