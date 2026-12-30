// Meet-only (#1618): beoordeelt automatisch of de bronlinks op één kaart over hetzelfde nieuwsfeit gaan. Niet door de site geïmporteerd;
// geen netwerk, AI of klok. Bij twijfel onbekend: "terecht" vraagt bewijs uit elk paar leden, "onterecht" een aanwijsbare tegenspraak.
import { bewaarId } from "./bewaard";
import { meetSamenvoegingen } from "./samenvoegmeting";
import type { Item } from "./types";
import { bronSleutel } from "./uitgever";

export type Lid = { site: string; href: string; uitgever: string; titel: string | null; reden: string | null };
export type Cluster = { id: string; kop: string; uitgevers: string[]; onterecht: boolean | null; reden: string; leden: Lid[]; conflicten: string[] };
export type Doel = "gehaald" | "niet gehaald" | "onbekend";

const plat = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const set = (s: string) => new Set(s.split(" "));
const STOP = set("de het een en of in op aan bij van voor na naar met door uit over om te ten ter tot als dan die dat deze dit er is zijn was wordt worden werd heeft hebben had kan kunnen kon zal zou moet moeten mag wil gaat gaan niet geen nog al ook weer wel maar want omdat zich hij zij ze we je ik hun haar hem jouw mijn ons onze wat wie waar hoe waarom zo nu nieuwe nieuw meer veel tegen tijdens onder sinds toch gaf the and for with from after new update video artikel liveblog live bekijk zie");
// Te algemeen om op zichzelf te bewijzen dat twee koppen over dezelfde gebeurtenis gaan.
const ALGEMEEN = set("vriend vriendin man vrouw kind kinderen dochter zoon jaar dag week maand bedrijf mensen nederland nederlandse nederlander wereldwijd wereld serie record succes eerste tweede derde keer groot grote miljoen euro zegt meldt komt laat maakt krijgt");
const SYNONIEM: Record<string, string> = {
  trouwen: "huwelijk", verloofd: "huwelijk", verloving: "huwelijk", aanzoek: "huwelijk", verkozen: "kiezen", kiest: "kiezen",
  elfjarige: "elf", amerika: "vs", amerikaanse: "vs", amerikaans: "vs", cubaanse: "cuba", cubaans: "cuba", cubanen: "cuba", duitse: "duitsland", duits: "duitsland",
  russische: "rusland", russisch: "rusland", finse: "finland", fins: "finland", spaanse: "spanje", spaans: "spanje", franse: "frankrijk",
  belgische: "belgie", belgisch: "belgie", oekraiense: "oekraine", oekrane: "oekraine",
};
/** Twee verschillende banken wijzen op verschillende gebeurtenissen; landen niet (één feit raakt er vaak meer). */
const BANKEN = set("abn ayvens bng ing nibc rabobank sns triodos asn dnb");
const LANDEN = set("nieuwzeeland belgie duitsland spanje frankrijk finland rusland oekraine cuba vs canada");
const OVERZICHT = /\b(banken|meerdere|diverse)\b/i;

const stam = (w: string) => { const s = w.replace(/(en|e|s)$/, ""); return s.length >= 4 ? s : w; };

// Kleine letters "vs" is versus, behalve vooraan of na een voorzetsel of lidwoord (URL-titels hebben geen hoofdletters).
const VERSUS = /(?<!^|\b(?:de|in|uit|van|door|met|naar|en|op|aan|voor|tegen|bij)[\s-]+)\bvs\b/g;

/** Inhoudswoorden in vergelijkbare vorm: zonder accenten en stopwoorden, met vaste synoniemen. */
export function woorden(tekst: string): string[] {
  const ruw = plat(tekst.trim().replace(VERSUS, " ")).replace(/nieuw[\s-]+zeeland/g, "nieuwzeeland").split(/[^a-z0-9]+/).filter((w) => /^[a-z]+$/.test(w) && w.length >= 2);
  return [...new Set(ruw.map((w) => SYNONIEM[w] ?? w).filter((w) => !STOP.has(w)))];
}

/** De oorspronkelijke kop van een lid: de feedtitel (`ft`) als die er is, anders de woorden uit de URL. */
export function oorspronkelijk(href: string, ft?: string): { woorden: string[]; titel: string } | { reden: string } {
  if (ft?.trim()) return woorden(ft).length >= 3 ? { woorden: woorden(ft), titel: ft.trim() } : { reden: "te weinig woorden in de feedtitel" };
  let delen: string[];
  try { delen = new URL(href).pathname.split("/").map((d) => decodeURIComponent(d.replace(/\+/g, " "))); } catch { return { reden: "onleesbare link" }; }
  const kandidaten = delen.map((d) => d.replace(/~[a-z0-9]+$/i, "").replace(/\.html?$/i, ""))
    .filter((d) => !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(d)).map((d) => ({ titel: d.replace(/[-_+]+/g, " ").trim(), woorden: woorden(d) }));
  const beste = kandidaten.sort((a, b) => b.woorden.length - a.woorden.length)[0];
  if (delen.some((d) => /liveblog/i.test(d)) || /^live\b/i.test(beste?.titel ?? "")) return { reden: "liveblog: meerdere gebeurtenissen onder één link" };
  if (/^kort\b/i.test(beste?.titel ?? "")) return { reden: "kort nieuws: meerdere gebeurtenissen onder één link" };
  return beste && beste.woorden.length >= 3 ? beste : { reden: "geen bruikbare titel in de link" };
}

const lijkt = (a: string, b: string) => {
  const x = stam(a), y = stam(b);
  if (x === y) return true;
  const [kort, lang] = x.length <= y.length ? [x, y] : [y, x];
  return kort.length >= 5 && (lang.startsWith(kort) || lang.endsWith(kort));
};

/** Genoeg bewijs voor hetzelfde feit: twee gedeelde woorden, waarvan minstens één geen naam of algemeen woord is en ook bij de kaart past. */
function zelfdeFeit(a: string[], b: string[], namen: string[], kaart: string[]) {
  const gedeeld = a.filter((w) => b.some((v) => lijkt(w, v)));
  return gedeeld.length >= 2 && gedeeld.some((w) => !ALGEMEEN.has(w) && !BANKEN.has(w) && !LANDEN.has(w) && !namen.some((n) => lijkt(w, n)) && kaart.some((k) => lijkt(w, k)));
}

const actoren = (w: string[]) => w.filter((x) => BANKEN.has(x) || LANDEN.has(x));

// Een land en DNB die elk als afzender (eerste woord) een advies geven, zijn twee instanties en dus twee berichten.
const tweeAdviseurs = (land: string[], dnb: string[]) =>
  LANDEN.has(land[0]) && dnb[0] === "dnb" && land.includes("adviseert") && dnb.includes("adviseert") && !land.includes("dnb") && !dnb.some((w) => LANDEN.has(w));

function beoordeel(kop: string, ai: string, leden: (Lid & { w: string[] })[]) {
  // Woorden met een hoofdletter in kop of uitleg gelden als naam: een gedeelde naam is een gedeeld onderwerp, nog geen gedeeld feit.
  const namen = woorden((`${kop} ${ai}`.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*/gu) || []).join(" "));
  const bruikbaar = leden.filter((l) => l.titel !== null);
  const kanten = [{ label: "kaartkop", w: woorden(kop) }, ...bruikbaar.map((l) => ({ label: l.href, w: l.w }))];
  const conflicten: string[] = [], twijfel: string[] = [];
  for (let i = 0; i < kanten.length; i++) for (let j = i + 1; j < kanten.length; j++) {
    const a = actoren(kanten[i].w), b = actoren(kanten[j].w);
    if (!a.length || !b.length || a.some((x) => b.includes(x))) continue;
    const regel = `${a.join("+")} tegenover ${b.join("+")}: ${kanten[i].label} | ${kanten[j].label}`;
    // Een overzichtskaart over meerdere banken mag per lid een andere bank noemen; dat is dan niet te beslissen.
    const banken = a.some((x) => BANKEN.has(x)) && b.some((x) => BANKEN.has(x));
    if (banken && OVERZICHT.test(kop)) twijfel.push("overzichtskaart met verschillende banken");
    else if (banken || tweeAdviseurs(kanten[i].w, kanten[j].w) || tweeAdviseurs(kanten[j].w, kanten[i].w)) conflicten.push(regel);
    else twijfel.push("verschillende landen of land tegenover bank");
  }
  if (conflicten.length) return { onterecht: true, reden: `verschillende organisaties (${conflicten[0].split(":")[0]})`, conflicten };
  if (bruikbaar.length < leden.length) return { onterecht: null, reden: "oorspronkelijke inhoud ontbreekt bij minstens één lid", conflicten };
  if (twijfel.length) return { onterecht: null, reden: twijfel[0], conflicten };
  const kaart = woorden(`${kop} ${ai}`);
  for (let i = 0; i < bruikbaar.length; i++) for (let j = i + 1; j < bruikbaar.length; j++) {
    if (!zelfdeFeit(bruikbaar[i].w, bruikbaar[j].w, namen, kaart)) return { onterecht: null, reden: "te weinig gedeelde gebeurteniswoorden", conflicten };
  }
  return { onterecht: false, reden: "elk paar leden deelt gebeurteniswoorden", conflicten };
}

type Kaart = { id?: string; kop: string; ai?: string; bronnen?: { site: string; href: string; ft?: string }[] };

/** Alle kaarten met meer dan één bronlink, gesplitst in meerdere uitgevers en één uitgever. */
export function controleerKaarten(kaarten: Kaart[]) {
  const clusters: Cluster[] = [], eenUitgever: Cluster[] = [];
  for (const k of kaarten) {
    const bronnen = k.bronnen ?? [];
    if (new Set(bronnen.map((b) => b.href)).size < 2) continue;
    const leden = bronnen.map((b) => {
      const o = oorspronkelijk(b.href, b.ft);
      return { site: b.site, href: b.href, uitgever: bronSleutel(b.site), titel: "titel" in o ? o.titel : null, reden: "reden" in o ? o.reden : null, w: "woorden" in o ? o.woorden : [] };
    });
    const uitgevers = [...new Set(leden.map((l) => l.uitgever))].sort();
    const oordeel = beoordeel(k.kop, k.ai ?? "", leden);
    const cluster = { id: bewaarId(k as Item), kop: k.kop, uitgevers, ...oordeel, leden: leden.map(({ w: _w, ...l }) => l) };
    (uitgevers.length > 1 ? clusters : eenUitgever).push(cluster);
  }
  const opId = (a: Cluster, b: Cluster) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  clusters.sort(opId); eenUitgever.sort(opId);
  return {
    clusters, eenUitgever,
    meting: meetSamenvoegingen(clusters.map((c) => ({ id: c.id, bronnen: c.uitgevers.length, onterecht: c.onterecht }))),
  };
}

/** Doel <1% van de beoordeelde meerbronclusters; alleen gehaald als ook de bovengrens (onbekend = fout) eronder blijft. */
export function doelFout(m: ReturnType<typeof meetSamenvoegingen>): Doel {
  if (m.aandeelOnterecht === null) return "onbekend";
  if (m.aandeelOnterecht >= 0.01) return "niet gehaald";
  return m.bovengrens! < 0.01 ? "gehaald" : "onbekend";
}

/**
 * Overbodig = groepsgrootte − 1, als deel van alle kaarten; doel <2%. Zonder volledige beoordeling is de telling een ondergrens:
 * te hoog is dan bewezen, laag genoeg niet.
 */
export function doelOverbodig(groepen: string[][], noemer: number, volledig: boolean) {
  const overbodig = groepen.reduce((s, g) => s + g.length - 1, 0);
  const aandeel = noemer ? overbodig / noemer : null;
  const doel: Doel = aandeel === null ? "onbekend" : aandeel >= 0.02 ? "niet gehaald" : volledig ? "gehaald" : "onbekend";
  return { overbodig, noemer, aandeel, doel };
}

/** Bekende dubbelgroepen met minstens twee kaarten in de gegeven top. */
export function doelTop(groepen: string[][], top: string[]) {
  const ids = new Set(top);
  const dubbel = groepen.map((g) => g.filter((id) => ids.has(id))).filter((g) => g.length > 1);
  return { dubbel, doel: (!top.length ? "onbekend" : dubbel.length ? "niet gehaald" : "gehaald") as Doel };
}

/** Bronlinks zijn de koppeling tussen een kaart en haar oorspronkelijke leden. */
export function bronlinksVan(i: { bronnen?: unknown }): string[] {
  return Array.isArray(i.bronnen) ? i.bronnen.flatMap((b) => typeof b?.href === "string" && b.href ? [b.href] : []) : [];
}

const beeldenVan = (i: { beeld?: unknown; beelden?: unknown }) => [...(Array.isArray(i.beelden) ? i.beelden : []), i.beeld].filter((b): b is string => typeof b === "string" && !!b);

/** Staat elke bronlink en elk beeld van de invoerkaarten nog op de uitvoerkaart? Zonder invoer in de noemer is het onbekend. */
export function controleerBehoud(paren: { voor: any[]; na: any }[]) {
  const tel = (van: (i: any) => string[]) => {
    let totaal = 0;
    const verdwenen: { id: string; url: string }[] = [];
    for (const { voor, na } of paren) {
      const nu = new Set(van(na));
      for (const url of new Set(voor.flatMap(van))) { totaal++; if (!nu.has(url)) verdwenen.push({ id: bewaarId({ ...na, bronnen: na.bronnen ?? [] }), url }); }
    }
    return { totaal, verdwenen, uitkomst: (!totaal ? "onbekend" : verdwenen.length ? "niet gehaald" : "gehaald") as Doel };
  };
  return { links: tel(bronlinksVan), beelden: tel(beeldenVan) };
}

export function clusterRegels(r: ReturnType<typeof controleerKaarten>, doel: Doel = doelFout(r.meting)): string[] {
  const m = r.meting, pct = (x: number | null) => (x === null ? "onbekend" : `${(x * 100).toFixed(1)}%`);
  const regel = (c: Cluster) => `  ${c.onterecht === null ? "onbekend" : c.onterecht ? "ONTERECHT" : "terecht"}  ${c.id}  [${c.uitgevers.join(", ")}]  ${c.kop}: ${c.reden}`;
  return [
    `Meerbronclusters (2+ uitgevers): ${m.totaal}; terecht ${m.terecht}, onterecht ${m.onterecht}, onbekend ${m.onbekend}`,
    `Fout samengevoegd: ${pct(m.aandeelOnterecht)} van beoordeeld, bovengrens ${pct(m.bovengrens)} (doel <1%: ${doel})`,
    ...r.clusters.map(regel),
    `Groepen van één uitgever (apart, telt niet mee): ${r.eenUitgever.length}`,
    ...r.eenUitgever.map(regel),
  ];
}
