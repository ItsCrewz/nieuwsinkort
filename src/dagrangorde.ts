import { getDomain, getDomainWithoutSuffix } from "tldts";
import feeds from "../scripts/pipeline/feeds.json";
import { aparteUrl } from "./aparte-kaart";
import { bewaarId } from "./bewaard";
import type { DagKaart } from "./dagontdubbel";
import { officieelDocument } from "./officieel-document";
import { openUrl } from "./open-kaart";
import { hostVan, primairVan } from "./primaire-bronnen";
import { heeftNlAnker } from "./regio-woorden";
import { ruisredenen, type RuisKaart } from "./ruis";
import type { Item } from "./types";
import { bronSleutel } from "./uitgever";
import { veiligeUrl } from "./url";
import { vanVandaag } from "./vandaag";
import { ontdubbelVerhalen } from "./verhaaldubbel";

// Offline vergelijking van dagrangordes (#1624, #1469 stap 9). Deze module verandert niets aan Home of de API.

type RangBron = NonNullable<RuisKaart["bronnen"]>[number] & { site: string; href: string };
export type RangKaart = RuisKaart & Pick<DagKaart, "feitContext" | "dagDelen"> & {
  id?: string; kop: string; officieel?: boolean; bijgewerkt?: string;
  bronnen?: RangBron[];
};

/** Vaste gewichten. Samen 1. Populariteit (klikken, weergaven) telt bewust niet mee. */
export const GEWICHTEN = { belang: 0.35, impactNederland: 0.15, bevestiging: 0.3, actualiteit: 0.2 } as const;
export const MAX_KAARTEN = 15;
export const MIN_KAARTEN = 10;
export const MAX_WOORDEN = 1150;

const gedeeldePlatforms = new Set(["youtube.com", "feedburner.com", "githubusercontent.com", "npo.nl"]);
const platformUitgevers = new Map([
  ["PowNews (YouTube)", "powned.tv"],
  ["Omroep PowNed (YouTube)", "powned.tv"],
  ["RTL Boulevard (YouTube)", "rtl.nl"],
  ["Rijksoverheid (YouTube)", "rijksoverheid.nl"],
  ["Haarlem105 (YouTube)", "haarlem105.nl"],
]);

// Alleen de offline score gebruikt deze index. Oude bronlabels kunnen de domeinnaam zonder extensie zijn.
const uitgeverPerFeed = new Map<string, string>();
const uitgeversDomeinen = new Set<string>();
const domeinenPerAlias = new Map<string, Set<string>>();
for (const { naam, url, werkt } of feeds) {
  if (!werkt) continue;
  const domein = getDomain(url);
  if (!domein) continue;
  if (gedeeldePlatforms.has(domein)) {
    uitgeverPerFeed.set(bronSleutel(naam), platformUitgevers.get(naam) ?? url);
    continue;
  }
  uitgeverPerFeed.set(bronSleutel(naam), domein);
  uitgeversDomeinen.add(domein);
  const alias = getDomainWithoutSuffix(domein);
  if (!alias) continue;
  const domeinen = domeinenPerAlias.get(alias) ?? new Set<string>();
  domeinen.add(domein);
  domeinenPerAlias.set(alias, domeinen);
}
for (const [alias, domeinen] of domeinenPerAlias) {
  if (domeinen.size === 1 && !uitgeverPerFeed.has(alias)) uitgeverPerFeed.set(alias, [...domeinen][0]);
}

/** Gebruik voor doorverwijzende Hacker News-feeds het uitgeversdomein van het artikel. */
function bevestigingsUitgever({ site, href }: RangBron) {
  const sleutel = bronSleutel(site);
  const uitgever = uitgeverPerFeed.get(sleutel);
  if (uitgever && uitgever !== "hnrss.org") return uitgever;
  const domein = getDomain(href);
  return domein && uitgeversDomeinen.has(domein) ? domein : uitgever ?? sleutel;
}
const BELANG: Record<string, number> = {
  nl: 1, politiek: 1, buitenland: 0.7, haarlem: 0.6, tech: 0.5,
  sport: 0.4, voetbal: 0.4, auto: 0.3, showbizz: 0.2,
};
const NL_CONTEXT = /\b(?:rijksoverheid|cbs|rivm|belastingdienst)\b/iu;
const primaireDomeinen = [...new Set(feeds.filter((feed) => feed.werkt && feed.primair)
  .map(({ url }) => primairVan(url)?.domein ?? hostVan(url).replace(/^www\./, "")))];
const GEVOLG = /€\s*\d|\b\d+(?:[.,]\d+)?\s*(?:%|(?:procent|euro|miljoen|miljard|inwoners|huishoudens|reizigers|woningen)\b)|\b(?:stroomuitval|stroomstoring(?:en)?|treinuitval|overstroming(?:en)?|code (?:geel|oranje|rood)|hittealarm|(?:nieuwe|strengere) (?:regels|maatregelen)|gaat in|treedt in werking|wordt (?:verplicht|verboden|afgesloten|gesloten)|rijden geen treinen)\b/iu;

const tekst = (w: unknown) => typeof w === "string" ? w : "";
const vergelijkId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function geldigeBronnen(i: RangKaart): RangBron[] {
  const perHref = new Map<string, RangBron>();
  for (const bron of Array.isArray(i.bronnen) ? i.bronnen : []) {
    if (typeof bron?.site !== "string" || typeof bron.href !== "string") continue;
    const href = veiligeUrl(bron.href);
    if (!href) continue;
    const bestaand = perHref.get(href);
    if (!bestaand || bron.site < bestaand.site) perHref.set(href, { ...bron, href });
  }
  return [...perHref.values()];
}
const kaartId = (i: RangKaart, bronnen: RangBron[]) => bewaarId({ ...i, bronnen } as Item);
const inhoudSleutel = (i: RangKaart) => JSON.stringify([
  i.kop, i.ai, i.samenvatting, i.t, i.cat, i.bijgewerkt, i.feitContext,
  i.dagDelen?.map((deel) => [deel.kop, deel.ai, deel.samenvatting, deel.t, deel.feitContext]),
]);
export const woordenVan = (i: { kop?: string; ai?: string; samenvatting?: string }) =>
  `${tekst(i.kop)} ${tekst(i.ai)} ${tekst(i.samenvatting)}`.trim().split(/\s+/u).filter(Boolean).length;

// Zonder inhoudelijke herkeuring mag alleen een letterlijke zinsherhaling vervallen.
const zinnenVan = (veld: unknown) => tekst(veld).trim().replace(/\s+/gu, " ").split(/(?<=[.!?]) /u).filter(Boolean);
function tekstZonderHerhaling(i: RangKaart) {
  return JSON.stringify([i.kop, i.ai, i.samenvatting].map((veld) =>
    zinnenVan(veld).filter((zin, n, zinnen) => n === 0 || zin !== zinnen[n - 1])));
}

type Aanvulling = { tekstId: string; tekst: string };
const kaartZinnen = (i: RangKaart) => [i.kop, i.ai, i.samenvatting].flatMap(zinnenVan);
const VOORWAARDE = /\b(?:alleen|uitsluitend|enkel|tenzij|mits|uitgezonderd|voorwaarde dat|(?:komt|komen) in aanmerking als|geldt als)\b/iu;
const HERROEPING = /\b(?:ingetrokken|(?:trek|trekt|trekken)\b[^.!?]*\bin|(?:komt|komen) te vervallen|vervalt|vervallen|geschrapt|opgeheven|verruimd|aangescherpt|niet meer|niet langer|geen voorwaarden? meer|gewijzigde voorwaarden?|nieuwe voorwaarden?)\b/iu;
const LEEFTIJD = /\b\d{1,3}(?:\s+jaar\b|\s*[-–]\s*jarig(?:e|en)?\b)/iu;

function weggelatenZinnen(nieuwste: RangKaart, vorige: RangKaart) {
  const oud = kaartZinnen(vorige);
  const nieuw = kaartZinnen(nieuwste);
  let gevonden = 0;
  for (const zin of oud) {
    if (zin === nieuw[gevonden]) gevonden++;
  }
  const behouden = new Set(nieuw);
  const weggelaten = [...new Set(oud.filter((zin) => !behouden.has(zin)))];
  if (gevonden === nieuw.length) return weggelaten;
  // Een herschreven artikel kan een oude maatregel of voorwaarde vervangen.
  const oudeZinnen = new Set(oud);
  const wijzigingen = nieuw.filter((zin) => !oudeZinnen.has(zin));
  if (wijzigingen.some((zin) => VOORWAARDE.test(zin) || HERROEPING.test(zin))) return [];
  // Een nieuw genoemde leeftijdsgroep kan een oude leeftijdsgrens vervangen.
  const leeftijdGewijzigd = wijzigingen.some((zin) => LEEFTIJD.test(zin));
  return weggelaten.filter((zin) => VOORWAARDE.test(zin) && !(leeftijdGewijzigd && LEEFTIJD.test(zin)));
}

export type Score = {
  id: string; score: number;
  delen: { belang: number; impactNederland: number; bevestiging: number; actualiteit: number };
  uitgevers: number; officieel: boolean; ontbrekend: string[]; uitleg: string[];
};

/** Vaste score per gebeurtenis, met uitleg per onderdeel en ontbrekende signalen. */
export function scoor(i: RangKaart, nu: number, aanvullingen: Aanvulling[] = []): Score {
  const ontbrekend: string[] = [], uitleg: string[] = [];
  const cat = tekst(i.cat);
  let belang: number;
  if (cat && Object.prototype.hasOwnProperty.call(BELANG, cat)) belang = BELANG[cat];
  else { belang = 0.5; ontbrekend.push(cat ? `rubriek ${cat} zonder vast belang` : "rubriek"); }
  uitleg.push(`belang ${belang} (${cat || "geen rubriek"})`);

  const bronnen = geldigeBronnen(i);
  const zinnen = [...kaartZinnen(i), ...aanvullingen.flatMap((deel) => zinnenVan(deel.tekst))];
  const nlZinnen = zinnen.filter((zin) => NL_CONTEXT.test(zin) || heeftNlAnker(zin));
  const concreet = nlZinnen.some((zin) => GEVOLG.test(zin));
  const impactNederland = concreet ? 1 : nlZinnen.length ? 0.7 : 0.3;
  uitleg.push(`impact Nederland ${impactNederland} (${concreet ? "Nederlandse aanduiding en concreet gevolg in dezelfde zin" : nlZinnen.length ? "Nederlandse aanduiding zonder concreet gevolg in dezelfde zin" : "geen Nederlandse aanduiding herkend"})`);

  // Extra links van dezelfde uitgever tellen niet als extra bevestiging.
  const uitgevers = new Set(bronnen.map(bevestigingsUitgever).filter(Boolean)).size;
  const officieel = i.officieel === true || bronnen.some(({ href }) => {
    const host = hostVan(href);
    return primaireDomeinen.some((domein) => host === domein || host.endsWith("." + domein));
  });
  if (!bronnen.length) ontbrekend.push("bronnen");
  let bevestiging = uitgevers >= 3 ? 1 : uitgevers === 2 ? 0.7 : uitgevers === 1 ? 0.3 : 0;
  // Belangrijk nieuws uit één officiële bron wordt niet lager gewaardeerd dan twee uitgevers.
  if (officieel && uitgevers <= 1) bevestiging = Math.max(bevestiging, 0.7);
  uitleg.push(`bevestiging ${bevestiging} (${uitgevers} uitgever${uitgevers === 1 ? "" : "s"}${officieel ? ", officiële bron" : ""})`);

  let actualiteit: number;
  if (typeof i.t === "number" && Number.isFinite(i.t)) {
    const uren = Math.max(0, (nu - i.t) / 3600e3);
    actualiteit = Math.max(0, 1 - uren / 24);
    if (tekst(i.bijgewerkt)) { actualiteit = Math.min(1, actualiteit + 0.1); uitleg.push(`bijgewerkt om ${i.bijgewerkt}`); }
  } else { actualiteit = 0; ontbrekend.push("tijd"); }
  uitleg.push(`actualiteit ${Math.round(actualiteit * 1000) / 1000}`);

  const delen = { belang, impactNederland, bevestiging, actualiteit };
  const score = Math.round((delen.belang * GEWICHTEN.belang + delen.impactNederland * GEWICHTEN.impactNederland +
    delen.bevestiging * GEWICHTEN.bevestiging + delen.actualiteit * GEWICHTEN.actualiteit) * 1e6) / 1e6;
  return { id: kaartId(i, bronnen), score, delen, uitgevers, officieel, ontbrekend, uitleg };
}

type Kandidaat = { tijd: number; score: Score; woorden: number; kortste: { id: string; woorden: number }; aanvullingen: Aanvulling[] };

function bijwerkMinuut(waarde: unknown) {
  const markering = tekst(waarde).trim();
  const tijd = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/u.exec(markering);
  if (tijd) return Number(tijd[1]) * 60 + Number(tijd[2]);
  return markering ? -1 : -2;
}

function vergelijkVersietijd(a: { t: number; bijgewerkt?: string }, b: { t: number; bijgewerkt?: string }) {
  return a.t - b.t || bijwerkMinuut(a.bijgewerkt) - bijwerkMinuut(b.bijgewerkt);
}

function kandidaten<T extends RangKaart>(items: T[], nu: number, groepen: string[][]) {
  const geschikt = items.filter((i): i is T & { t: number } => i && typeof i.t === "number" && vanVandaag(i.t, nu))
    .map((i) => ({ ...i, bronnen: geldigeBronnen(i) }))
    .filter((i) => ruisredenen(i).length === 0)
    .map((i) => ({ ...i, id: kaartId(i, i.bronnen) }))
    .sort((a, b) => vergelijkId(a.id, b.id) || vergelijkId(inhoudSleutel(a), inhoudSleutel(b)));
  // Verbind de werkelijke leden, ook als de ontdubbeling hun ID of bronlinks niet bewaart.
  const wortels = new Map(geschikt.map((i) => [i.id, i.id]));
  const wortelVan = (id: string) => {
    let ouder = wortels.get(id)!;
    while (ouder !== id) {
      const grootouder = wortels.get(ouder)!;
      wortels.set(id, grootouder);
      id = grootouder;
      ouder = wortels.get(id)!;
    }
    return id;
  };
  const verbind = (ids: string[]) => {
    if (!ids.length) return;
    let wortel = wortelVan(ids[0]);
    for (const id of ids.slice(1)) {
      const andere = wortelVan(id);
      if (andere < wortel) {
        wortels.set(wortel, andere);
        wortel = andere;
      } else wortels.set(andere, wortel);
    }
  };
  // Home kan ook een bekend groepslid tonen dat voor de score afvalt.
  for (const groep of groepen) {
    if (!Array.isArray(groep)) continue;
    const ids = groep.filter((id) => typeof id === "string" && id);
    for (const id of ids) {
      if (!wortels.has(id)) wortels.set(id, id);
    }
    verbind(ids);
  }
  // Geef de productie-ontdubbeling bij één herkenbaar document-ID alleen die documentlink.
  const voorOntdubbeling = geschikt.map((i) => {
    const bronnen = i.bronnen.filter((b) => aparteUrl(b.href) || openUrl(b.href));
    const documenten = new Map<string, (typeof bronnen)[number]>();
    for (const bron of bronnen) {
      const id = officieelDocument(bron.href, true);
      if (id) documenten.set(id, bron);
    }
    if (documenten.size === 1) return { ...i, bronnen: [...documenten.values()] };
    const document = officieelDocument(bronnen[0]?.href);
    return { ...i, bronnen: document && bronnen.every((b) => officieelDocument(b.href) === document) ? bronnen.slice(0, 1) : bronnen };
  });
  ontdubbelVerhalen(voorOntdubbeling, undefined, (leden) => verbind(leden.map((i) => i.id)));

  const perGroep = new Map<string, typeof geschikt>();
  for (const item of geschikt) {
    const wortel = wortelVan(item.id);
    const leden = perGroep.get(wortel);
    if (leden) leden.push(item);
    else perGroep.set(wortel, [item]);
  }
  const kaarten: Kandidaat[] = [...perGroep.values()].map((leden) => {
    // Bij gelijke publicatietijd beslist eerst de bijwerktijd en dan de vaste kaartvolgorde.
    const item = leden.reduce((beste, lid) => vergelijkVersietijd(lid, beste) > 0 ? lid : beste);
    const links = new Set(item.bronnen.map(({ href }) => href));
    // Vergelijk alleen de direct voorafgaande versie van hetzelfde artikel.
    let vorige: (typeof leden)[number] | undefined;
    for (const lid of leden) {
      if (vergelijkVersietijd(lid, item) >= 0 || (vorige && vergelijkVersietijd(lid, vorige) <= 0)) continue;
      if (lid.id === item.id || lid.bronnen.some(({ href }) => links.has(href))) vorige = lid;
    }
    const weggelaten = vorige ? weggelatenZinnen(item, vorige) : [];
    const aanvullingen = vorige && weggelaten.length ? [{ tekstId: vorige.id, tekst: weggelaten.join(" ") }] : [];
    const extraWoorden = aanvullingen.reduce((som, deel) => som + woordenVan({ samenvatting: deel.tekst }), 0);
    const woorden = woordenVan(item) + extraWoorden;
    const inhoud = tekstZonderHerhaling(item);
    // Bij even lange teksten wint het eerste lid in de vaste kaartvolgorde.
    let kortste = { id: item.id, woorden };
    for (const lid of leden) {
      const aantal = woordenVan(lid) + extraWoorden;
      if (aantal < kortste.woorden && tekstZonderHerhaling(lid) === inhoud) kortste = { id: lid.id, woorden: aantal };
    }
    const score = scoor({
      ...item,
      bronnen: leden.flatMap((i) => i.bronnen), officieel: leden.some((i) => i.officieel === true),
    }, nu, aanvullingen);
    return { tijd: item.t, score, woorden, kortste, aanvullingen };
  });
  const groepssleutels = new Map([...wortels.keys()].map((id) => [id, wortelVan(id)]));
  return { kaarten, groepssleutels };
}

function minimumWoorden(aantallen: number[]) {
  // Per restlijst het kleinste aantal woorden waarmee elk haalbaar minimum past.
  const minsteWoorden = [Array.from({ length: MIN_KAARTEN + 1 }, (_, n) => n ? Infinity : 0)];
  for (let n = aantallen.length - 1; n >= 0; n--) {
    const rest = minsteWoorden.at(-1)!;
    minsteWoorden.push(rest.map((woorden, k) => k ? Math.min(woorden, aantallen[n] + rest[k - 1]) : 0));
  }
  return minsteWoorden;
}

function vul(volgorde: Kandidaat[]) {
  const standaard = minimumWoorden(volgorde.map((k) => k.woorden));
  const haalbaar = (tabel: number[][]) => tabel.at(-1)!.reduce((max, woorden, n) => woorden <= MAX_WOORDEN ? n : max, 0);
  const standaardDoel = haalbaar(standaard);
  const kort = standaardDoel < Math.min(MIN_KAARTEN, volgorde.length)
    ? minimumWoorden(volgorde.map((k) => k.kortste.woorden)) : standaard;
  const kortDoel = haalbaar(kort);
  const magInkorten = kortDoel > standaardDoel;
  const minsteWoorden = magInkorten ? kort : standaard;
  const doel = Math.max(standaardDoel, kortDoel);
  const gekozen: Kandidaat[] = [], overgeslagen: { id: string; reden: string }[] = [];
  const tekstwissels: { id: string; tekstId: string; reden: string }[] = [];
  let woorden = 0;
  for (const [n, k] of volgorde.entries()) {
    if (gekozen.length === MAX_KAARTEN) { overgeslagen.push({ id: k.score.id, reden: `maximum van ${MAX_KAARTEN} kaarten bereikt` }); continue; }
    const nodig = Math.max(0, doel - gekozen.length - 1);
    const ruimte = MAX_WOORDEN - woorden - minsteWoorden[volgorde.length - n - 1][nodig];
    let aantal = k.woorden;
    if (magInkorten && gekozen.length < doel && aantal > ruimte && k.kortste.woorden <= ruimte) {
      aantal = k.kortste.woorden;
      tekstwissels.push({ id: k.score.id, tekstId: k.kortste.id,
        reden: `kortere tekst (${aantal} in plaats van ${k.woorden} woorden) om ${doel} geschikte kaarten te laten passen` });
    }
    if (woorden + aantal > MAX_WOORDEN) { overgeslagen.push({ id: k.score.id, reden: `past niet binnen ${MAX_WOORDEN} woorden (${woorden} + ${aantal})` }); continue; }
    if (aantal > ruimte) {
      overgeslagen.push({ id: k.score.id, reden: `overgeslagen om ${doel} geschikte kaarten binnen ${MAX_WOORDEN} woorden te laten passen` });
      continue;
    }
    gekozen.push(k); woorden += aantal;
  }
  const tekort = Math.max(0, MIN_KAARTEN - gekozen.length);
  return {
    ids: gekozen.map((k) => k.score.id), woorden, leestijdMinuten: Math.round(woorden / 230 * 100) / 100, tekort,
    tekortUitleg: tekort ? `${tekort} kaart(en) minder dan ${MIN_KAARTEN}: ${volgorde.length} geschikte kandidaten${volgorde.length > gekozen.length ? ", woordbudget bereikt" : ""}, geen opvulling` : null,
    laatsteId: gekozen.length ? gekozen[gekozen.length - 1].score.id : null,
    overgeslagen, tekstwissels,
    aanvullingen: gekozen.flatMap((k) => k.aanvullingen.map((deel) => ({ id: k.score.id, ...deel }))),
  };
}

/** Geeft per ontbrekende gebeurtenis het eerste kaart-ID uit de gemeten selectie. */
export function gemisteGebeurtenissen(links: string[], rechts: string[], groepssleutels: ReadonlyMap<string, string>) {
  const groepssleutel = (id: string) => groepssleutels.get(id) ?? id;
  const ontbrekend = new Set(links.map(groepssleutel));
  for (const id of rechts) ontbrekend.delete(groepssleutel(id));
  return links.filter((id) => ontbrekend.delete(groepssleutel(id)));
}

export type OpgenomenHoofdselectie = { items: RangKaart[]; woorden?: number; tekort?: number };

/** Vergelijkt tijdvolgorde, de opgenomen hoofdselectie en de vaste score. */
export function vergelijkDagrangorde<T extends RangKaart>(
  items: T[], nu: number, groepen1608: string[][] = [], opgenomen?: OpgenomenHoofdselectie,
) {
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const lijst = Array.isArray(items) ? items : [];
  const { kaarten: kand, groepssleutels } = kandidaten(lijst, nu, Array.isArray(groepen1608) ? groepen1608 : []);
  const opScore = [...kand].sort((a, b) => b.score.score - a.score.score || vergelijkId(a.score.id, b.score.id));
  const opTijd = [...kand].sort((a, b) => b.tijd - a.tijd || vergelijkId(a.score.id, b.score.id));
  const score = vul(opScore), tijd = vul(opTijd);
  const huidigIds = Array.isArray(opgenomen?.items) && opgenomen.items.every((i) => typeof i?.kop === "string")
    ? opgenomen.items.map((i) => kaartId(i, geldigeBronnen(i))) : null;
  const scoreSet = new Set(score.ids);
  const gelijk = opScore.filter((k, n) => n > 0 && opScore[n - 1].score.score === k.score.score).map((k) => k.score.id);
  return {
    groepssleutels,
    gewichten: GEWICHTEN,
    gebeurtenissen1608: Array.isArray(groepen1608) ? groepen1608.length : 0,
    gelijkspel: "bij gelijke score oplopend op id",
    kandidaten: kand.length,
    rangorde: opScore.map((k, n) => ({ plaats: n + 1, ...k.score, gekozen: scoreSet.has(k.score.id) })),
    gelijkeScores: gelijk,
    score, tijdvolgorde: tijd,
    huidigeHoofdselectie: huidigIds && {
      ids: huidigIds, woorden: opgenomen?.woorden ?? null, tekort: opgenomen?.tekort ?? null, laatsteId: huidigIds.at(-1) ?? null,
    },
    verschil: {
      scoreNietInHuidig: huidigIds && gemisteGebeurtenissen(score.ids, huidigIds, groepssleutels),
      huidigNietInScore: huidigIds && gemisteGebeurtenissen(huidigIds, score.ids, groepssleutels),
      scoreNietInTijd: score.ids.filter((id) => !tijd.ids.includes(id)),
      tijdNietInScore: tijd.ids.filter((id) => !scoreSet.has(id)),
    },
  };
}
