import { aparteUrl } from "../../src/aparte-kaart";
// Clusteren van nieuwskandidaten uit feeds: pure module (geen Worker-API's), getest in tests/cluster.test.ts.
// Conservatief: liever twee losse berichten dan twee verschillende verhalen samen.
import { normLink } from "../../src/linknorm";
import { openBron } from "../../src/open-bronnen";
import { gedeeldeUrl } from "../../src/primaire-bronnen";
export { normLink } from "../../src/linknorm";
import { sportCat } from "./sportcat";
import { kostenBotst, wedstrijdTeams, zelfdeVerhaal } from "../../src/verhaaldubbel";

export const STOP = new Set(("de het een en van in op te voor met is zijn er dat die bij uit aan om ook als naar over na door nog niet wel maar dan was wordt worden heeft hebben meer dit deze tot kan nu zo al wat hoe waar wie ze hij zij we je jij u the a an of to in on for with and is are was be at by from as it its this that after over new says will has have can how why what who "
  // hulpwerkwoorden: zeggen niets over het verhaal ("Kamer wil ..." / "Kamer wilt ...")
  + "wil wilt willen wilde wou gaat gaan ging moet moeten mag mogen zal zullen zou zouden kunnen kon komt krijgt krijgen").split(" "));

// Duidelijke gevallen van dezelfde zaak in andere woorden (na ontdoen van accenten, kleine letters).
const SYN: Record<string, string> = {
  verbieden: "verbod", verbiedt: "verbod", verbood: "verbod", verboden: "verbod", verbod: "verbod", verbiedend: "verbod",
  basisschool: "basisschool", basisscholen: "basisschool", basisonderwijs: "basisschool", basisschoolleerlingen: "basisschool",
  scholen: "school", scholieren: "scholier", leerlingen: "leerling",
};

/** eenvoudige stam: meervoud -en/-s, met een kleine tabel voor onregelmatige of samengestelde woorden */
export function stam(w: string): string {
  if (SYN[w]) return SYN[w];
  if (w.length >= 6 && w.endsWith("en")) w = w.slice(0, -2);
  else if (w.length >= 5 && w.endsWith("s") && !/(ss|us|is|as|os)$/.test(w)) w = w.slice(0, -1);
  return w.length >= 6 && w.endsWith("e") ? w.slice(0, -1) : w;
}

// Woorden die in veel verschillende verhalen voorkomen: tellen mee, maar twee berichten moeten ook minstens twee andere woorden delen.
const ALGEMEEN = new Set("tweede kamer kabinet minister motie meerderheid nederland nederlands nederlandse haarlem gemeente onderzoek nieuw nieuwe politie bericht security operation webinar product energy series software update ingekomen aanvraag omgevingsvergunning ontvangen officiele bekendmakingen".split(" ").map(stam));
// acroniemen (2 letters) en korte getallen (jaartal, postcodedeel) tellen hier niet mee
const eigen = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (x.length > 2 && b.has(x) && !ALGEMEEN.has(x) && !/^\d{1,4}$/.test(x)) n++; return n; };

/** hoofdletter-acroniemen van 2 letters in de oorspronkelijke tekst (AI, EU, VS, VN, KI, OM); niet in een tekst helemaal in kapitalen */
function acroniemen(s: string): string[] {
  if (!/[a-z]/.test(s)) return [];
  return (s.match(/(?<![A-Za-z])[A-Z]{2}(?![A-Za-z])/g) || []).map((a) => a.toLowerCase()).filter((a) => !STOP.has(a));
}

export const toks = (s: string) => {
  const out = new Set<string>();
  for (const a of acroniemen(s)) out.add(a);
  for (const w of s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)) {
    if (w.length > 2 && !STOP.has(w)) out.add(stam(w));
  }
  return out;
};
export function sim(a: Set<string>, b: Set<string>) { let n = 0; for (const x of a) if (b.has(x)) n++; return { n, j: n / (a.size + b.size - n || 1) }; }

const AFSTAND = /(\d{1,2}(?:\.\d{3})+|\d+)\s?(km|kilometer|m|meter)\b/gi;

/** afstanden in meter ("1.500 meter" = "1500 m" = 1500); null bij een getal zonder eenheid van 3+ cijfers (twijfel) */
export function afstanden(kop: string): number[] | null {
  const uit: number[] = [];
  const rest = kop.replace(AFSTAND, (_, g: string, e: string) => { const v = Number(g.replace(/\./g, "")); uit.push(/^k/i.test(e) ? v * 1000 : v); return " "; });
  if (/\d[\d.,]{2,}/.test(rest)) return null;
  return [...new Set(uit)].sort((a, b) => a - b);
}
/** bekende raceafstanden in meter (schaatsen, atletiek, zwemmen): alleen die tellen voor de afstandsregel */
const RACE_M = new Set([100, 200, 400, 500, 800, 1000, 1500, 3000, 5000, 10000]);
const METER = /(\d{1,2}(?:\.\d{3})+|\d+)\s?(?:meter|m)\b/gi;
const SPORTWOORD = /\b(?:schaatsen|schaatser|schaatsers|schaatsster|schaatssters|schaatst|schaatswedstrijd|zwemmen|zwemmer|zwemmers|zwemster|zwemsters|zwemt|zwemwedstrijd|hardlopen|hardloper|hardlopers|hardloopster|hardloopwedstrijd|atletiek|thialf)\b/i;
const UITSLAG = /\b(?:wint|won|winnaar|winnares|tijd|tijden|record|baanrecord|wereldrecord|goud|zilver|brons|medaille|medailles|race|sprint|finale|wk|ek)\b/i;
const WEDSTRIJDCONTEXT = /\b(?:schaats(?:en|ers?|sters?|t|wedstrijd)|zwemm(?:en|ers?|sters?|t|wedstrijd)|atletiek|wk|ek|nk|olympisch\w*|finale|races?|wedstrijd\w*|kampioen\w*|medailles?|wereldbeker)\b/i;
const GEEN_SPORT = /\b(?:mijn\w*|onder de grond|diep\w*|boring\w*|put(?:ten)?|tunnels?)\b/i;
const NAAST_AFSTAND = /\b(?:wint|won|winnaar|winnares|record|baanrecord|wereldrecord|goud|zilver|brons|medaille|race|sprint|finale)\s+(?:(?:de|het|op|van|over)\s+){0,2}(?:\d{1,2}(?:\.\d{3})+|\d+)\s?(?:meter|m)\b|\b(?:\d{1,2}(?:\.\d{3})+|\d+)\s?(?:meter|m)\s+(?:race|sprint|finale|record)\b/i;
/** Alleen bekende meterafstanden met duidelijke wedstrijdcontext; bij twijfel geen afstandsregel. */
const raceAfstanden = (t: string) => {
  if (/\b(?:diepte|diep)\b/i.test(t) || (!(SPORTWOORD.test(t) && UITSLAG.test(t)) && !NAAST_AFSTAND.test(t)) || afstanden(t) === null) return [];
  return [...new Set([...t.matchAll(METER)].map((m) => Number(m[1].replace(/\./g, ""))).filter((v) => RACE_M.has(v)))];
};
/** twee titels met elk afstanden maar zonder één gedeelde afstand gaan over verschillende races (500 m ≠ 1.500 m) (#443) */
const afstandBotst = (a?: number[], b?: number[]) => !!a?.length && !!b?.length && !a.some((x) => b.includes(x));

export { eenPerUitgever } from "../../src/uitgever";

export type Cand = { cat: string; site: string; href: string; t: string; s: string; d: number; img?: string; volledig?: string[]; feed?: string };
/** tok/tokS: titeltokens resp. titel + begin van de beschrijving (alleen extra bewijs); nmT/nm: eigennamen (hoofdletter midden in de zin) in de titel resp. titel + beschrijving */
export type Lid = { tok: Set<string>; tokS: Set<string>; nmT?: Set<string>; nm?: Set<string>; site?: string; afst?: number[] };
/** tok/tokS hier zijn de unie van de leden (voor covered() in index.ts); vergelijken gebeurt per lid in `leden` */
export type Cluster = { key: string; cat: string; c: Cand[]; tok: Set<string>; tokS: Set<string>; leden: Lid[]; kern?: Set<string> };
/** uitgever zonder rubriek- of .nl-staart: "NU.nl Voetbal" = "NU.nl", "AD Voetbal" = "AD" */
export const uitgever = (site: string) => site.trim().toLowerCase().split(/\s+/)[0].replace(/\.nl$/, "");

const norm = (w: string) => stam(w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""));
/** eigennamen: woorden van ≥4 letters met hoofdletter die niet aan het begin van een zin staan ("Wolf Bram opgezet in Naturalis" → bram, naturalis); niet in een tekst helemaal in kapitalen */
export function namen(s: string): Set<string> {
  const out = new Set<string>();
  s = s.normalize("NFC"); // NFD-accenten ("Martínez" als i + teken) zouden de naam anders afkappen
  if (!/[a-z]/.test(s)) return out;
  for (const m of s.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}]{3,}(?![\p{L}])/gu)) {
    const voor = s.slice(0, m.index).replace(/\s+$/, "");
    if (!voor || /[.!?:"'“”‘’„…\-–—]$/.test(voor)) continue; // zinsbegin: hoofdletter zegt niets
    const w = norm(m[0]);
    if (w.length > 2 && !STOP.has(w) && !ALGEMEEN.has(w)) out.add(w);
  }
  return out;
}
/** samenstelling: w eindigt op een ander (zelfstandig) woord x van ≥4 letters ("probleemwolf" / "wolf"), met minstens 3 letters ervoor */
const eindtMet = (w: string, x: string) => x.length >= 4 && w.length >= x.length + 3 && w.endsWith(x) && !ALGEMEEN.has(x);

/** Eigennamen-regel (#469): ≥2 gedeelde eigennamen (titel + beschrijving), waarvan ≥1 in beide titels, plus een gedeeld gewoon titelwoord (ook als samenstelling) en echte overlap in de beschrijving. Eén gedeelde naam ("Trump", "Ajax") is nooit genoeg. */
function naamRegel(a: Lid, b: Lid): number {
  if (a.site && a.site === b.site) return 0; // dezelfde uitgever twee keer: een vervolg of ander artikel, geen dubbeling (#443)
  if (!a.nm || !b.nm || !a.nmT || !b.nmT) return 0;
  const gedeeld = (x: Set<string>, y: Set<string>) => [...x].filter((w) => y.has(w));
  if (gedeeld(a.nm, b.nm).length < 2 || !gedeeld(a.nmT, b.nmT).length) return 0;
  const naam = (w: string) => a.nm!.has(w) || b.nm!.has(w);
  const gewoon = (x: Set<string>) => [...x].filter((w) => w.length > 3 && !naam(w) && !ALGEMEEN.has(w));
  const ga = gewoon(a.tok), gb = gewoon(b.tok);
  if (!ga.some((w) => b.tok.has(w) || gb.some((x) => eindtMet(w, x) || eindtMet(x, w)))) return 0;
  const f = sim(a.tokS, b.tokS);
  // overlapcoëfficiënt (n / kleinste set): feedbeschrijvingen verschillen sterk in lengte, dus Jaccard haalt het nooit
  const o = f.n / Math.min(a.tokS.size, b.tokS.size);
  return f.n >= 5 && o >= 0.25 ? o * 0.7 : 0;
}

/** Titel: ruime overlap, of beschrijving als extra bewijs bij een titel die al overlapt. */
export function gelijk(a: Lid, b: Lid, naam = true): number {
  const all = sim(a.tok, b.tok);
  const e = eigen(a.tok, b.tok);
  if (e < 1) return naam ? naamRegel(a, b) : 0; // titels delen geen eigen woord (alleen samenstelling): de eigennamen-regel
  // acroniemen tellen alleen mee in de ruime regel (n>=4); in de korte regel (n>=2) zou "EU ... akkoord" te snel samengaan
  const lang = (x: Set<string>) => new Set([...x].filter((w) => w.length > 2));
  const { n, j } = sim(lang(a.tok), lang(b.tok));
  if (e >= 2 && ((j >= 0.45 && n >= 2) || (all.n >= 4 && all.j >= 0.3))) return Math.max(j, all.j);
  // beschrijving als bewijs, alleen als de titels al overlappen:
  // - 2 gedeelde titelwoorden: streng (>=8 gedeelde woorden, Jaccard >=0,5)
  // - 1 eigen woord + gedeeld acroniem (AI, EU) en >=2 gedeelde titelwoorden: >=9 gedeelde woorden, Jaccard >=0,25
  //   (echte beschrijvingen van korte feedtekst halen nooit 0,5)
  const f = sim(a.tokS, b.tokS);
  if (e >= 2 && n >= 2 && f.n >= 8 && f.j >= 0.5) return f.j * 0.9;
  if (e >= 1 && all.n - n >= 1 && n >= 2 && f.n >= 9 && f.j >= 0.25) return f.j * 0.8;
  return naam ? naamRegel(a, b) : 0;
}

/** een naam die in meer dan zoveel kandidaten van deze run voorkomt (Verstappen, Trump, Ajax) is een onderwerp, geen kenmerk van één verhaal */
const NAAM_MAX = 6;

/** alle clusters zijn (via leden die onderling gelijk zijn) aan elkaar verbonden */
function hangtSamen(ks: Cluster[]): boolean {
  const klaar = [ks[0]], rest = ks.slice(1);
  for (let veranderd = true; veranderd && rest.length;) {
    veranderd = false;
    for (const r of [...rest]) if (r.leden.some((x) => klaar.some((g) => g.leden.some((y) => gelijk(x, y) > 0)))) { klaar.push(r); rest.splice(rest.indexOf(r), 1); veranderd = true; }
  }
  return !rest.length;
}

/** de eigennamen die twee leden delen */
const deelNamen = (a: Lid, b: Lid) => [...(a.nm || [])].filter((w) => b.nm?.has(w));

/** clusters die de kandidaat via de eigennamen-regel raakt. Een cluster dat zelf via die regel is gegroeid heeft een `kern` (de gedeelde namen); een nieuwe naam-samenvoeging moet daar minstens twee namen mee delen, anders kan een overzichtsbericht dat al bij het ene verhaal zat (de brug) er ook een tweede verhaal aan hangen, ongeacht de binnenkomstvolgorde. */
function naamClusters(lid: Lid, out: Cluster[]): { k: Cluster; gedeeld: string[] }[] {
  const res: { k: Cluster; gedeeld: string[] }[] = [];
  for (const k of out) {
    const gedeeld = new Set<string>();
    for (const l of k.leden) if (gelijk(lid, l) > 0) { const g = deelNamen(lid, l); if (!k.kern || g.filter((w) => k.kern!.has(w)).length >= 2) g.forEach((w) => gedeeld.add(w)); }
    // een cluster zonder kern met meerdere leden: de kandidaat moet bij elk lid passen, anders is hij een brug naar (een deel van) een ander verhaal (#1027)
    if (gedeeld.size && !k.kern && k.leden.length > 1 && !k.leden.every((l) => gelijk(lid, l) > 0)) continue;
    if (gedeeld.size) res.push({ k, gedeeld: [...gedeeld] });
  }
  return res;
}

export function cluster(cands: Cand[]): Cluster[] {
  // Nieuwe open bronnen blijven eigen kaarten; bestaande kandidaten clusteren precies zoals voorheen.
  if (cands.some((c) => openBron(c.href))) {
    const bestaand = clusterBestaand(cands.filter((c) => !openBron(c.href)));
    const nieuw = cands.filter((c) => openBron(c.href)).flatMap((c) => clusterBestaand([c]));
    return [...bestaand, ...nieuw];
  }
  return clusterBestaand(cands);
}

function clusterBestaand(cands: Cand[]): Cluster[] {
  let out: Cluster[] = [];
  const sorted = cands.sort((a, b) => a.d - b.d);
  const df = new Map<string, number>();
  const namenVan = sorted.map((c) => { const nmT = namen(c.t), nm = new Set([...nmT, ...namen((c.s || "").slice(0, 300))]); for (const w of nm) df.set(w, (df.get(w) || 0) + 1); return { nmT, nm }; });
  const zeldzaam = (x: Set<string>) => new Set([...x].filter((w) => (df.get(w) || 0) <= NAAM_MAX));
  for (const [i, c] of sorted.entries()) {
    const tk = toks(c.t), ts = new Set([...tk, ...toks((c.s || "").slice(0, 300))]);
    const context = `${c.t} ${c.s || ""}`;
    const sport = !GEEN_SPORT.test(context) && (c.cat === "sport" || sportCat({ cat: c.cat, kop: "", hrefs: [c.href] }) === "sport" || WEDSTRIJDCONTEXT.test(context));
    const lid: Lid = { tok: tk, tokS: ts, nmT: zeldzaam(namenVan[i].nmT), nm: zeldzaam(namenVan[i].nm), site: uitgever(c.site), afst: sport ? raceAfstanden(c.t) : [] };
    // per lid vergelijken (max), niet met de unie: een groot cluster mag geen lagere Jaccard geven
    // de eigennamen-regel mag geen twee losse verhalen verbinden (een overzichtsbericht over twee wedstrijden is een brug): alleen als de geraakte clusters ook onderling bij elkaar horen
    // verschillende races (500 m / 1.500 m) horen nooit in één cluster, ook niet via een live-blog over beide als brug (#443)
    const teams = wedstrijdTeams(c.t);
    const pas = (k: Cluster) => !k.c.some((x) => {
      if (aparteUrl(c.href) || aparteUrl(x.href)) return true;
      // twee stukken van officiële bronnen (ook van twee fracties) zijn nooit hetzelfde bericht (#1615)
      if (gedeeldeUrl(c.href) && gedeeldeUrl(x.href)) return true;
      const andere = wedstrijdTeams(x.t);
      if (teams.length === 2 && andere.length === 2 && !teams.every((t) => andere.includes(t))) return true;
      if ((teams.length === 2 || andere.length === 2) && /\b(?:transfer|trainer|ontslag)\b/i.test(`${c.t} ${x.t}`)) return true;
      if (/\b(?:verkiezing|rechtszaak)\b/i.test(c.t) && /\b(?:verkiezing|rechtszaak)\b/i.test(x.t) && /verkiezing/i.test(c.t) !== /verkiezing/i.test(x.t)) return true;
      if (/advocaatkosten/i.test(`${c.t} ${x.t}`) && /rechtszaak/i.test(`${c.t} ${x.t}`) && !zelfdeVerhaal({ kop: c.t, tekst: c.s, tijd: c.d }, { kop: x.t, tekst: x.s, tijd: x.d })) return true;
      if (kostenBotst({ kop: c.t, tekst: c.s, tijd: c.d }, { kop: x.t, tekst: x.s, tijd: x.d })) return true;
      return false;
    }) && !k.leden.some((l) => afstandBotst(lid.afst, l.afst)) ;
    // een cluster met kern (via namen gegroeid) neemt via de titelregel alleen een kandidaat op die minstens min(2, kernomvang) kernnamen draagt (#1027, zelfde drempel als naamClusters; één toevallig gedeelde naam is te weinig): anders is die een brug naar een ander verhaal
    const kernOk = (k: Cluster) => !k.kern || [...lid.nm!].filter((w) => k.kern!.has(w)).length >= Math.min(2, k.kern.size);
    let raak = out.filter((k) => pas(k) && ((k.leden.some((l) => gelijk(lid, l, false) > 0) && kernOk(k)) || k.c.every((x) => zelfdeVerhaal({ kop: c.t, tekst: c.s, tijd: c.d }, { kop: x.t, tekst: x.s, tijd: x.d }))));
    let nieuweKern: string[] = [];
    // goedkope voorcheck: de naamregel eist ≥2 eigennamen en ≥1 naam in de titel
    if (!raak.length && lid.nm!.size >= 2 && lid.nmT!.size > 0) {
      const nr = naamClusters(lid, out.filter(pas));
      if (nr.length && hangtSamen(nr.map((x) => x.k))) { raak = nr.map((x) => x.k); nieuweKern = nr.flatMap((x) => x.gedeeld); }
    }
    if (!raak.length) { out.push({ key: normLink(c.href), cat: c.cat, c: [c], tok: new Set(tk), tokS: new Set(ts), leden: [lid] }); continue; }
    // past de kandidaat bij meer clusters, dan horen die bij hetzelfde verhaal: samenvoegen in het oudste
    // (clusters die onderling over verschillende races gaan blijven los)
    const [k, ...kand] = raak;
    const rest: Cluster[] = [];
    const verhaal = (x: Cand) => ({ kop: x.t, tekst: x.s, tijd: x.d });
    const viaVerhaal = (v: Cluster) => v.c.every((x) => zelfdeVerhaal(verhaal(c), verhaal(x)));
    // ook niet via een brug: hooguit één officieel stuk per cluster (#1615)
    const officieel = (x: Cluster) => x.c.some((m) => gedeeldeUrl(m.href));
    for (const r of kand) if (!(officieel(r) && [k, ...rest].some(officieel)) && [k, ...rest].every((v) =>
      r.leden.every((x) => v.leden.every((y) => !afstandBotst(x.afst, y.afst))) &&
      (!(viaVerhaal(r) || viaVerhaal(v)) || r.c.every((x) => v.c.every((y) => zelfdeVerhaal(verhaal(x), verhaal(y))))) &&
      (teams.length <= 2 || r.leden.every((x) => v.leden.every((y) => gelijk(x, y) > 0)))
    )) rest.push(r);
    for (const r of rest) { k.c.push(...r.c); k.leden.push(...r.leden); for (const x of r.tok) k.tok.add(x); for (const x of r.tokS) k.tokS.add(x); for (const x of r.kern || []) (k.kern ||= new Set()).add(x); }
    if (rest.length) out = out.filter((x) => !rest.includes(x));
    if (nieuweKern.length) { k.kern ||= new Set(); for (const x of nieuweKern) k.kern.add(x); }
    k.c.push(c); k.leden.push(lid); for (const x of tk) k.tok.add(x); for (const x of ts) k.tokS.add(x);
  }
  // In een gemengd cluster blijft het nieuws leidend; de officiële bron is een extra bronlink (#1615).
  for (const k of out) if (k.c.length > 1 && k.c.some((c) => gedeeldeUrl(c.href))) {
    k.c.sort((a, b) => Number(gedeeldeUrl(a.href)) - Number(gedeeldeUrl(b.href)));
    k.key = normLink(k.c[0].href);
    k.cat = k.c[0].cat;
  }
  const prioriteit = ["f1", "voetbal", "auto", "sport"];
  for (const k of out) k.cat = prioriteit.find((cat) => k.c.some((c) => c.cat === cat)) || k.cat;
  return out;
}
