import { officieleUrl } from "../../src/aparte-kaart";
import { officieelDocument } from "../../src/officieel-document";
import { dagSleutel, licentieBron, primairVan } from "../../src/primaire-bronnen";
import { magPubliceren } from "../../src/publicatie";
import type { Item } from "../../src/types";
import { vanVandaag } from "../../src/vandaag";
import { summarizeMetVerificatie, telAanroepFout, type In, type Usage } from "./ai";
import { hhmm } from "./basis";
import { haalArtikelBatches } from "./ophalen";
import { heeftNieuwswaarde, volledigeOfficieleTekst } from "./primair-regels";
import type { Cand } from "./cluster";
import type { Env } from "./basis";
import { isBuitenland } from "../../src/regio";
import { sportCat } from "./sportcat";
import type { RunCtx } from "./run-ctx";
import { linkId } from "../../src/artikelid";
import { tekstHash } from "./verificatie";

export type Stuk = {
  poging: number;
  bron: string;
  gepubliceerd?: true;
  auteursrecht?: true;
  merk?: string;
  feedMerk?: string;
  kaart?: Item;
};

const DAGBUDGET = 450;
const RUNBUDGET = 175;
const MAX_STUKKEN = 2;
const VERVERS_NA = 30 * 60e3;
const feedMerk = (b: Cand) => tekstHash(JSON.stringify([b.href, b.t, b.s, b.d]));
const opgeslagenOfficieel = (link: string) => officieleUrl("https://" + link);

/** Voorkom dat een samenvatting uit de oude gemengde proef via een link of titelhash terugkomt. */
export function ruimOudeOfficieleCaches(st: RunCtx["st"], oudeLinks = st.links) {
  const links = Object.keys(oudeLinks).filter(opgeslagenOfficieel);
  const oudeSommen = new Set(links.map((l) => oudeLinks[l]));
  const bronIds = new Set(links.map(tekstHash));
  const oudeVersie = (v: { rss: Record<string, string>; art: Record<string, string> } | undefined) =>
    v && [...Object.keys(v.rss), ...Object.keys(v.art)].some((id) => bronIds.has(id));
  const verwijderd = new Set<string>();
  for (const [id, som] of Object.entries(st.sums)) {
    const oud = (som as { officieelGeverifieerd?: string }).officieelGeverifieerd;
    if (!oud && !opgeslagenOfficieel(id) && !oudeVersie(som.bronVersie) && !(oud === undefined && oudeSommen.has(id))) continue;
    delete st.sums[id];
    verwijderd.add(id);
  }
  for (const [link, id] of Object.entries(st.links)) {
    if (opgeslagenOfficieel(link) || verwijderd.has(id)) { delete st.links[link]; delete st.diep?.[link]; }
  }
  for (const [hash, id] of Object.entries(st.hashes || {})) if (verwijderd.has(id)) delete st.hashes![hash];
  for (const [id, versie] of Object.entries(st.somAfgekeurdBron || {})) {
    if (!opgeslagenOfficieel(id) && !oudeVersie(versie)) continue;
    delete st.somAfgekeurdBron![id];
    delete st.somAfgekeurd?.[id];
  }
}

export type OfficieleStand = { dag: string; utc: string; neuronen: number; stukken: Record<string, Stuk> };

export function laadOfficieleStand(c: RunCtx, stand: OfficieleStand | undefined) {
  if (!stand) return;
  if (stand.dag === c.A.iso) c.officieleStukken = stand.stukken;
  if (stand.utc === c.U) {
    // De gewone teller neemt het eerder nog niet bijgeboekte verbruik één keer mee.
    const extra = Math.max(0, stand.neuronen - (c.st.officieleNeuronen || 0));
    c.st.neurons += extra;
    c.st.officieleNeuronen = stand.neuronen;
  }
}

export function toonOfficieleKaarten(c: RunCtx) {
  if (!c.officieleStukken) return;
  const begin = c.items.length;
  for (const k of c.officieleClusters || []) {
    const b = k.c[0], stuk = c.officieleStukken[officieelDocument(b?.href)];
    if (k.c.length === 1 && vanVandaag(b.d, c.now) && stuk?.kaart && stuk.feedMerk === feedMerk(b) && !stuk.auteursrecht) {
      c.items.push(stuk.kaart);
    }
  }
  if (c.items.length > begin) c.items.sort((a, b) => (b.t || 0) - (a.t || 0));
}

export type OfficieleTaak = {
  dag: string;
  utc: string;
  now: number;
  since: number;
  model: string;
  ruimte: number;
  kandidaten: Cand[];
};

/** Het gewone nieuws staat al in KV. Het alarm heeft een eigen subrequestlimiet. */
export async function planOfficieleTaak(c: RunCtx, ruimte: number) {
  const kandidaten = (c.officieleClusters || []).flatMap((k) => k.c);
  const bestaandeKaarten = Object.values(c.officieleStukken || {}).some((stuk) => stuk.kaart);
  ruimte = c.tijdelijk || c.quotaOut ? 0 : ruimte;
  if (!bestaandeKaarten && (!kandidaten.length || ruimte <= 0)) return;
  await c.opslag.put<OfficieleTaak>("officieel-taak", {
    dag: c.A.iso, utc: c.U, now: c.now, since: c.since, model: c.model,
    ruimte, kandidaten,
  });
  const gepland = await c.opslag.getAlarm();
  if (gepland === null) await c.opslag.setAlarm(Date.now() + 1000);
}

export async function officieleKaarten(env: Env, opslag: DurableObjectStorage, taak: OfficieleTaak, stand?: OfficieleStand): Promise<void> {
  const { now, since, model } = taak;
  const kandidaten = taak.kandidaten.flatMap((b) => {
    const id = officieelDocument(b.href), p = primairVan(b.href);
    const kop = b.t;
    const binnenScope = !isBuitenland({ kop }) && !sportCat({ cat: "nl", kop, hrefs: [] });
    return id && p && binnenScope && vanVandaag(b.d, now) ? [{ b, id, p, sleutel: dagSleutel(p) }] : [];
  });
  const stukken = stand?.dag === taak.dag ? stand.stukken : {};
  const dagStart = stand?.utc === taak.utc ? stand.neuronen : 0;
  const actief = new Map(kandidaten.map(({ id, b }) => [id, feedMerk(b)]));
  let verwerkt = false;
  for (const [id, stuk] of Object.entries(stukken)) {
    if (!stuk.kaart || stuk.feedMerk === actief.get(id)) continue;
    delete stuk.kaart;
    delete stuk.merk;
    delete stuk.feedMerk;
    verwerkt = true;
  }
  const ruimte = Math.min(DAGBUDGET - dagStart, RUNBUDGET, taak.ruimte);
  const gebruik: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, officieleRuimte: () => ruimte - gebruik.neurons, llmTimeoutMs: 8000 };
  try {
    const gepubliceerd = new Map<string, number>();
    for (const stuk of Object.values(stukken)) {
      if (stuk.gepubliceerd) gepubliceerd.set(stuk.bron, (gepubliceerd.get(stuk.bron) || 0) + 1);
    }
    const gekozen: typeof kandidaten = [];
    // Eerst de langst wachtende stukken. De naam van een fractie speelt geen rol.
    const wachten = kandidaten.filter(({ id }) => ruimte > 0 || stukken[id]?.kaart);
    for (const k of wachten.sort((a, b) => Number(!!stukken[b.id]?.kaart) - Number(!!stukken[a.id]?.kaart) ||
      (stukken[a.id]?.poging || 0) - (stukken[b.id]?.poging || 0) || b.b.d - a.b.d)) {
      const oud = stukken[k.id];
      if (oud?.auteursrecht || (oud && now - oud.poging < VERVERS_NA)) continue;
      const gebruikt = gepubliceerd.get(k.sleutel) || 0;
      if (!oud?.gepubliceerd && gebruikt >= k.p.dagMax) continue;
      gekozen.push(k);
      if (!oud?.gepubliceerd) gepubliceerd.set(k.sleutel, gebruikt + 1);
      if (gekozen.length === MAX_STUKKEN) break;
    }
    if (!gekozen.length) return;
    // Bij krap budget alleen bestaande kaarten controleren op bronwijziging of intrekking.
    const werk = gekozen;
    const { uit } = await haalArtikelBatches(env, "art", [werk.map(({ b }) => ({ url: b.href, kind: "art" }))], since, 22000);
    verwerkt = true;
    for (const k of werk) {
      const { b, id, p, sleutel } = k;
      const r = uit.find((x) => x.url === b.href);
      const oud = stukken[id];
      const stuk = stukken[id] = { ...oud, poging: now, bron: sleutel };
      if (r?.auteursrecht) stuk.auteursrecht = true;
      const artikel = r?.ok && Array.isArray(r.json) && r.json.every((a: unknown) => typeof a === "string") ? r.json as string[] : [];
      const tekst = artikel.join("\n");
      if (stuk.auteursrecht || !volledigeOfficieleTekst(artikel, p.id === "rechtspraak") || (!p.partij && !heeftNieuwswaarde(b.t, tekst))) {
        delete stuk.kaart;
        delete stuk.merk;
        continue;
      }
      const merk = tekstHash(JSON.stringify([b.href, b.t, artikel]));
      if (stuk.kaart && stuk.merk === merk) continue;
      delete stuk.kaart;
      stuk.merk = merk;
      if (ruimte <= 0) continue;
      const invoer: In = { id: 1, cat: "nl", bronnen: [p.naam], titels: [b.t], tekst, artikel, url: b.href };
      const sommen = await summarizeMetVerificatie(env.AI, model, [invoer], gebruik).catch((e) => {
        telAanroepFout(gebruik, e);
        return null;
      });
      const s = sommen?.get(1);
      if (!s || s.geenNieuws) continue;
      const kaart: Item = { id: linkId(id), cat: "nl", kop: s.kop, ai: s.ai, samenvatting: s.samenvatting, punten: s.punten,
        bronnen: [licentieBron({ site: p.naam, href: b.href })], officieel: true, geverifieerd: true, tijd: hhmm(b.d), t: b.d };
      if (!magPubliceren(kaart)) continue;
      stukken[id].kaart = kaart;
      stukken[id].gepubliceerd = true;
      stukken[id].feedMerk = feedMerk(b);
    }
  } catch (e) {
    telAanroepFout(gebruik, e);
  } finally {
    if (verwerkt) await opslag.put<OfficieleStand>("officieel", { dag: taak.dag, utc: taak.utc, neuronen: dagStart + gebruik.neurons, stukken });
  }
}
