import { openBron } from "../../src/open-bronnen";
import { primairVan } from "../../src/primaire-bronnen";
import type { RunCtx } from "./run-ctx";
import { normLink } from "../../src/linknorm";
import { jinaHostToegestaan } from "./jina-hosts";
import { externeUrl } from "./url";
import type { Job, Res } from "./ophalen";
import { markeerUitlegbron, merkArt, opgeslagenArtVersie, trekArtVrijIn, verschuifVersie } from "./brontekst";
import { tekstHash } from "./verificatie";

/** Gecachete artikelen hooguit elke 30 minuten opnieuw lezen. */
export const ART_VERVERS_MS = 30 * 60e3;
const MAX_DIRECT = 60;
// Elke batch krijgt een eigen Fetcher; ruimte over voor redirects binnen de Free-limiet van 50 subrequests.
const VERVERS_BATCH = 20;
const SOCIAAL = /instagram\.com|youtube\.com|youtu\.be|(^|\.)x\.com|twitter\.com|officielebekendmakingen|openraadsinformatie/;

export function artikelTekstCache(st: RunCtx["st"], l: string): string {
  const al = st.art?.[l];
  return Array.isArray(al) ? al.filter((x): x is string => typeof x === "string" && x.trim().length > 0).join(" ") : "";
}

/** Haal bestaande artikelteksten opnieuw op vóór de samenvattingsfase, zodat wijzigingen buiten RSS zichtbaar worden. */
export async function verversArtikels(c: RunCtx): Promise<void> {
  const { env, st, now, since } = c;
  if (!env?.FETCHER || !st.art || !Array.isArray(c.clusters)) return;
  st.artAt ||= {};
  st.artJ ||= {};
  const kandidaten = new Map<string, string>();
  const gebruikteArtikels = new Set(Object.values(st.sums || {}).flatMap((s) => s.bronBewijs?.delen ? s.bronBewijs.artikel : []));
  const bekendeArtikels = new Set([
    ...gebruikteArtikels,
    ...Object.values(st.sums || {}).flatMap((s) => s.bronBewijs?.delen ? [] : Object.keys(s.bronVersie?.art || {})),
    ...Object.values(st.routineBron || {}).flatMap((r) => Object.keys(r.bronVersie.art)),
  ]);
  const clusters = [...new Set([...c.clusters, ...(c.routineClusters || []).map((r) => r.k)])];
  // Eerst de hoofdbron van elk bericht, daarna aanvullende bronnen.
  const maxBronnen = clusters.reduce((max, k) => Math.max(max, k.c.length), 0);
  for (let idx = 0; idx < maxBronnen; idx++) {
    for (const k of clusters) {
      if (k.cat === "politiek") continue;
      const b = k.c[idx];
      if (!b || openBron(b.href) || externeUrl(b.href) === null) continue;
      const u = new URL(b.href);
      if (SOCIAAL.test(u.hostname + u.pathname)) continue;
      const l = normLink(b.href);
      if (kandidaten.has(l) || ((idx >= 3 || !(l in st.art)) && !bekendeArtikels.has(tekstHash(l)))) continue;
      const at = st.artAt[l];
      if (typeof at === "number" && now >= at && now - at < ART_VERVERS_MS - 60e3) continue;
      kandidaten.set(l, b.href);
    }
  }
  if (!kandidaten.size) return;

  // Hoofdbronnen eerst; binnen dezelfde groep de langst niet gecontroleerde.
  const hoofd = new Set(clusters.map((k) => normLink(k.c[0]?.href || "")));
  const volgorde = [...kandidaten].sort(([a], [b]) =>
    Number(hoofd.has(b)) - Number(hoofd.has(a)) || (st.artAt![a] || 0) - (st.artAt![b] || 0));

  const direct: Job[] = [], jina: Job[] = [];
  // Laat ruimte voor nieuwe artikelen in de leesVerder-fase (Jina: 20 per minuut).
  const jinaMax = Math.max(0, Math.min(8, 16 - (c.jinaGebruikt || 0)));
  for (const [l, url] of volgorde) {
    if (st.artJ[l] && st.artVrij?.[l] !== 1 && st.artVrij?.[l] !== -1 && jinaHostToegestaan(url)) {
      if (jina.length < jinaMax) jina.push({ url, kind: "artj" });
    } else if (direct.length < MAX_DIRECT) {
      const oud = st.artVrij?.[l] === undefined && st.art[l]?.length && !primairVan(url);
      direct.push({ url, kind: "art", ...(oud ? { oudeExtractie: true } : {}) });
    }
  }

  const haalBatch = async (jobs: Job[], naam: string): Promise<Res[]> => {
    if (!jobs.length) return [];
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 60_000);
    try {
      const resp = await env.FETCHER.get(env.FETCHER.idFromName(naam)).fetch("https://do/f", {
        method: "POST", body: JSON.stringify({ jobs, since }), signal: ac.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json() as Res[];
      if (!Array.isArray(data)) throw new Error("ongeldig antwoord");
      return data;
    } catch (e: any) {
      console.error("artikelen verversen mislukt:", String(e?.message || e).slice(0, 80));
      return [];
    } finally { clearTimeout(timer); }
  };

  const haal = async (jobs: Job[], fase: string): Promise<Res[]> => {
    const batches: Promise<Res[]>[] = [];
    for (let i = 0; i < jobs.length; i += VERVERS_BATCH) {
      batches.push(haalBatch(jobs.slice(i, i + VERVERS_BATCH), fase + Math.floor(i / VERVERS_BATCH)));
    }
    return (await Promise.all(batches)).flat();
  };

  const verwerk = (jobs: Job[], rs: Res[]): string[] => {
    const gevraagd = new Map(jobs.map((j) => [normLink(j.url), j]));
    const gelukt = new Set<string>();
    for (const j of jobs) {
      const l = normLink(j.url);
      st.artAt![l] = now;
      st.art![l] ??= [];
    }
    for (const r of rs) {
      if (!r || typeof r.url !== "string") continue;
      const l = normLink(r.url);
      const job = gevraagd.get(l);
      if (!job) continue;
      const viaJina = job.kind === "artj";
      if (trekArtVrijIn(c, l, r, viaJina)) continue;
      if (st.artVrij?.[l] === -1 && (viaJina || r.vrij !== true || !r.ok)) continue;
      if (r.ok === false || !Array.isArray(r.json)) continue;
      const al = r.json.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
      // Een geslaagde directe HTML-fetch mag eerder bewijs ook door een korte of lege tekst vervangen.
      if ((viaJina || !gebruikteArtikels.has(tekstHash(l))) && al.join(" ").length < 300) continue;
      gelukt.add(l);
      const oud = opgeslagenArtVersie(st, l, r.url);
      st.art![l] = al;
      merkArt(c, l, r, viaJina);
      const nieuw = opgeslagenArtVersie(st, l, r.url);
      if (viaJina) st.artJ![l] = 1;
      if (job.oudeExtractie && r.oudeArtikelKern === oud) verschuifVersie(st, l, oud, nieuw);
      else if (oud !== nieuw) markeerUitlegbron(c, l);
    }
    return jobs.filter((j) => !gelukt.has(normLink(j.url))).map((j) => j.url);
  };

  c.jinaGebruikt = (c.jinaGebruikt || 0) + jina.length;
  const jobs = [...direct, ...jina];
  const mis = verwerk(jobs, await haal(jobs, "artververs"));

  // Controleer een mislukte Reader-verversing bij de uitgever binnen het bestaande directe plafond.
  const jinaSet = new Set(jina.map((j) => j.url));
  const controle: Job[] = mis.filter((url) => {
    const l = normLink(url);
    return jinaSet.has(url) && st.artVrij?.[l] !== -1 && (gebruikteArtikels.has(tekstHash(l)) || artikelTekstCache(st, l));
  }).slice(0, MAX_DIRECT - direct.length).map((url) => ({ url, kind: "art" }));
  if (controle.length) verwerk(controle, await haal(controle, "artverversdirect"));

  // Directe ophaalpoging mislukt: zoals bij nieuwe artikelen terugvallen op r.jina.ai, binnen dezelfde limiet.
  const directSet = new Set(direct.map((j) => j.url));
  const rest = Math.max(0, jinaMax - jina.length);
  const extra: Job[] = mis.filter((url) => {
    const l = normLink(url);
    const vrij = st.artVrij?.[l];
    return directSet.has(url) && vrij !== -1 && (vrij !== 1 || artikelTekstCache(st, l).length < 300) && jinaHostToegestaan(url);
  }).slice(0, rest).map((url) => ({ url, kind: "artj" }));
  if (extra.length) {
    c.jinaGebruikt = (c.jinaGebruikt || 0) + extra.length;
    verwerk(extra, await haal(extra, "artverversjina"));
  }
}
