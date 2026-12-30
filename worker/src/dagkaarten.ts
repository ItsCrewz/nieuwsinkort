import { aparteKaart } from "../../src/aparte-kaart";
import { artikelId } from "../../src/artikelid";
import { corrigeerItem, INGETROKKEN_BERICHTEN, pastBij, type Intrekking } from "../../src/correcties";
import { dagFeitenBotsen, dagGroepen, dagVergelijker, voegDagSamen, type DagKaart } from "../../src/dagontdubbel";
import { normLink } from "../../src/linknorm";
import { openBron, openPubliekeKaart } from "../../src/open-bronnen";
import { primairVan, publiekePrimaireKaart } from "../../src/primaire-bronnen";
import { magPubliceren, verwijderdeBronNaam } from "../../src/publicatie";
import { zelfdeVerhaal } from "../../src/verhaaldubbel";
import { vanVandaag } from "../../src/vandaag";
import type { Item, Meer } from "../../src/types";
import { artikelTekstCache } from "./artikel-verversen";
import type { Cand } from "./cluster";
import { haalArtikelBatches } from "./ophalen";
import { heeftNieuwswaarde } from "./primair-regels";
import { openNieuwswaardig } from "./open-regels";
import { DEEL_MAX } from "./opslag";
import type { Entry } from "./parse";
import type { RunCtx } from "./run-ctx";
import { bronTekstKern, tekstHash, verificatieMerk } from "./verificatie";
import { externeUrl } from "./url";

export const DAGKAARTEN = "dagkaarten";
export const MAX_DAGKAARTEN = 800;
const DAGKAART_BYTES = Math.min(1_200_000, DEEL_MAX);
type Kaart = Item & DagKaart;
type Bronstand = { feed: string; merk: string; extra?: string; id?: string };
type Feedkeuze = { gekozen: Bronstand; standen: Bronstand[] };
export type FeedKandidaat = { cand: Cand; feed: string; entry: Entry };
export type DagfeedRun = { vorige?: Dagstand; keuzes: Map<string, Feedkeuze> };
type BewaardeKaart = { kaart: Kaart; meer?: Meer; rss: Record<string, Bronstand[]>; art: Record<string, string> };
// bronIds beschrijft ingetrokken kaartversies voor Pages; alleen ingetrokken blokkeert een ID.
export type Dagstand = { dag: string; kaarten: BewaardeKaart[]; ingetrokken: string[]; links: string[]; bronIds?: string[]; statusCursor?: string; feedkeuzes?: [string, Feedkeuze][] };
export type DagkaartenRun = { vorige?: Dagstand; veilig: BewaardeKaart[]; volgende: Dagstand };

function feedStand(feed: string, e: Entry): Bronstand {
  const extra = [e.feedTekst, ...(e.volledig || [])].filter(Boolean).join("\n");
  return { feed, merk: bronTekstKern(e.t + "\n" + e.s), ...(extra ? { extra: bronTekstKern(extra) } : {}), ...(e.feedId ? { id: e.feedId } : {}) };
}

function zelfdeFeedtekst(a: Bronstand, b: Bronstand) {
  return a.merk === b.merk && (!a.extra || !b.extra || a.extra === b.extra);
}

/** Volg wijzigingen per feed. Een bekende oude variant krijgt geen voorrang doordat zijn feed eerder staat. */
export async function kiesDagfeed(c: RunCtx, perLink: Map<string, FeedKandidaat[]>) {
  const vorige = await c.opslag?.get<Dagstand>(DAGKAARTEN);
  const oud = c.A?.iso && vorige?.dag === c.A.iso ? vorige : undefined;
  const keuzes = new Map(oud?.feedkeuzes);
  c.dagfeed = { vorige, keuzes };
  const bekend = new Map(oud?.kaarten.flatMap(({ rss }) => Object.entries(rss)));
  const gekozen = new Map<string, Cand | null>();
  for (const [link, varianten] of perLink) {
    const keuze = keuzes.get(link), eerder = keuze?.standen || bekend.get(link) || [];
    if (!keuze && varianten.length === 1 && !eerder.some((v) => v.feed !== varianten[0].feed)) continue;
    const actueel = varianten.map(({ feed, entry }) => feedStand(feed, entry));
    const basis = keuze?.gekozen || eerder[0];
    const gewijzigd = actueel.find((v) => {
      const oud = eerder.find((e) => e.feed === v.feed) || basis;
      return oud && !zelfdeFeedtekst(oud, v);
    });
    const gelijk = (v: Bronstand) => !!basis && zelfdeFeedtekst(v, basis);
    const winnaar = gewijzigd || actueel.find((v) => v.feed === basis?.feed && gelijk(v)) || actueel.find(gelijk)
      || (!keuze ? actueel[0] : undefined);
    const standen = actueel.map((v) => {
      const oud = eerder.find((e) => e.feed === v.feed);
      return oud?.merk === v.merk ? { ...oud, ...v } : v;
    });
    const voorkeur = winnaar ? standen[actueel.indexOf(winnaar)] : basis!;
    if (keuze || actueel.some((v) => !zelfdeFeedtekst(v, voorkeur)) || eerder.some((v) => !zelfdeFeedtekst(v, voorkeur))) {
      keuzes.set(link, { gekozen: voorkeur,
        standen: [...standen, ...eerder.filter((v) => !actueel.some((a) => a.feed === v.feed))].slice(0, 8) });
      gekozen.set(link, winnaar ? { ...varianten[actueel.indexOf(winnaar)].cand, cat: varianten[0].cand.cat } : null);
    }
  }
  return gekozen;
}

export function begrensDagstand(stand: Dagstand): Dagstand {
  const uit = { ...stand, kaarten: [] as BewaardeKaart[], ingetrokken: stand.ingetrokken.slice(-MAX_DAGKAARTEN), links: stand.links.slice(-MAX_DAGKAARTEN) };
  if (uit.bronIds) uit.bronIds = uit.bronIds.slice(-MAX_DAGKAARTEN);
  const enc = new TextEncoder();
  if (uit.feedkeuzes) {
    uit.feedkeuzes = [];
    let bytes = 0;
    for (const keuze of stand.feedkeuzes!.slice(-MAX_DAGKAARTEN).reverse()) {
      bytes += enc.encode(JSON.stringify(keuze)).length + 1;
      if (bytes > 128_000) break;
      uit.feedkeuzes.unshift(keuze);
    }
    if (!uit.feedkeuzes.length) delete uit.feedkeuzes;
  }
  let bytes = enc.encode(JSON.stringify(uit)).length;
  for (const kaart of stand.kaarten) {
    if (uit.kaarten.length === MAX_DAGKAARTEN) break;
    const n = enc.encode(JSON.stringify(kaart)).length + 1;
    if (bytes + n > DAGKAART_BYTES) continue;
    uit.kaarten.push(kaart);
    bytes += n;
  }
  return uit;
}

export function kaartGeschikt(i: Kaart, nu: number) {
  return i.geverifieerd === true && !i.alleenLink && !i.ingetrokken && vanVandaag(i.t, nu) && !!i.bronnen?.length
    && !i.bronnen.some((b) => verwijderdeBronNaam(b.site, b.href)) && magPubliceren(i)
    && magPubliceren(publiekePrimaireKaart(openPubliekeKaart(i)));
}

// Bewaar één gecontroleerde versie van de tekst. De bestaande dagbundel levert de links, beelden en vetocontext.
function bundel(hoofd: Kaart, leden: Kaart[]): Kaart {
  if (leden.length === 1 || aparteKaart(hoofd) || hoofd.bronnen.some((b) => openBron(b.href))) return hoofd;
  const hoofdLinks = new Set(hoofd.bronnen.map((b) => normLink(b.href)));
  if (leden.slice(1).every((i) => i.bronnen.every((b) => hoofdLinks.has(normLink(b.href)))
    && (!i.beeld || i.beeld === hoofd.beeld) && (i.beelden || []).every((b) => hoofd.beelden?.includes(b)))) return hoofd;
  const samen = voegDagSamen(leden);
  const links = new Map(hoofd.bronnen.map((b) => [normLink(b.href), b]));
  for (const b of samen.bronnen) if (!links.has(normLink(b.href))) links.set(normLink(b.href), b);
  return { ...hoofd, bronnen: [...links.values()], beeld: samen.beeld, beelden: samen.beelden, feitContext: samen.feitContext, dagDelen: samen.dagDelen };
}

export function voegDagkaartenToe(vers: Kaart[], bewaard: Kaart[]): Kaart[] {
  if (!bewaard.length && !vers.some((i) => i.alleenLink)) return vers;
  const versOpLink = new Map<string, Kaart[]>();
  const versOpId = new Map(vers.map((i) => [artikelId(i), i]));
  for (const i of vers) for (const b of i.bronnen) {
    const l = normLink(b.href);
    const kaarten = versOpLink.get(l);
    if (kaarten) kaarten.push(i); else versOpLink.set(l, [i]);
  }
  const vergelijk = dagVergelijker([...vers, ...bewaard]);
  const aanvullingen = new Map<Kaart, Kaart[]>();
  const verwant = new Map<Kaart, Set<Kaart>>();
  const los = bewaard.filter((i) => {
    const zelfdeId = versOpId.get(artikelId(i));
    const matches = new Set(i.bronnen.flatMap((b) => versOpLink.get(normLink(b.href)) || []));
    if (zelfdeId) matches.add(zelfdeId);
    if (!matches.size) return true;
    for (const a of matches) for (const b of matches) {
      if (a === b) continue;
      if (!verwant.has(a)) verwant.set(a, new Set());
      verwant.get(a)!.add(b);
    }
    // Een eerdere bundel kan overlappen met een apart vervolg. Kies de beste
    // drager voor de oude links en toets de verse kaarten onderling op hetzelfde feit.
    const match = zelfdeId || [...matches].sort((a, b) => vergelijk(i, b) - vergelijk(i, a))[0];
    aanvullingen.set(match, [...(aanvullingen.get(match) || []), i]);
    return false;
  });
  const lijst = [...vers, ...los];
  const versSet = new Set(vers);
  const verhaal = (i: Kaart) => ({ kop: i.kop, tekst: `${i.ai} ${i.samenvatting}`, tijd: i.t || 0 });
  const apart = new Set(lijst.filter((i) => aparteKaart(i) || i.bronnen.some((b) => openBron(b.href))));
  const groepen = dagGroepen(lijst, (a: Kaart, b: Kaart) => {
    const linkTerugval = (a.alleenLink && b.geverifieerd === true) || (b.alleenLink && a.geverifieerd === true);
    if (versSet.has(a) === versSet.has(b) && !verwant.get(a)?.has(b) && !linkTerugval) return 0;
    const score = vergelijk(a, b);
    if (score >= 0.9 || apart.has(a) || apart.has(b) || a.dagDelen?.length || b.dagDelen?.length) return score;
    return zelfdeVerhaal(verhaal(a), verhaal(b)) && !dagFeitenBotsen(a, b) ? 0.9 : score;
  });
  return groepen.map((groep) => {
    const leden = [...groep, ...groep.flatMap((i) => aanvullingen.get(i) || [])];
    const gecontroleerd = leden.filter((i) => i.geverifieerd === true && !i.alleenLink);
    const hoofd = gecontroleerd.find((i) => aanvullingen.get(i)?.some((oud) => artikelId(oud) === artikelId(i))) || gecontroleerd[0] || leden[0];
    return bundel(hoofd, [hoofd, ...leden.filter((i) => i !== hoofd)]);
  })
    .sort((a, b) => (b.t || 0) - (a.t || 0));
}

function statIntrekkingen(c: RunCtx): Intrekking[] {
  return [
    ...INGETROKKEN_BERICHTEN,
    ...(Array.isArray(c.stat?.ingetrokken) ? c.stat.ingetrokken : []),
    ...(Array.isArray(c.stat?.items) ? c.stat.items.filter((i: Item) => i.ingetrokken).map(artikelId).filter(Boolean) : []),
  ];
}

// Twee onafhankelijke Fetchers, samen hooguit 16 × 3 externe verzoeken inclusief redirects.
const STATUS_BATCH = 16;
const STATUS_DEEL = 8;
async function controleerDaglinks(c: RunCtx, oud: Dagstand | undefined, ingetrokken: Set<string>) {
  if (!oud?.kaarten.length || !c.env?.FETCHER) return oud?.statusCursor;
  const kandidaten = new Map<string, string>();
  for (const { kaart } of oud.kaarten) for (const { href } of kaart.bronnen) {
    const url = externeUrl(href), link = normLink(href);
    if (url && !ingetrokken.has(tekstHash(link))) kandidaten.set(link, url);
  }
  const volgorde = [...kandidaten.keys()].sort();
  if (!volgorde.length) return undefined;
  const begin = volgorde.findIndex((l) => l > (oud.statusCursor || ""));
  const vanaf = Math.max(0, begin);
  const batch = [...volgorde.slice(vanaf), ...volgorde.slice(0, vanaf)].slice(0, STATUS_BATCH);
  const gevraagd = new Set(batch);
  const jobs = batch.map((l) => ({ url: kandidaten.get(l)!, kind: "artstatus" as const }));
  const delen = [jobs.slice(0, STATUS_DEEL), jobs.slice(STATUS_DEEL)].filter((deel) => deel.length);
  const { uit } = await haalArtikelBatches(c.env, "artstatus", delen, c.since, 25_000);
  for (const r of uit) {
    const link = normLink(r.url);
    if (r.status === 410 && gevraagd.has(link)) ingetrokken.add(tekstHash(link));
  }
  return volgorde.length <= STATUS_BATCH ? undefined : batch.at(-1);
}

/** Na alle AI-fases: bewaarde kaarten hebben hun tekst, verificatie en beeld al. */
export async function herstelDagkaarten(c: RunCtx) {
  const vorige = c.dagfeed ? c.dagfeed.vorige : await c.opslag.get<Dagstand>(DAGKAARTEN);
  const dag = c.A.iso;
  const oud = vorige?.dag === dag ? vorige : undefined;
  const vers: Kaart[] = c.items;
  const intrekkingen = statIntrekkingen(c);
  const links = new Set<string>(oud?.links);
  for (const link of c.ingetrokkenArtikelLinks || []) links.add(tekstHash(link));
  const ids = new Set<string>(oud?.ingetrokken);
  const bronIds = new Set<string>(oud?.bronIds);
  const routine: Kaart[] = Array.isArray(c.stat?.items) ? c.stat.items : [];
  const bekendeKaarten = [...vers, ...(oud?.kaarten || []).map((b) => b.kaart), ...routine];
  const teVolgen = new Set(bekendeKaarten.flatMap((i) => (i?.bronnen || []).map((b) => normLink(b.href))));
  const feeds = new Set(c.srcFeeds.flatMap((f) => f.urls));
  const sites = new Set(c.srcFeeds.map((f) => f.s.naam));
  const inFeed = new Map<string, Bronstand[]>();
  const geweerd = new Set<string>();
  const verwijzingen = new Map<string, Set<string>>();
  for (const feed of feeds) {
    const r = c.R.get(feed);
    for (const e of r?.entries || []) {
      const l = normLink(e.l);
      if (!teVolgen.has(l)) continue;
      if ((primairVan(e.l) && !heeftNieuwswaarde(e.t, [e.s, ...(e.volledig || [])].join(" ")))
        || (openBron(feed) && !openNieuwswaardig(e.t, e.s, e.l))) geweerd.add(l);
      const standen = inFeed.get(l) || [];
      standen.push(feedStand(feed, e));
      inFeed.set(l, standen);
    }
    for (const l of r?.uitgeslotenLinks || []) geweerd.add(normLink(l));
    for (const l of r?.ingetrokkenLinks || []) if (teVolgen.has(normLink(l))) links.add(tekstHash(normLink(l)));
    if (r?.ingetrokkenRefs?.length) verwijzingen.set(feed, new Set(r.ingetrokkenRefs));
  }
  const bronKern = (l: string) => {
    const art = artikelTekstCache(c.st, l);
    return art ? bronTekstKern(art) : "";
  };
  const idIngetrokken = (i: Kaart) => i.ingetrokken || ids.has(artikelId(i))
    || intrekkingen.some((v) => pastBij(v, artikelId(i), dag));
  const bronIngetrokken = (i: Kaart) => links.size > 0 && i.bronnen.some((b) => {
    const l = normLink(b.href);
    if (links.has(tekstHash(l))) return true;
    // Een gecachete samenvatting kan nog steunen op een bron die uit de feed is gevallen.
    const som = i.geverifieerd && c.st.sums[c.st.links[l]];
    return !!som && !!som.bronVersie && som.kop === i.kop && som.ai === i.ai && som.samenvatting === i.samenvatting
      && Object.keys(som.bronVersie.rss).some((merk) => links.has(merk));
  });
  const ingetrokken = (i: Kaart) => idIngetrokken(i) || bronIngetrokken(i);
  // Atom kan een stabiel item-ID doorgeven in plaats van een URL.
  for (const { rss } of oud?.kaarten || []) for (const [l, standen] of Object.entries(rss)) {
    if (standen.some((v) => v.id && verwijzingen.get(v.feed)?.has(v.id))) links.add(tekstHash(l));
  }
  for (const [l, standen] of inFeed) {
    if (standen.some((v) => v.id && verwijzingen.get(v.feed)?.has(v.id))) links.add(tekstHash(l));
  }
  const statusCursor = await controleerDaglinks(c, oud, links);
  for (const i of bekendeKaarten) {
    if (idIngetrokken(i)) ids.add(artikelId(i));
    else if (bronIngetrokken(i)) bronIds.add(artikelId(i));
  }
  const veilig: BewaardeKaart[] = [];
  const verouderd = new Set<string>();
  const eerdereKeuzes = new Map(oud?.feedkeuzes);
  const ongeldig = (b: BewaardeKaart) => b.kaart.bronnen.some((bron) => {
    const l = normLink(bron.href), standen = b.rss[l] || [];
    const som = c.st.sums[c.st.links[l]];
    const artikelGeweigerd = !!openBron(bron.href) && c.st.art?.[l]?.length === 0;
    if (geweerd.has(l) || som?.geenNieuws || artikelGeweigerd || (standen.length ? !standen.some((v) => feeds.has(v.feed)) : !sites.has(bron.site))) return true;
    const keuze = c.dagfeed?.keuzes.get(l);
    const eerdereKeuze = eerdereKeuzes.get(l);
    const actueel = keuze ? [keuze.gekozen] : inFeed.get(l) || [];
    if (standen.length && actueel.some((v) => {
      if (eerdereKeuze) return !zelfdeFeedtekst(v, eerdereKeuze.gekozen);
      const zelfdeFeed = standen.filter((o) => o.feed === v.feed);
      return !(zelfdeFeed.length ? zelfdeFeed : standen).some((o) => zelfdeFeedtekst(v, o));
    })) return true;
    const art = bronKern(l);
    return !!(art && b.art[l] && art !== b.art[l]);
  });
  for (const b of oud?.kaarten || []) {
    if (ingetrokken(b.kaart) || !kaartGeschikt(b.kaart, c.now)) continue;
    if (ongeldig(b)) { verouderd.add(verificatieMerk(b.kaart)); continue; }
    veilig.push(b);
  }
  const bruikbaar = vers.filter((i) => !ingetrokken(i) && !i.bronnen.some((b) => geweerd.has(normLink(b.href)))
    && (i.alleenLink || !verouderd.has(verificatieMerk(i)) || i.bronnen.some((b) => c.st.sums[c.st.links[normLink(b.href)]]?.at === c.now)));
  const kaarten = voegDagkaartenToe(bruikbaar, veilig.map(({ kaart }) => corrigeerItem(kaart)));
  c.items = kaarten;
  const bewaardeUitleg = new Map(veilig.flatMap(({ kaart, meer }) => kaart.meer && meer ? [[kaart.meer, meer] as const] : []));
  for (const i of kaarten) {
    if (!i.meer || c.meer[i.meer]) continue;
    const meer = bewaardeUitleg.get(i.meer);
    if (meer) c.meer[i.meer] = meer;
  }
  c.meerKeys = Object.keys(c.meer);
  const historisch = new Map(veilig.flatMap((b) => b.kaart.bronnen.map((bron) => [normLink(bron.href), b] as const)));
  const volgende = begrensDagstand({
    dag, ingetrokken: [...ids].filter(Boolean), links: [...links].filter(Boolean), ...(statusCursor ? { statusCursor } : {}),
    ...(c.dagfeed?.keuzes.size ? { feedkeuzes: [...c.dagfeed.keuzes] } : {}),
    ...(bronIds.size ? { bronIds: [...bronIds].filter(Boolean) } : {}),
    kaarten: kaarten.filter((i) => kaartGeschikt(i, c.now)).map((kaart) => {
      const rss: BewaardeKaart["rss"] = {}, art: BewaardeKaart["art"] = {};
      for (const b of kaart.bronnen) {
        const l = normLink(b.href), oud = historisch.get(l);
        const eerder = oud?.rss[l] || [];
        const actueel = (inFeed.get(l) || []).map((v) => ({ ...eerder.find((o) => o.feed === v.feed), ...v }));
        rss[l] = [...actueel, ...eerder.filter((v) => feeds.has(v.feed) && !actueel.some((a) => a.feed === v.feed))].slice(0, 8);
        const kern = bronKern(l) || oud?.art[l];
        if (kern) art[l] = kern;
      }
      const meer = kaart.meer ? c.meer[kaart.meer] : undefined;
      return { kaart, ...(meer ? { meer } : {}), rss, art };
    }),
  });
  c.dagkaarten = { vorige, veilig, volgende };
}

export async function schrijfDagkaarten(c: RunCtx, gepubliceerd: boolean) {
  if (!c.dagkaarten) return;
  const { vorige, veilig, volgende } = c.dagkaarten;
  const stand = gepubliceerd ? volgende : begrensDagstand({ ...volgende, kaarten: veilig });
  if ((!vorige && !stand.kaarten.length && !stand.links.length && !stand.ingetrokken.length && !stand.feedkeuzes?.length)
    || JSON.stringify(vorige) === JSON.stringify(stand)) return;
  await c.opslag.put(DAGKAARTEN, stand).catch(() => console.error("dagkaarten schrijven mislukt"));
}
