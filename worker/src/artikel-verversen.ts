import { gedeeldeUrl } from "../../src/primaire-bronnen";
import { trekOfficieelIn } from "./primair-run";
import { openBron } from "../../src/open-bronnen";
import type { RunCtx } from "./run-ctx";
import { normLink } from "../../src/linknorm";
import { jinaHostToegestaan } from "./jina-hosts";
import { externeUrl } from "./url";
import type { Job, Res } from "./ophalen";
import { bronTekstKern } from "./verificatie";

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
  const clusters = [...new Set([...c.clusters, ...(c.routineClusters || []).map((r) => r.k)])];
  // Eerst de hoofdbron van elk bericht, daarna aanvullende bronnen.
  const bronRondes = Math.max(3, ...clusters.map((k) => k.c.length));
  for (let idx = 0; idx < bronRondes; idx++) {
    for (const k of clusters) {
      if (k.cat === "politiek") continue;
      const b = k.c[idx];
      if (idx >= 3 && !gedeeldeUrl(b?.href)) continue;
      if (!b || openBron(b.href) || externeUrl(b.href) === null) continue;
      const u = new URL(b.href);
      if (SOCIAAL.test(u.hostname + u.pathname)) continue;
      const l = normLink(b.href);
      if (!(l in st.art) || kandidaten.has(l)) continue;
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
    if (st.artJ[l] && jinaHostToegestaan(url)) {
      if (jina.length < jinaMax) jina.push({ url, kind: "artj" });
    } else if (direct.length < MAX_DIRECT) direct.push({ url, kind: "art" });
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
    const gevraagd = new Set(jobs.map((j) => normLink(j.url)));
    const gelukt = new Set<string>();
    for (const j of jobs) st.artAt![normLink(j.url)] = now;
    for (const r of rs) {
      if (!r || typeof r.url !== "string") continue;
      const l = normLink(r.url);
      if (!gevraagd.has(l)) continue;
      const officieel = gedeeldeUrl(r.url);
      if (officieel && r.auteursrecht) {
        trekOfficieelIn(c, r.url);
        gelukt.add(l);
        continue;
      }
      if ((r.ok === false && !(officieel && (r.status === 404 || r.status === 410))) || !Array.isArray(r.json)) continue;
      const al = r.json.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
      if (!officieel && al.join(" ").length < 300) continue;
      gelukt.add(l);
      const oud = artikelTekstCache(st, l);
      st.art![l] = al;
      if (oud && bronTekstKern(oud) !== bronTekstKern(al.join(" "))) {
        // Verouderde uitgebreide uitleg niet blijven tonen.
        for (const k of clusters) {
          if (k.c.some((b, idx) => (idx < 3 || officieel) && normLink(b.href) === l) && st.diep) {
            for (const b of k.c) delete st.diep[normLink(b.href)];
          }
        }
      }
    }
    return jobs.filter((j) => !gelukt.has(normLink(j.url))).map((j) => j.url);
  };

  c.jinaGebruikt = (c.jinaGebruikt || 0) + jina.length;
  const jobs = [...direct, ...jina];
  const mis = verwerk(jobs, await haal(jobs, "artververs"));

  // Directe ophaalpoging mislukt: zoals bij nieuwe artikelen terugvallen op r.jina.ai, binnen dezelfde limiet.
  const directSet = new Set(direct.map((j) => j.url));
  const rest = Math.max(0, jinaMax - jina.length);
  const extra: Job[] = mis.filter((url) => directSet.has(url) && jinaHostToegestaan(url)).slice(0, rest).map((url) => ({ url, kind: "artj" }));
  if (extra.length) {
    c.jinaGebruikt = (c.jinaGebruikt || 0) + extra.length;
    const rs = await haal(extra, "artverversjina");
    verwerk(extra, rs);
    for (const r of rs) {
      if (r && typeof r.url === "string" && Array.isArray(r.json) && r.json.filter((x: unknown) => typeof x === "string").join(" ").length >= 300) {
        const l = normLink(r.url);
        if (extra.some((j) => normLink(j.url) === l)) st.artJ![l] = 1;
      }
    }
  }
}
