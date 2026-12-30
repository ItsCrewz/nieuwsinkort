import { PRORAIL_SITEMAP } from "../../src/open-bronnen";
import { artikelId, linkId } from "../../src/artikelid";
import { dagVergelijker, type DagKaart } from "../../src/dagontdubbel";
import { normLink } from "../../src/linknorm";
import { magPubliceren } from "../../src/publicatie";
import { ontdubbelVerhalen, zelfdeVerhaal } from "../../src/verhaaldubbel";
import { vanVandaag } from "../../src/vandaag";
import type { Item, Meer } from "../../src/types";
import { bronMerk, kaartVersie } from "../../src/bronintrekking";
import { bronTekstKern, tekstHash, type BronVersie } from "./verificatie";
import type { Cand } from "./cluster";
import type { Entry } from "./parse";
import type { RunCtx } from "./run-ctx";

const SLEUTEL = "dagkaarten";
const MAX = 800;
type Kaart = Item & DagKaart;
type Bewaard = { kaart: Kaart; meer?: Meer; bronnen: string[]; feedIds?: [string, string][] };
export type Dagstand = { dag: string; kaarten: Bewaard[]; weg: string[]; buitenDag: string[]; oud: string[]; routine: string[] };
export type Dagsignalen = {
  stand: Dagstand;
  vers: Map<string, Set<string>>;
  gezien: Set<string>;
  bekendeBronnen: Set<string>;
  weg: Set<string>;
  buitenDag: Set<string>;
  oud: Set<string>;
  routine: Set<string>;
  feedIds: Map<string, Set<string>>;
};

const links = (i: Kaart) => Array.isArray(i?.bronnen) ? i.bronnen.flatMap((b) => typeof b?.href === "string" ? [bronMerk(b.href)] : []) : [];
const verhaal = (i: DagKaart) => ({ kop: i.kop || "", tekst: `${i.ai || ""} ${i.samenvatting || ""}`, tijd: i.t || 0 });
const invoerMerk = (rss: string, extra?: string) => rss + (extra || "");
export const rssMerk = (b: { t: string; s: string }) => bronTekstKern(b.t + "\n" + b.s);
export function extraMerk(b: { feedTekst?: string; volledig?: string[] }) {
  const extra = [b.feedTekst, ...(b.volledig || [])].filter(Boolean).join("\n");
  return extra ? bronTekstKern(extra) : "";
}

export async function leesDagsignalen(c: RunCtx) {
  const oud = await c.opslag?.get<Dagstand>(SLEUTEL).catch(() => { console.error("dagkaarten lezen mislukt"); return undefined; });
  const dag = c.A?.iso;
  const stand = oud?.dag === dag && oud ? oud : { dag, kaarten: [], weg: [], buitenDag: [], oud: [], routine: [] };
  const s: Dagsignalen = {
    stand, vers: new Map(), gezien: new Set(),
    bekendeBronnen: new Set([...stand.kaarten.flatMap((b) => b.bronnen), ...(c.stat?.items || []).flatMap(links),
      ...Object.entries(c.st?.links || {}).filter(([, id]) => vanVandaag(c.st.sums[id]?.at, c.now)).map(([l]) => bronMerk(l))]), weg: new Set(stand.weg), buitenDag: new Set(stand.buitenDag),
    oud: new Set(stand.oud), routine: new Set(stand.routine), feedIds: new Map(),
  };
  c.dagsignalen = s;
}

const feedMerk = (url: string, id: string) => tekstHash(JSON.stringify([url, id]));
export function neemFeedSignalen(s: Dagsignalen, url: string, entries: Entry[], uitgesloten: string[], intrekkingen: Entry[], gecachet: boolean) {
  if (!gecachet) for (const l of uitgesloten) {
    const merk = bronMerk(l);
    if (s.bekendeBronnen.has(merk)) s.buitenDag.add(merk);
  }
  for (const e of entries) {
    if (!e.l) continue;
    const link = bronMerk(e.l);
    s.gezien.add(link);
    if (!gecachet && e.t && url !== PRORAIL_SITEMAP) {
      const merken = s.vers.get(link) || new Set<string>();
      merken.add(invoerMerk(rssMerk(e), extraMerk(e)));
      s.vers.set(link, merken);
    }
    if (e.feedId) {
      const ids = s.feedIds.get(link) || new Set<string>();
      ids.add(feedMerk(url, e.feedId));
      s.feedIds.set(link, ids);
    }
  }
  for (const e of intrekkingen) {
    if (e.l) s.weg.add(bronMerk(e.l));
    if (!e.feedId) continue;
    const id = feedMerk(url, e.feedId);
    for (const [link, ids] of s.feedIds) if (ids.has(id)) s.weg.add(link);
    for (const b of s.stand.kaarten) for (const [feedId, link] of b.feedIds || []) if (feedId === id) s.weg.add(link);
  }
}

export function sindsBronVersie(s: Dagsignalen | undefined, versie: BronVersie) {
  if (!s) return false;
  let ongeldig = false;
  for (const [link, rss] of Object.entries(versie.rss)) {
    const merk = invoerMerk(rss, versie.extra?.[link]);
    const actueel = s.vers.get(link);
    if (actueel && (actueel.size !== 1 || !actueel.has(merk))) s.oud.add(link + merk);
    if (s.weg.has(link) || s.buitenDag.has(link) || s.oud.has(link + merk)) ongeldig = true;
  }
  return ongeldig;
}

export function betwisteInvoer(s: Dagsignalen | undefined, cs: Cand[]) {
  return !!s && cs.slice(0, 4).some((b) => {
    const link = bronMerk(b.href);
    const merk = invoerMerk(rssMerk(b), extraMerk(b));
    const actueel = s.vers.get(link);
    return s.weg.has(link) || s.buitenDag.has(link) || !!actueel && (actueel.size > 1 || !actueel.has(merk)) || s.oud.has(link + merk);
  });
}

export function registreer410(c: RunCtx, r: { url: string; status: number } | undefined) {
  if (r?.status === 410 && typeof r.url === "string") c.dagsignalen?.weg.add(bronMerk(r.url));
}

export function voegDagkaartenToe(vers: Kaart[], bewaard: Bewaard[], signalen: Dagsignalen, kandidaten: Cand[], ids: Set<string>) {
  const geblokkeerd = (b: Bewaard) => b.bronnen.some((l) => signalen.weg.has(l) || signalen.buitenDag.has(l));
  const toegestaan = vers.filter((i) => !links(i).some((l) => signalen.weg.has(l) || signalen.buitenDag.has(l)));
  const versIds = new Set([...ids, ...toegestaan.map(artikelId)]);
  const versLinks = new Set([...signalen.gezien, ...toegestaan.flatMap(links)]);
  const over = bewaard.filter((b) => magPubliceren(b.kaart) && !geblokkeerd(b)
    && !versIds.has(artikelId(b.kaart)) && !b.bronnen.some((l) => versLinks.has(l)));
  if (!over.length) return { vers: toegestaan, bewaard: over };
  const nieuw: DagKaart[] = [...toegestaan, ...kandidaten.map((b) => ({ kop: b.t, ai: b.s, t: b.d, bronnen: [{ site: b.site, href: b.href }] }))];
  const vergelijk = dagVergelijker([...nieuw, ...over.map((b) => b.kaart)]);
  const nieuwVerhaal = nieuw.map((i) => [i, verhaal(i)] as const);
  return { vers: toegestaan, bewaard: over.filter(({ kaart }) => {
    const v = verhaal(kaart);
    return !nieuwVerhaal.some(([i, ander]) => vergelijk(kaart, i) >= 0.9 || zelfdeVerhaal(v, ander));
  }) };
}

export function begrensDagstand(stand: Dagstand): Dagstand {
  const uit = { ...stand, kaarten: [] as Bewaard[], weg: stand.weg.slice(-MAX * 4),
    buitenDag: stand.buitenDag.slice(-MAX * 4), oud: stand.oud.slice(-MAX * 4), routine: stand.routine.slice(-MAX) };
  const enc = new TextEncoder();
  let bytes = enc.encode(JSON.stringify(uit)).length;
  for (const b of stand.kaarten) {
    if (uit.kaarten.length === MAX) break;
    const n = enc.encode(JSON.stringify(b)).length + 1;
    if (bytes + n > 1_200_000) continue;
    uit.kaarten.push(b);
    bytes += n;
  }
  return uit;
}

export function herstelDagkaarten(c: RunCtx) {
  const s = c.dagsignalen;
  if (!s) return;
  const ids = new Set([...c.clusters, ...(c.routineClusters || []).filter((r) => !r.zonderFeed).map((r) => r.k)].flatMap((k) =>
    [linkId(k.key), ...k.c.flatMap((b) => {
      const sleutel = c.st.links[normLink(b.href)];
      return sleutel ? [linkId(sleutel)] : [];
    })]));
  const afgeleid = gebruikteBronnen(c);
  const versGeldig = c.items.filter((i) => !afgeleid.get(artikelId(i))?.some((l) => s.weg.has(l) || s.buitenDag.has(l)));
  const { vers, bewaard } = voegDagkaartenToe(versGeldig, s.stand.kaarten, s, c.cands, ids);
  // Verse kaarten zijn al door de dagverificatie gegaan. Groepeer hier alleen de bewaarde kaarten.
  const oudeKaarten = ontdubbelVerhalen(bewaard.map((b) => b.kaart));
  const meer = new Map(oudeKaarten.filter((i) => i.meer).map((i) => [i.meer, bewaard.find((b) => b.kaart.meer === i.meer)?.meer]));
  c.items = oudeKaarten.length ? [...vers, ...oudeKaarten].sort((a, b) => (b.t || 0) - (a.t || 0)) : vers;
  for (const [key, inhoud] of meer) if (key && inhoud && !c.meer[key]) c.meer[key] = inhoud;
  c.meerKeys = Object.keys(c.meer);
  // Bij uitgestelde publicatie mogen alleen nog geldige eerdere kaarten bewaard blijven.
  const gelijk = new Map(vers.filter((i) => i.geverifieerd && !i.alleenLink).map((i) => [kaartVersie(i), JSON.stringify(i.bronnen)]));
  c.dagkaartenVeilig = [...bewaard, ...s.stand.kaarten.filter((b) => gelijk.get(kaartVersie(b.kaart)) === JSON.stringify(b.kaart.bronnen)
    && !b.bronnen.some((l) => s.weg.has(l) || s.buitenDag.has(l)))];
}

function gebruikteBronnen(c: RunCtx) {
  const afhankelijk = new Map<string, string[]>();
  for (const k of c.clusters) {
    const sleutel = k.c.map((b) => c.st.links[normLink(b.href)]).find((id) => id && c.st.sums[id]) || k.key;
    const versie = c.st.sums[sleutel]?.bronVersie;
    if (versie) afhankelijk.set(linkId(sleutel), Object.keys(versie.rss));
  }
  return afhankelijk;
}

export async function schrijfDagkaarten(c: RunCtx, gepubliceerd: boolean) {
  const s = c.dagsignalen;
  if (!s) return;
  let kaarten = c.dagkaartenVeilig || [];
  if (gepubliceerd) {
    const oudeBronnen = new Map(c.dagkaartenVeilig?.map((b) => [kaartVersie(b.kaart), b]));
    const afhankelijk = gebruikteBronnen(c);
    kaarten = c.items.filter((i) => i.geverifieerd === true && !i.alleenLink && !i.ruw && links(i).length > 0 && magPubliceren(i) && vanVandaag(i.t, c.now))
      .map((kaart) => {
        const eerder = oudeBronnen.get(kaartVersie(kaart));
        const bronnen = [...new Set([...links(kaart), ...(eerder?.bronnen || afhankelijk.get(artikelId(kaart)) || [])])];
        const feedIds = [...new Map([...(eerder?.feedIds || []), ...bronnen.flatMap((l) =>
          [...(s.feedIds.get(l) || [])].map((id): [string, string] => [id, l]))])];
        return { kaart, bronnen, ...(feedIds.length ? { feedIds } : {}), ...(kaart.meer && c.meer[kaart.meer] ? { meer: c.meer[kaart.meer] } : {}) };
      });
  }
  const nieuw = begrensDagstand({ ...s.stand, kaarten, weg: [...s.weg], buitenDag: [...s.buitenDag], oud: [...s.oud], routine: [...s.routine] });
  if (JSON.stringify(nieuw) !== JSON.stringify(s.stand)) {
    await c.opslag.put(SLEUTEL, nieuw).catch(() => console.error("dagkaarten schrijven mislukt"));
  }
}
