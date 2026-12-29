import { tijdstip } from "./filters";
import { publicatieTijd } from "./vandaag";
import { CAT_LABEL } from "./tabs";
import type { Bron, Item, Video } from "./types";

// Letters die NFD niet ontleedt: beperkte transliteratie zodat "Soren" ook "Søren" vindt (#735).
const LETTERVARIANT: Record<string, string> = { "ø": "o", "ł": "l", "æ": "ae", "œ": "oe", "đ": "d", "ß": "ss" };

// Typografische ligaturen (#1132): NFD laat ze heel, dus expliciet ontleden; NFKD is te breed.
const LIGATUUR: Record<string, string> = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };

// Alleen letters en cijfers omzetten; andere betekenisvolle tekens behouden hun vorm.
// Arabisch-Indische (U+0660) en Perzische (U+06F0) decimale cijfers gaan één-op-één naar 0-9 (#1230).
const gewoneBreedte = (tekst: string) => tekst.replace(/[Ａ-Ｚａ-ｚ０-９]|[٠-٩]|[۰-۹]/g, (teken) => {
  const c = teken.charCodeAt(0);
  return String.fromCharCode(c >= 0xff00 ? c - 0xfee0 : c >= 0x06f0 ? c - 0x06f0 + 48 : c - 0x0660 + 48);
});

// Onzichtbare scheidingstekens (#1203): soft hyphen, zero-width space/(non-)joiner, word joiner en BOM horen niet bij een woordgrens.
const ONZICHTBAAR = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;
// Het Unicode-minteken (U+2212) direct voor een cijfer is een gewoon minteken (#1409).
const zonderOnzichtbaar = (tekst: string) => tekst.replace(ONZICHTBAAR, "").replace(/\u2212(?=\p{N})/gu, "-");

// Negatief getal (#1409): een minteken direct voor een cijfer, zonder letter, cijfer, punt of komma ervoor ("-5" wel, "2024-5" en "corona-5" niet).

// Duizendtal (#1215): 1–3 cijfers en groepen van precies 3, gescheiden door punt, NBSP, smalle NBSP of dunne spatie, met optionele decimaalstaart. Versies (1.2.3) en decimalen (1.5) vallen erbuiten; een gewone spatie telt bewust niet.
const DUIZENDTAL = /(?<!\p{N}|\p{N}[.,])\p{N}{1,3}(?:[.\u00a0\u202f\u2009]\p{N}{3})+(?:,\p{N}+)?(?!\p{N}|[.,]\p{N})/gu;
const duizendtallen = (tekst: string) => tekst.replace(DUIZENDTAL, (getal) => getal.replace(/[^\p{N},]/gu, "").replace(",", "."));

const ELISIE = /^(?:zo['’]n|z['’]n|d['’]r|m['’]n)$/iu;
function apostrofWeg(tekst: string, index: number): boolean {
  const links = tekst.slice(0, index).normalize("NFC").match(/\p{L}+$/u)?.[0] ?? "";
  const rechts = tekst.slice(index + 1).normalize("NFC").match(/^\p{L}+/u)?.[0] ?? "";
  return !!links && !!rechts && !ELISIE.test(links + tekst[index] + rechts);
}
const zonderApostrof = (tekst: string) => tekst.replace(/['’]/gu, (teken, index: number) => apostrofWeg(tekst, index) ? "" : teken);

export function normaliseer(tekst: string): string {
  return zonderApostrof(duizendtallen(gewoneBreedte(zonderOnzichtbaar(tekst))).normalize("NFC")).normalize("NFD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").toLowerCase().replace(/ς/g, "σ").replace(/[ﬀ-ﬆ]/g, (c) => LIGATUUR[c]).replace(/[øłæœđß]/g, (c) => LETTERVARIANT[c])
    .replace(/(?<![\p{L}\p{N}.,])-\p{N}+(?:[.,]\p{N}+)?|\p{N}+(?:\.\p{N}+){2,}|\p{N}+\.\p{N}{3}(?!\p{N})|\p{N}+[.,]\p{N}+|(?<![\p{L}\p{N}])c(?:\+\+|#)(?![\p{L}\p{N}+#])|(?:(?!(?<![\p{L}\p{N}.,])-\p{N})[^\p{L}\p{M}\p{N}])+/gu, (deel) => /^-\p{N}/u.test(deel) ? deel.replace(",", ".") : /^\p{N}/u.test(deel) ? /^(?:\p{N}+\.){2}|^\p{N}+\.\p{N}{3}$/u.test(deel) ? deel.replace(/\./g, " ") : deel.replace(",", ".") : deel === "c++" || deel === "c#" ? deel : " ").trim();
}

// Koppelteken tussen twee letters/cijfers, behalve tussen twee losse tekens ("V-S" blijft geen "VS"): "corona-maatregelen" is dezelfde samenstelling als "coronamaatregelen".
const KOPPEL = /(?<=[\p{L}\p{N}]{2})[-\u2010\u2011](?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])[-\u2010\u2011](?=[\p{L}\p{N}]{2})/gu;

// "N.O.S." wordt ook als "NOS" doorzoekbaar (zowel in de zoekterm als in de tekst).
function afkortingen(tekst: string): string {
  return tekst.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.)+\p{L}\.?(?![\p{L}\p{N}])/gu, (afkorting) => afkorting.replace(/\./g, ""));
}

// Koppelteken in de zoekterm: ook tussen losse tekens ("v-s" blijft een reeks van twee delen).
const TERMKOPPEL = /(?<=[\p{L}\p{N}])[-\u2010\u2011](?=[\p{L}\p{N}])/gu;
const MARKER = "\u0001";
const MIN = "\u0002"; // markeert een minteken van een negatief getal in de zoekterm (#1409)

// Korte aaneengeschreven paren rond & (AT&T, H&M, R&D, Q&A, #1209): ook als "ATT" vindbaar. Spaties ("Rock & Roll") en langere delen ("Tom&Jerry") blijven gescheiden.
const AMPERSAND = /(?<![\p{L}\p{N}])([\p{L}\p{N}]{1,3})&([\p{L}\p{N}]{1,3})(?![\p{L}\p{N}])/gu;

// Woorden van de velden (leeg woord als veldgrens) en welke woorden met een koppelteken aan het volgende vastzitten.
function woordenVan(velden: string[], koppel: RegExp): { woorden: string[]; lijm: boolean[] } {
  const woorden: string[] = [], lijm: boolean[] = [];
  for (const veld of velden) {
    let vorige = false;
    for (const stuk of afkortingen(zonderOnzichtbaar(veld)).normalize("NFC").replace(/[ﬀ-ﬆ]/g, (c) => LIGATUUR[c]).replace(koppel, MARKER).split(MARKER)) {
      const delen = normaliseer(stuk).split(" ").filter(Boolean);
      if (!delen.length) { vorige = false; continue; }
      if (vorige) lijm[lijm.length - 1] = true;
      for (const d of delen) { woorden.push(d); lijm.push(false); }
      vorige = true;
    }
    for (const match of veld.matchAll(AMPERSAND)) { const samen = normaliseer(match[1] + match[2]); if (samen && !samen.includes(" ")) { woorden.push(samen); lijm.push(false); } }
    // Een iOS-versie is ook op het hoofdversienummer vindbaar.
    for (const match of veld.matchAll(/\bios\s+(\p{N}+)\.\p{N}+(?![\p{N}.])/giu)) { woorden.push(match[1]); lijm.push(false); }
    // Een duizendtal blijft ook op zijn delen vindbaar ("500" vindt "2.500", #788).
    for (const match of veld.matchAll(DUIZENDTAL)) for (const d of match[0].split(",")[0].split(/[^\p{N}]/u)) { woorden.push(d); lijm.push(false); }
    woorden.push(""); lijm.push(false);
  }
  return { woorden, lijm };
}

type Zoektekst = { velden: (string | undefined)[]; woorden: string[]; lijm: boolean[] };
const index = new WeakMap<Item, Zoektekst>();

// Alleen de hostnaam van een geldige http(s)-bronlink (#1167): geen pad, query of hash in de index.
function hostVan(href: string | undefined): string | undefined {
  try {
    const u = new URL(href ?? "");
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.replace(/^www\./, "") || undefined : undefined;
  } catch { return undefined; }
}

// Gebruikelijke afkorting van een rubriek (#1304): alleen items uit die rubriek krijgen ze als extra zoekwoord.
const CAT_ALIAS: Record<string, string> = { f1: "F1" };

function zoektekst(item: Item): Zoektekst {
  const velden = [item.kop, item.ai, item.samenvatting, ...(item.punten ?? []), ...(item.bronnen ?? []).flatMap((bron) => [bron.site, hostVan(bron.href)]), CAT_LABEL[item.cat], CAT_ALIAS[item.cat]];
  const bewaard = index.get(item);
  if (bewaard && velden.length === bewaard.velden.length && velden.every((veld, i) => veld === bewaard.velden[i])) return bewaard;
  const resultaat = { velden, ...woordenVan(velden.filter(Boolean) as string[], KOPPEL) };
  index.set(item, resultaat);
  return resultaat;
}

// Exact i.p.v. woordbegin: c++/c# en volledig numerieke termen (2024 vindt geen 20240, 20 geen 2026).
const speciaal = (term: string) => term === "c++" || term === "c#" || /^-?\p{N}+(?:\.\p{N}+)?$/u.test(term);
// Schriften zonder gebruikelijke woordspaties (#1221): een "woord" is daar een hele zin, dus de term mag overal in het woord vallen.
const ZONDER_SPATIES = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}ー\p{M}]+$/u;
// heleWoorden (#1362): het woord moet gelijk zijn aan de term i.p.v. ermee beginnen; schriften zonder spaties blijven overal in het woord passen.
const past = (term: string, woord: string, heleWoorden = false) => speciaal(term) || woord === "c++" || woord === "c#" ? woord === term : ZONDER_SPATIES.test(term) ? woord.includes(term) : heleWoorden ? woord === term : woord.startsWith(term);

// Reeksen [begin, eind] waarop een term past. Aaneengeschreven vorm: één woord, of woorden met koppelteken ("coronamaatregelen" = "corona-maatregelen").
function kandidaten(delen: string[], woorden: string[], lijm: boolean[], heleWoorden = false): [number, number][] {
  const uit: [number, number][] = [];
  const samen = delen.join("");
  for (let i = 0; i < woorden.length; i++) {
    let c = "", m = i;
    for (; m < woorden.length; m++) {
      c += woorden[m];
      if (c.length >= samen.length || !samen.startsWith(c) || speciaal(samen) || !lijm[m]) break;
    }
    if (m < woorden.length && (m === i ? past(samen, woorden[i], heleWoorden) : c.length >= samen.length && (heleWoorden ? c === samen : c.startsWith(samen)))) uit.push([i, m]);
    if (delen.length > 1 && i + delen.length <= woorden.length && delen.every((d, k) => k < delen.length - 1 ? woorden[i + k] === d : past(d, woorden[i + k], heleWoorden))) uit.push([i, i + delen.length - 1]);
  }
  return uit;
}

// Termen met een reeks van meerdere woorden worden doorgeprobeerd (zeldzaam); losse woorden gaan door een bipartiete koppeling (Kuhn), zodat de uitkomst niet van de termvolgorde afhangt.
function alleTermenPassen(kand: [number, number][][], aantal: number): boolean {
  const bezet = new Array<boolean>(aantal).fill(false);
  const los = (termen: number[]): boolean => {
    const eigenaar: number[] = new Array(aantal).fill(-1);
    const plaats = (t: number, gezien: boolean[]): boolean => {
      for (const [w] of kand[t]) {
        if (gezien[w] || bezet[w]) continue;
        gezien[w] = true;
        if (eigenaar[w] < 0 || plaats(eigenaar[w], gezien)) { eigenaar[w] = t; return true; }
      }
      return false;
    };
    return termen.every((t) => plaats(t, []));
  };
  const kies = (t: number, uitgesteld: number[]): boolean => {
    if (t === kand.length) return los(uitgesteld);
    const enkel = kand[t].filter(([b, e]) => b === e);
    const meer = kand[t].filter(([b, e]) => b !== e);
    for (const [b, e] of meer) {
      let vrij = true;
      for (let w = b; w <= e; w++) if (bezet[w]) vrij = false;
      if (!vrij) continue;
      for (let w = b; w <= e; w++) bezet[w] = true;
      const goed = kies(t + 1, uitgesteld);
      for (let w = b; w <= e; w++) bezet[w] = false;
      if (goed) return true;
    }
    return enkel.length > 0 && kies(t + 1, [...uitgesteld, t]);
  };
  return kies(0, []);
}

// Grens op de te verwerken zoektekst (#1051): een geplakte tekst van megabytes mag de hoofdthread niet vastzetten.
export const MAX_ZOEKTEKENS = 200;
export function begrensZoekterm(tekst: string): string {
  if (tekst.length <= MAX_ZOEKTEKENS) return tekst;
  const laatste = tekst.charCodeAt(MAX_ZOEKTEKENS - 1);
  // Splits geen surrogaatpaar: een los hoog surrogaat aan het eind valt weg.
  return tekst.slice(0, laatste >= 0xd800 && laatste <= 0xdbff ? MAX_ZOEKTEKENS - 1 : MAX_ZOEKTEKENS);
}

// Uitsluitterm (#1166): een minteken aan het begin of na witruimte, direct gevolgd door een letter (een cijfer is een negatief getal, #1409). "v-s" en een los "-" tellen niet.
const UITSLUIT = /(?<![^\s])-(?=\p{L})([^\s"“”„]+)/gu;
function splitsUitsluiting(query: string): { plus: string; min: string[][] } {
  const min: string[][] = [];
  const plus = query.replace(UITSLUIT, (_, term) => { min.push(...termenVan(term)); return " "; });
  return { plus, min };
}

function termenVan(query: string): string[][] {
  // Alleen gekoppelde woorddelen vormen een reeks; andere leestekens scheiden zoekwoorden.
  const termen: string[][] = [];
  // Woordgroepen tussen aanhalingstekens (#634): één term met meerdere delen, dus aaneengesloten in één veld. Een ongesloten teken blijft scheidingsteken.
  const rest = query.replace(/"([^"]*)"|“([^”]*)”|„([^“”"]*)[“”"]/gu, (_, a, b, c) => {
    const delen = normaliseer(a ?? b ?? c).split(" ").filter(Boolean);
    if (delen.length) termen.push(delen);
    return " ";
  });
  // Het stuurteken \u0001 is bewust de markering voor termkoppeltekens (#811).
  // eslint-disable-next-line no-control-regex
  for (const token of zonderApostrof(afkortingen(duizendtallen(rest.replace(AMPERSAND, "$1$2"))).normalize("NFC")).replace(/(?<![\p{L}\p{N}.,])-(?=\p{N})/gu, "\u0002").replace(TERMKOPPEL, MARKER).split(/[^\p{L}\p{M}\p{N}+#\u0001\u0002.,]+|(?<!\p{N})[.,]|[.,](?!\p{N})/u)) {
    const delen = token.split(MARKER).flatMap((stuk) => normaliseer(stuk.split(MIN).join("-")).split(" ").filter(Boolean));
    if (token.includes(MARKER) && delen.length > 1) termen.push(delen); else for (const d of delen) termen.push([d]);
  }
  return termen;
}

export type Zoekmodus = "alle" | "of";

// BOM is een onzichtbaar zoekteken, ook al beschouwt trim het als witruimte.
export const heeftZoekinvoer = (query: string): boolean => /[^\s]|\ufeff/u.test(query);

export function zoekItems<T extends Item>(items: T[], query: string, modusOfKoppen: Zoekmodus | boolean = "alle", alleenKoppen = false, heleWoorden = false): T[] {
  const modus = typeof modusOfKoppen === "boolean" ? "alle" : modusOfKoppen;
  if (typeof modusOfKoppen === "boolean") alleenKoppen = modusOfKoppen;
  const invoer = begrensZoekterm(query);
  query = zonderOnzichtbaar(invoer);
  const kloktijd = query.trim();
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(kloktijd)) return items.filter((item) => item.tijd === kloktijd);
  const { plus, min } = splitsUitsluiting(query);
  const termen = termenVan(plus);
  if (!termen.length && !min.length) return heeftZoekinvoer(invoer) ? [] : items;
  return items.filter((item) => {
    const { woorden, lijm } = zoektekst(alleenKoppen ? alleenKop(item) : item);
    // Een uitsluitterm die op een woordbegin past laat het item afvallen.
    if (min.some((delen) => kandidaten(delen, woorden, lijm, heleWoorden).length)) return false;
    // Woordbegin: elke term moet op een eigen woord (of eigen reeks) vallen ("mark markt" vraagt twee woorden).
    const kand = termen.map((delen) => kandidaten(delen, woorden, lijm, heleWoorden));
    return modus === "of" && kand.length ? kand.some((k) => k.length > 0) : kand.every((k) => k.length) && alleTermenPassen(kand, woorden.length);
  });
}

// Video's gebruiken dezelfde velden en zoekregels als nieuws; de originele spelersdata blijft behouden.
export function zoekVideos(videos: Video[], query: string, modus: Zoekmodus = "alle", alleenKoppen = false, heleWoorden = false): Video[] {
  const kaarten = videos.map((video) => ({ video, kop: video.titel, ai: video.ai, samenvatting: video.groep || "", cat: "" as Item["cat"], punten: [], tijd: video.tijd, bronnen: [{ site: video.bron, href: video.href }] }));
  return zoekItems(kaarten, query, modus, alleenKoppen, heleWoorden).map((item) => item.video);
}

// Eén invoeging, weglating, vervanging of verwisseling van aangrenzende letters.
function kleineTikfout(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// Alleen eenvoudige zoekopdrachten corrigeren; speciale zoeksyntaxis blijft ongemoeid.
export function zoeksuggesties(items: Item[], query: string, alleenKoppen = false, modus: Zoekmodus = "alle", heleWoorden = false): string[] {
  if (query.length > 80 || !/^[\p{L}\p{M}\s]+$/u.test(query)) return [];
  const delen = query.trim().split(/\s+/u);
  if (delen.length > 5) return [];
  const termen = delen.map(normaliseer);
  if (!termen.some((term) => term.length >= 5 && term.length <= 40)) return [];
  const suggesties = new Set<string>();
  // Begrens ook het werk bij uitzonderlijk veel of lange koppen.
  for (const item of items.slice(0, 1000)) {
    for (const woord of item.kop.slice(0, 300).match(/[\p{L}\p{M}]+/gu) ?? []) {
      const kandidaat = normaliseer(woord);
      if (kandidaat.length > 40) continue;
      for (let i = 0; i < termen.length; i++) {
        if (termen[i].length < 5 || termen[i].length > 40 || !kleineTikfout(termen[i], kandidaat)) continue;
        const voorstel = delen.map((deel, n) => n === i ? woord : deel).join(" ");
        if (zoekItems([item], voorstel, modus, alleenKoppen, heleWoorden).length) suggesties.add(voorstel);
        if (suggesties.size === 3) return [...suggesties];
      }
    }
  }
  return [...suggesties];
}

// Alleen-kop-kopie per item, zodat de bestaande matching ook op de kop apart werkt (#1010).
const kopKopie = new WeakMap<Item, Item>();
const alleenKop = (item: Item): Item => {
  let k = kopKopie.get(item);
  if (!k || k.kop !== item.kop) { k = { kop: item.kop } as Item; kopKopie.set(item, k); }
  return k;
};

// Koptreffers vóór treffers alleen in de tekst; binnen elke groep blijft de volgorde van de invoer (stabiel).
export function rangschikKoptreffers(items: Item[], query: string, modus: Zoekmodus = "alle", heleWoorden = false): Item[] {
  if (!query.trim() || items.length < 2) return items;
  const kop = new Set(zoekItems(items.map(alleenKop), query, modus, false, heleWoorden));
  const voor: Item[] = [], rest: Item[] = [];
  for (const item of items) (kop.has(alleenKop(item)) ? voor : rest).push(item);
  return voor.length && rest.length ? [...voor, ...rest] : items;
}

// Relevantie, dan recentheid (#1629): alle termen in de kop, dan een deel in de kop, dan de rest; binnen elke groep nieuwste eerst.
export function rangschikZoek(items: Item[], query: string, modus: Zoekmodus = "alle", heleWoorden = false, gegenereerd?: string): Item[] {
  if (items.length < 2) return items;
  const nu = Date.now();
  const gen = Date.parse(gegenereerd || "") || nu;
  const recent = items.map((item) => ({
    item,
    tijd: (item.t ? publicatieTijd(item.t, nu) : null) ?? tijdstip(item.tijd, gen) ?? 0,
  })).sort((a, b) => b.tijd - a.tijd).map(({ item }) => item);
  return rangschikKoptreffers(rangschikKoptreffers(recent, query, "of", heleWoorden), query, modus, heleWoorden);
}

export function resultaatTekst(aantal: number): string {
  return `${aantal} ${aantal === 1 ? "resultaat" : "resultaten"}`;
}

// Zoekscope (#613): binnen welke rubriek en filters wordt gezocht, en hoeveel treffers de filters verbergen.
export function scopeTekst(s: { rubriek: string; zonderPolitiek?: boolean; tijd: string; bronnenUit: number; bron?: string }): string {
  return ["Zoekt in " + s.rubriek + (s.zonderPolitiek ? " (zonder Politiek)" : ""), s.tijd, ...(s.bronnenUit ? [`${s.bronnenUit} ${s.bronnenUit === 1 ? "bron" : "bronnen"} uit`] : []), ...(s.bron ? [`alleen bron ${s.bron}`] : [])].join(" · ");
}

// Bronkeuze (#1364): alleen de bronvelden van een bericht tellen, nooit tekst in de kop. `items[].bronnen` bevat al alleen ingeschakelde bronnen; `sleutel` geeft aliassen dezelfde sleutel (sourceKey).
export type BronSleutel = (item: Item, bron: Bron) => string;
export type BronOptie = { sleutel: string; label: string; aantal: number };
export function bronOpties(items: Item[], sleutel: BronSleutel): BronOptie[] {
  const opties = new Map<string, BronOptie>();
  for (const item of items) {
    for (const k of new Set((item.bronnen ?? []).map((b) => sleutel(item, b)))) {
      const bron = (item.bronnen ?? []).find((b) => sleutel(item, b) === k)!;
      const o = opties.get(k);
      if (o) o.aantal++; else opties.set(k, { sleutel: k, label: bron.site || k, aantal: 1 });
    }
  }
  return [...opties.values()].sort((a, b) => a.label.localeCompare(b.label, "nl"));
}
export function filterOpBron(items: Item[], keuze: string, sleutel: BronSleutel): Item[] {
  return keuze ? items.filter((item) => (item.bronnen ?? []).some((b) => sleutel(item, b) === keuze)) : items;
}
// Bewaar de oorspronkelijke tekstposities bij accentongevoelig vergelijken.
export function markeerDelen(tekst: string, query: string, heleWoorden = false): { tekst: string; markeer: boolean }[] {
  const plus = splitsUitsluiting(begrensZoekterm(query)).plus;
  // Zoekopdracht "AT&T" markeert zowel "ATT" als "AT&T" in de tekst.
  const paren = [...plus.matchAll(AMPERSAND)].map((m) => normaliseer(m[1]) + "&" + normaliseer(m[2]));
  const woorden = [...normaliseer(plus.replace(AMPERSAND, "$1$2")).split(" ").filter(Boolean), ...paren];
  const posities: { begin: number; eind: number }[] = [];
  let vlak = "", offset = 0;
  // Scheidingstekens van duizendtallen overslaan, zodat "1000" de zichtbare "1.000" markeert.
  const scheiding = new Set<number>();
  for (const m of tekst.matchAll(DUIZENDTAL)) {
    const komma = m[0].indexOf(",");
    for (let j = 0; j < (komma < 0 ? m[0].length : komma); j++) if (!/\p{N}/u.test(m[0][j])) scheiding.add(m.index! + j);
  }
  for (const teken of tekst) {
    const begin = offset;
    offset += teken.length;
    if (/[’']/u.test(teken) && apostrofWeg(tekst, begin)) continue;
    if (scheiding.has(begin)) { posities[posities.length - 1].eind = offset; continue; }
    const genormaliseerd = gewoneBreedte(zonderOnzichtbaar(teken)).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ").replace(",", ".").replace("\u2212", "-").replace(/[ﬀ-ﬆ]/g, (c) => LIGATUUR[c]).replace(/[øłæœđß]/g, (c) => LETTERVARIANT[c]);
    if (!genormaliseerd && posities.length) posities[posities.length - 1].eind = offset;
    for (const letter of genormaliseerd) {
      vlak += letter;
      for (let i = 0; i < letter.length; i++) posities.push({ begin, eind: offset });
    }
  }
  const bereiken: { begin: number; eind: number }[] = [];
  for (const woord of woorden) {
    let vanaf = 0, index: number;
    while ((index = vlak.indexOf(woord, vanaf)) !== -1) {
      const numeriek = /^-?\p{N}+(?:\.\p{N}+)?$/u.test(woord);
      // Een positief getal markeert nooit het getal achter een minteken (#1409).
      const negatief = numeriek && woord[0] !== "-" && vlak[index - 1] === "-" && !/[\p{L}\p{N}.,]/u.test(vlak[index - 2] ?? "");
      const getal = !numeriek || negatief ? "" : woord[0] === "-" ? vlak.slice(index).match(/^-[\p{N}.,]*/u)![0] : vlak.slice(0, index).match(/[\p{N}.,]*$/u)![0] + vlak.slice(index).match(/^[\p{N}.,]*/u)![0];
      // heleWoorden (#1362): ook het teken na de treffer mag niet bij het woord horen (zoals `past`).
      const eindOk = !heleWoorden || ZONDER_SPATIES.test(woord) || !/^[\p{L}\p{M}\p{N}+#]/u.test(vlak.slice(index + woord.length));
      if ((index === 0 || ZONDER_SPATIES.test(woord) || !/[\p{L}\p{M}\p{N}]$/u.test(vlak.slice(0, index))) && eindOk && (!numeriek || normaliseer(getal).split(" ").includes(woord) || (/\bios\s+$/u.test(vlak.slice(0, index)) && new RegExp(`^${woord}\\.\\p{N}+$`, "u").test(getal)))) {
        bereiken.push({ begin: posities[index].begin, eind: posities[index + woord.length - 1].eind });
      }
      vanaf = index + 1;
    }
  }
  bereiken.sort((a, b) => a.begin - b.begin || a.eind - b.eind);
  const delen: { tekst: string; markeer: boolean }[] = [];
  let eind = 0;
  for (let i = 0; i < bereiken.length; i++) {
    const bereik = bereiken[i];
    while (i + 1 < bereiken.length && bereiken[i + 1].begin <= bereik.eind) bereik.eind = Math.max(bereik.eind, bereiken[++i].eind);
    if (bereik.begin > eind) delen.push({ tekst: tekst.slice(eind, bereik.begin), markeer: false });
    delen.push({ tekst: tekst.slice(bereik.begin, bereik.eind), markeer: true });
    eind = bereik.eind;
  }
  if (eind < tekst.length) delen.push({ tekst: tekst.slice(eind), markeer: false });
  return delen;
}

export type ZoekFragment = { label: string; delen: { tekst: string; markeer: boolean }[] };

// Venster rond de eerste treffer, op woordgrenzen met "…" aan de afgekapte kanten.
function venster(tekst: string, delen: { tekst: string; markeer: boolean }[], breedte: number): { tekst: string; markeer: boolean }[] {
  let pos = 0;
  const eerste = delen.findIndex((d) => d.markeer);
  for (let i = 0; i < eerste; i++) pos += delen[i].tekst.length;
  if (tekst.length <= breedte) return delen;
  let begin = Math.max(0, pos - Math.floor(breedte / 3)), eind = Math.min(tekst.length, begin + breedte);
  begin = Math.max(0, Math.min(begin, eind - breedte));
  if (begin > 0) { const sp = tekst.indexOf(" ", begin); if (sp !== -1 && sp < pos) begin = sp + 1; }
  if (eind < tekst.length) { const sp = tekst.lastIndexOf(" ", eind); if (sp > pos) eind = sp; }
  const uit: { tekst: string; markeer: boolean }[] = [];
  let van = 0;
  for (const d of delen) {
    const a = Math.max(van, begin), b = Math.min(van + d.tekst.length, eind);
    if (b > a) uit.push({ tekst: tekst.slice(a, b), markeer: d.markeer });
    van += d.tekst.length;
  }
  if (begin > 0 && uit.length) uit[0] = { ...uit[0], tekst: "…" + uit[0].tekst };
  if (eind < tekst.length && uit.length) uit[uit.length - 1] = { ...uit[uit.length - 1], tekst: uit[uit.length - 1].tekst + "…" };
  return uit;
}

// Waar de treffer staat als de kaart die tekst niet toont (#1313). `zichtbaar`: teksten die de kaart al toont en markeert; heeft een daarvan een treffer, dan is een fragment overbodig.
export function zoekFragment(item: Item, query: string, zichtbaar: (string | undefined)[] = [item.kop, item.ai || item.samenvatting], breedte = 120, heleWoorden = false): ZoekFragment | null {
  if (!query.trim()) return null;
  if (zichtbaar.some((t) => t && markeerDelen(t, query, heleWoorden).some((d) => d.markeer))) return null;
  const kandidaten: [string, string | undefined][] = [["Samenvatting", item.samenvatting], ["Samenvatting", item.ai], ...(item.punten ?? []).map((p): [string, string] => ["Punt", p]), ...(item.bronnen ?? []).map((b): [string, string | undefined] => ["Bron", b.site])];
  for (const [label, tekst] of kandidaten) {
    if (!tekst) continue;
    const delen = markeerDelen(tekst, query, heleWoorden);
    if (delen.some((d) => d.markeer)) return { label, delen: venster(tekst, delen, breedte) };
  }
  return null;
}

export function leesZoekterm(zoek: string): string {
  return begrensZoekterm(new URLSearchParams(zoek).get("q") ?? "");
}

export function schrijfZoekterm(url: string, term: string): string {
  const u = new URL(url);
  if (term) u.searchParams.set("q", term);
  else u.searchParams.delete("q");
  return u.pathname + u.search + u.hash;
}
