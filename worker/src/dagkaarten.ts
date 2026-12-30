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
import { heeftNieuwswaarde } from "./primair-regels";
import { openNieuwswaardig } from "./open-regels";
import { DEEL_MAX } from "./opslag";
import type { Entry } from "./parse";
import type { RunCtx } from "./run-ctx";
import { bronTekstKern, tekstHash, verificatieMerk } from "./verificatie";

export const DAGKAARTEN = "dagkaarten";
export const MAX_DAGKAARTEN = 800;
const DAGKAART_BYTES = Math.min(1_200_000, DEEL_MAX);
type Kaart = Item & DagKaart;
type Bronstand = { feed: string; merk: string; extra?: string; id?: string };
type BewaardeKaart = { kaart: Kaart; meer?: Meer; rss: Record<string, Bronstand[]>; art: Record<string, string> };
export type Dagstand = { dag: string; kaarten: BewaardeKaart[]; ingetrokken: string[]; links: string[] };
export type DagkaartenRun = { vorige?: Dagstand; veilig: BewaardeKaart[]; volgende: Dagstand };

function feedStand(feed: string, e: Entry): Bronstand {
  const extra = [e.feedTekst, ...(e.volledig || [])].filter(Boolean).join("\n");
  return { feed, merk: bronTekstKern(e.t + "\n" + e.s), ...(extra ? { extra: bronTekstKern(extra) } : {}), ...(e.feedId ? { id: e.feedId } : {}) };
}

export function begrensDagstand(stand: Dagstand): Dagstand {
  const uit = { ...stand, kaarten: [] as BewaardeKaart[], ingetrokken: stand.ingetrokken.slice(-MAX_DAGKAARTEN), links: stand.links.slice(-MAX_DAGKAARTEN) };
  const enc = new TextEncoder();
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
  if (!bewaard.length) return vers;
  const versOpLink = new Map<string, Kaart>();
  for (const i of vers) for (const b of i.bronnen) versOpLink.set(normLink(b.href), i);
  const aanvullingen = new Map<Kaart, Kaart[]>();
  const los = bewaard.filter((i) => {
    const matches = new Set(i.bronnen.map((b) => versOpLink.get(normLink(b.href))).filter((v) => v !== undefined));
    if (!matches.size) return !vers.some((v) => artikelId(v) === artikelId(i));
    if (matches.size === 1) {
      const match = [...matches][0];
      if (!match.alleenLink) aanvullingen.set(match, [...(aanvullingen.get(match) || []), i]);
    }
    return false;
  });
  if (!los.length) return vers.map((i) => bundel(i, [i, ...(aanvullingen.get(i) || [])]));
  const lijst = [...vers, ...los];
  const versSet = new Set(vers);
  const vergelijk = dagVergelijker(lijst);
  const verhaal = (i: Kaart) => ({ kop: i.kop, tekst: `${i.ai} ${i.samenvatting}`, tijd: i.t || 0 });
  const apart = new Set(lijst.filter((i) => aparteKaart(i) || i.bronnen.some((b) => openBron(b.href))));
  const groepen = dagGroepen(lijst, (a: Kaart, b: Kaart) => {
    if (versSet.has(a) === versSet.has(b)) return 0;
    const score = vergelijk(a, b);
    if (score >= 0.9 || apart.has(a) || apart.has(b) || a.dagDelen?.length || b.dagDelen?.length) return score;
    return zelfdeVerhaal(verhaal(a), verhaal(b)) && !dagFeitenBotsen(a, b) ? 0.9 : score;
  });
  return groepen.map(([eerste, ...rest]) => bundel(eerste, [eerste, ...rest, ...(aanvullingen.get(eerste) || [])]))
    .sort((a, b) => (b.t || 0) - (a.t || 0));
}

function statIntrekkingen(c: RunCtx): Intrekking[] {
  return [
    ...INGETROKKEN_BERICHTEN,
    ...(Array.isArray(c.stat?.ingetrokken) ? c.stat.ingetrokken : []),
    ...(Array.isArray(c.stat?.items) ? c.stat.items.filter((i: Item) => i.ingetrokken).map(artikelId).filter(Boolean) : []),
  ];
}

/** Na alle AI-fases: bewaarde kaarten hebben hun tekst, verificatie en beeld al. */
export async function herstelDagkaarten(c: RunCtx) {
  const vorige: Dagstand | undefined = await c.opslag.get<Dagstand>(DAGKAARTEN);
  const dag = c.A.iso;
  const oud = vorige?.dag === dag ? vorige : undefined;
  const vers: Kaart[] = c.items;
  const intrekkingen = statIntrekkingen(c);
  const links = new Set<string>(oud?.links);
  for (const link of c.ingetrokkenArtikelLinks || []) links.add(tekstHash(link));
  const ids = new Set<string>(oud?.ingetrokken);
  const teVolgen = new Set([...vers, ...(oud?.kaarten || []).map((b) => b.kaart)].flatMap((i) => i.bronnen.map((b) => normLink(b.href))));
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
  const ingetrokken = (i: Kaart) => i.ingetrokken || ids.has(artikelId(i))
    || intrekkingen.some((v) => pastBij(v, artikelId(i), dag)) || i.bronnen.some((b) => links.has(tekstHash(normLink(b.href))));
  // Atom kan een stabiel item-ID doorgeven in plaats van een URL.
  for (const { rss } of oud?.kaarten || []) for (const [l, standen] of Object.entries(rss)) {
    if (standen.some((v) => v.id && verwijzingen.get(v.feed)?.has(v.id))) links.add(tekstHash(l));
  }
  for (const [l, standen] of inFeed) {
    if (standen.some((v) => v.id && verwijzingen.get(v.feed)?.has(v.id))) links.add(tekstHash(l));
  }
  for (const i of [...vers, ...(oud?.kaarten || []).map((b) => b.kaart)]) {
    if (ingetrokken(i)) ids.add(artikelId(i));
  }
  const veilig: BewaardeKaart[] = [];
  const verouderd = new Set<string>();
  const ongeldig = (b: BewaardeKaart) => b.kaart.bronnen.some((bron) => {
    const l = normLink(bron.href), standen = b.rss[l] || [];
    const som = c.st.sums[c.st.links[l]];
    const artikelGeweigerd = !!openBron(bron.href) && c.st.art?.[l]?.length === 0;
    if (geweerd.has(l) || som?.geenNieuws || artikelGeweigerd || (standen.length ? !standen.some((v) => feeds.has(v.feed)) : !sites.has(bron.site))) return true;
    if ((inFeed.get(l) || []).some((v) => standen.some((o) => v.feed === o.feed && (v.merk !== o.merk || (v.extra && o.extra && v.extra !== o.extra))))) return true;
    const art = bronKern(l);
    return !!(art && b.art[l] && art !== b.art[l]);
  });
  for (const b of oud?.kaarten || []) {
    if (ingetrokken(b.kaart) || !kaartGeschikt(b.kaart, c.now)) continue;
    if (ongeldig(b)) { verouderd.add(verificatieMerk(b.kaart)); continue; }
    veilig.push(b);
  }
  const bruikbaar = vers.filter((i) => !ingetrokken(i) && !i.bronnen.some((b) => { const l = normLink(b.href); return geweerd.has(l) && !inFeed.has(l); })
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
    dag, ingetrokken: [...ids].filter(Boolean), links: [...links].filter(Boolean),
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
  if ((!vorige && !stand.kaarten.length && !stand.links.length && !stand.ingetrokken.length) || JSON.stringify(vorige) === JSON.stringify(stand)) return;
  await c.opslag.put(DAGKAARTEN, stand).catch(() => console.error("dagkaarten schrijven mislukt"));
}
