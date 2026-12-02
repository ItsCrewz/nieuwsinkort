import { instagramToegestaan, rechtVoorHost } from "../../src/bronrechten";
import { linkId } from "../../src/artikelid";
import { relevantePunten, verzamelUrl, invoerBijKop } from "../../src/puntenrelevantie";
import { videomoment, videoToegestaan, zonderGisteren } from "./videomoment";
import { berekenBody, etag } from "../../functions/data.json";
import { somStand, kopieStand, verschilStand, telOp, groqTokens, type LlmState } from "./llm";
import { llmTimeoutMs } from "../../src/llm-aanroep";
// nieuwsinkort-uur: elke 5 minuten (06:00–23:00 Amsterdam; zwaardere bronnen elke 15 of 30 minuten, zie tier.ts) feeds ophalen, samenvatten met Workers AI en in KV zetten.
// De Pages Function /data.json voegt dit samen met de data.json van de routine.
// Free plan: de cron zelf doet bijna niets (10 ms CPU); het werk gebeurt in Durable Objects (30 s CPU per verzoek)
// en het ophalen wordt verdeeld over meerdere Fetcher-DO's (elk max 50 externe verzoeken).
import { publicatieTijd, vanVandaag, nieuwsteTijd } from "../../src/vandaag";
import { ams, midnight } from "../../src/tijd";
import { begrensOg, schrijfRun, uurFout } from "../../src/kv";
import { bewaakteRun } from "./run-status";
import { batchesOphalen, foutcode, type Broncode, type Bronfout } from "./bronfouten";
import { maakTel, voegTellerToe, legeRun, moetSchrijven, moetPubliceren, publiceerInterval, leesKvDag, telKvDag, MEER_MIN_MS, bewaarKvStand, uurInhoudVandaag, leesState, schrijfState, kvStateWint, herstelBasis, onvolledigMelding, leesStateRest, ruimOg, ogVers, ruimIg, DAG_MS, IG_TTL_MS, type Tel, type KvStand, type OgCache, type IgCache } from "./opslag";
import { DurableObject } from "cloudflare:workers";
import { parseFeed, type Entry } from "./parse";
import { buildWeer, BR_URL, OM_URL, KNMI_VERW } from "./weer";
import { ytCanary, isYtFeed, onbereikbaar, YT_STORING_TEKST } from "./ytstoring";
import { YT_NIEUWS, ytUrl, REDDIT_SUBS, redditUrl, DUMPERT_URL, parseDumpert, parseYouTube, parseRedditVideos, soortVan, selecteerFilmpjes, ytEmbedGeblokkeerd, ytEmbedStatus, ytCombineer, type YtDiag, ytVideoId, ytNieuweControles, ytGeblokkeerdeShorts, ytBlokkades, ruimYtCache, type YtCache, igUser, igProfileUrl, igPostEmbed, parseIgProfile, igVideoUrl, igVideo, type Video } from "./videos";
import { summarize, inHetKort, simpelWeer, isPromptEcho, verdiep, telAanroepFout, type Usage, type In, type Sum, type Diep } from "./ai";
import { artikelTekst, jinaTekst } from "./artikel";
import { externeUrl, externeFetch } from "./url";
import { REDLIB, redlibPath, redlibToAtom } from "./redlib";
import { vooraf, MAX_ALARMS_PER_UUR } from "./vooraf";
import { tierVan, jobGroep, verdeelJobs, ytControleMag, type TierCache } from "./tier";
import { neemSlot, geefSlot, meetInterval, runsOver, runPlafonds, voorafTeller, uurSleutel } from "./runslot";
import { xUser, xPosts, xEntry, xVideo, xFouten, XFout, X_VIDEO } from "./x";
import { dedupVideos } from "../../src/dedup";
import { uniekeBeelden, ogImage } from "../../src/beeld";
import { isNL } from "../../src/bronlink";
import { extractief } from "./extractief";
import { isBuitenland } from "../../src/regio";
import { cluster, eenPerUitgever, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { Budget, utcDag, neuronFactor, aiFout, nieuwsNeuronen, zetDagTeller, quotaSleutel } from "./budget";
import { clusterHash, vindClusterSum } from "./clusterhash";
import { budgetTier, kiesModel, logLlmFout } from "./llmfout";
import { zuiverSom } from "./somcheck";
import { bruikbareInvoer, isWeigering } from "./weigering";
import { BATCH, bijwerkGezien, bundelBeslis, kortToegestaan } from "./bundel";
import { maakTabSam, tabTekst, tabAiRoute } from "./tabsam";
import { herindeel } from "../../src/regio";
import { herindeelSport, sportCatItem } from "./sportcat";
import { ontdubbelSport } from "./sportdubbel";
import { herindeelShow, showCat, nietAlsNieuws } from "./showcat";
import { zonderUitleg } from "../../src/uitgebreid";
import { deelIn, groepeerFilmpjes, groepSleutel, leesOpslag, type FilmIn } from "./filmgroep";

export { Budget };

export function kiesVoorAI<T>(byCat: Record<string, T[]>, tier: number, capN: number): T[] {
  const ronde = tier >= 3 ? ["nl", "nl", "haarlem"] : ["nl", "nl", "tech", "haarlem", "showbizz", "sport"];
  const pick: T[] = [];
  if (tier < 3) {
    for (const c of ["f1", "voetbal", "auto"]) {
      if (pick.length >= capN) break;
      const x = byCat[c]?.shift();
      if (x !== undefined) pick.push(x);
    }
  }
  while (pick.length < capN && ronde.some((c) => byCat[c]?.length)) {
    for (const c of ronde) {
      if (pick.length >= capN) break;
      const x = byCat[c]?.shift();
      if (x !== undefined) pick.push(x);
    }
  }
  return pick;
}

export interface Env {
  NIEUWS: KVNamespace; AI: Ai; RUNNER: DurableObjectNamespace<Runner>; FETCHER: DurableObjectNamespace<Fetcher>; BUDGET_DO: DurableObjectNamespace<Budget>;
  RUN_KEY?: string; GROQ_API_KEY?: string; MISTRAL_API_KEY?: string; MISTRAL_MAAND_TOKENS?: string; MISTRAL_TUSSENPOOS_MS?: string; SITE: string; MODEL: string; SMALL_MODEL?: string; CAP?: string; BUDGET?: string; NEURON_FACTOR?: string; LLM_TIMEOUT_MS?: string;
}
const UA = "nieuwsinkort/1.0 (+https://nieuwsinkort.pages.dev)";
const TZ = "Europe/Amsterdam";

// ---------------------------------------------------------------- tijd
const hhmm = (t: number) => ams(t).hhmm;
const datumNL = (t = Date.now()) => new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(t));

// ---------------------------------------------------------------- fetcher-DO
type Job = { url: string; kind: "feed" | "json" | "text" | "dumpert" | "reddit" | "insta" | "og" | "x" | "art" | "artj" | "ytembed" | "ytoembed"; label?: string; sub?: string; max?: number; pad?: string; alleenVideo?: boolean };
type Res = { code?: Broncode; url: string; ok: boolean; status: number; err?: string; xFout?: { fx: string; syn: string }; ms: number; via?: string; cachedAt?: number; terugvalFout?: string; ytPad?: "primair" | "fallback"; entries?: Entry[]; newest?: number | null; total?: number; videos?: Video[]; json?: any; text?: string };

export async function haalArtikelBatches(env: Env, fase: "og" | "art", batches: Job[][], since: number): Promise<{ uit: Res[]; mislukt: number[] }> {
  const mislukt: number[] = [];
  const resultaten = await Promise.all(batches.map(async (jobs, i) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ophalen = async () => {
        const antwoord = await env.FETCHER.get(env.FETCHER.idFromName(`${fase}${i}`)).fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs, since }) });
        if (!antwoord.ok) throw new Error("HTTP-fout");
        const data: unknown = await antwoord.json();
        if (!Array.isArray(data) || !data.every((r) => r && typeof r.url === "string")) throw new Error("ongeldig antwoord");
        return data as Res[];
      };
      return await Promise.race([ophalen(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 180000); })]);
    } catch {
      console.error(`fetcher-batch mislukt: fase=${fase} batch=${i}`);
      mislukt.push(i);
      return [];
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }));
  return { uit: resultaten.flat(), mislukt: mislukt.sort((a, b) => a - b) };
}

const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const igGet = (url: string) => fetch(url, { headers: { "User-Agent": IG_UA, Accept: "text/html", "Accept-Language": "nl-NL,nl;q=0.9" }, signal: AbortSignal.timeout(15000) });

// Instagram: profiel-embed -> entries (bronstats) + van vandaag de video's met hun MP4 (max 3 per account).
async function runInsta(j: Job, _since: number, t0: number, ig?: IgCache): Promise<Res> {
  const user = igUser(j.url);
  if (!user) throw new Error("onbekend Instagram-account");
  const r = await igGet(igProfileUrl(user));
  if (!r.ok) return { url: j.url, ok: false, status: r.status, err: `Instagram HTTP ${r.status}`, ms: Date.now() - t0 };
  const posts = parseIgProfile(await r.text());
  const now = Date.now();
  const entries: Entry[] = posts.map((p) => ({ t: (p.text.split("\n")[0] || `Post van @${p.user}`).slice(0, 160), l: `https://www.instagram.com/p/${p.code}/`, d: p.t || null, s: p.text.slice(0, 600), img: p.img }));
  const videos: Video[] = [];
  for (const p of posts.filter((p) => p.video && vanVandaag(p.t, now)).slice(0, j.max ?? 3)) {
    try {
      // MP4-adres per post 20 uur in DO-opslag van de Fetcher (ondertekend adres is enkele dagen geldig; geen KV-writes): alleen nieuwe reels opvragen
      const c = ig?.map[p.code];
      let mp4 = c && now - c[1] < IG_TTL_MS ? c[0] : "";
      if (!mp4) {
        const e = await igGet(igPostEmbed(p.code));
        mp4 = e.ok ? igVideoUrl(await e.text()) : "";
        if (mp4 && ig) { ig.map[p.code] = [mp4, now]; ig.vuil = true; }
      }
      if (mp4) videos.push(igVideo(p, mp4, j.label || user, hhmm));
    } catch { /* deze video overslaan */ }
  }
  return {
    url: j.url, ok: true, status: 200, ms: Date.now() - t0, total: entries.length, videos,
    newest: entries.reduce<number | null>((m, e) => (e.d && e.d <= now && (m == null || e.d > m) ? e.d : m), null),
    entries: entries.flatMap((e) => { const d = publicatieTijd(e.d, now); return d != null && vanVandaag(d, now) ? [{ ...e, d }] : []; }),
  };
}

// og:image van een artikel (alleen als de feed zelf geen foto had). Leest alleen de <head>; cachen doet de Runner (3 dagen, DO-opslag).
async function runOg(j: Job, t0: number): Promise<Res> {
  if (!externeUrl(j.url)) throw new Error("geweigerde externe URL");
  const r = await externeFetch(j.url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(8000), redirect: "follow" });
  let html = "";
  if (r.ok && r.body && /html/i.test(r.headers.get("content-type") || "html")) {
    const rd = r.body.getReader(), dec = new TextDecoder();
    while (html.length < 250000) {
      const { done, value } = await rd.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    rd.cancel().catch(() => {});
  } else r.body?.cancel().catch(() => {});
  const img = ogImage(html, r.url || j.url);
  return { url: j.url, ok: r.ok, status: r.status, ms: Date.now() - t0, text: img, ...(r.ok ? {} : { err: `HTTP ${r.status}` }) };
}

// "Lees verder": de artikeltekst zelf (alinea's, zonder AI). Browser-UA (DPG e.d. weigeren bots), max 900 kB lezen.
async function runArt(j: Job, t0: number): Promise<Res> {
  const r = await externeFetch(j.url, { headers: { "User-Agent": BR_UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8" }, signal: AbortSignal.timeout(10000), redirect: "follow" });
  if (!r.ok || !r.body || !/html/i.test(r.headers.get("content-type") || "html")) {
    r.body?.cancel().catch(() => {});
    return { url: j.url, ok: false, status: r.status, err: `HTTP ${r.status}`, ms: Date.now() - t0, json: [] };
  }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let html = "";
  while (html.length < 900000) {
    const { done, value } = await rd.read();
    if (done) break;
    html += dec.decode(value, { stream: true });
  }
  rd.cancel().catch(() => {});
  return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, json: artikelTekst(html) };
}

// Terugval voor sites die Cloudflare weigeren (DPG: AD/NU/RTL/Volkskrant/Trouw/Tweakers): r.jina.ai (Reader) leest de pagina.
async function runArtJ(j: Job, t0: number): Promise<Res> {
  if (!externeUrl(j.url)) throw new Error("geweigerde externe URL");
  const r = await fetch(`https://r.jina.ai/${j.url}`, { headers: { Accept: "text/plain", "X-Return-Format": "markdown", "X-Timeout": "15" }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) { r.body?.cancel().catch(() => {}); return { url: j.url, ok: false, status: r.status, err: `jina HTTP ${r.status}`, ms: Date.now() - t0, json: [] }; }
  const md = (await r.text()).slice(0, 400000);
  return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, via: "jina", json: jinaTekst(md) };
}

// X: fxtwitter -> syndication. Tekstposts als entries (bronstats + politiek), video's van vandaag als filmpjes.
async function runX(j: Job, _since: number, t0: number): Promise<Res> {
  const user = xUser(j.url);
  if (!user) throw new Error("onbekend X-account");
  const { posts, via, err } = await xPosts(user);
  const now = Date.now();
  const entries = posts.filter((p) => !p.mp4).map(xEntry); // tekst/foto-posts naar het nieuws, video's naar Filmpjes
  const videos = posts.filter((p) => p.mp4 && vanVandaag(p.t, now)).slice(0, j.max ?? 3).map((p) => xVideo(p, j.label || user, hhmm));
  return {
    url: j.url, ok: true, status: 200, ms: Date.now() - t0, via, ...(err ? { err } : {}), total: entries.length, videos,
    newest: entries.reduce<number | null>((m, e) => (e.d && e.d <= now && (m == null || e.d > m) ? e.d : m), null),
    entries: j.alleenVideo ? [] : entries.flatMap((e) => { const d = publicatieTijd(e.d, now); return d != null && vanVandaag(d, now) ? [{ ...e, d }] : []; }),
  };
}

const FEED_UA = "Feedly/1.0 (+http://www.feedly.com/fetcher.html; like FeedFetcher-Google)";
const HN_RSS = /^https?:\/\/news\.ycombinator\.com\/rss\/?$/;
const BR_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
// Extra headers voor de 403-retry, alleen voor uitgevers met botbescherming (#572): passende Accept per feedtype en een Referer van dezelfde uitgever
export function hostHeaders(url: string): Record<string, string> {
  let h = ""; try { h = new URL(url).hostname; } catch { return {}; }
  if (h !== "www.bleepingcomputer.com" && h !== "www.cisa.gov") return {};
  return { Accept: /\.json(\?|$)/.test(url) ? "application/json, */*;q=0.5" : "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5", Referer: `https://${h}/` };
}
async function get(url: string, timeout = 15000, ua = UA, extra: Record<string, string> = {}): Promise<Response> {
  // SRU (overheid.nl) geeft JSON terug zodra "application/json" in Accept staat: dan alleen XML vragen
  const accept = /\/sru\?/.test(url) ? "application/xml, text/xml" : "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5";
  // ORI-elastic zonder query geeft willekeurige documenten: nieuwste eerst
  if (/openraadsinformatie\.nl\/.*\/_search$/.test(url)) url += "?size=50&sort=start_date:desc&_source=name,start_date,last_discussed_at,date_modified,@type";
  return fetch(url, { headers: { "User-Agent": ua, Accept: accept, "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8", ...extra }, signal: AbortSignal.timeout(timeout), redirect: "follow" });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let redlibN = 0;
async function viaRedlib(url: string): Promise<Response | null> {
  const path = redlibPath(url); if (!path) return null;
  const start = new Date().getUTCHours() + redlibN++;
  for (let k = 0; k < 2; k++) {
    const host = REDLIB[(start + k) % REDLIB.length];
    try {
      const r = await get(`https://${host}${path}`, 10000, UA);
      if (!r.ok) continue;
      const atom = redlibToAtom(await r.text(), host);
      if (atom) return new Response(atom, { status: 200, headers: { "x-via": `redlib:${host}` } });
    } catch { /* volgende instance */ }
  }
  return null;
}

export async function runJob(j: Job, since: number, ig?: IgCache): Promise<Res> {
  const t0 = Date.now();
  let status = 0;
  try {
    if (j.kind === "ytembed" || j.kind === "ytoembed") {
      const host = (url: string, basis: string) => { try { return new URL(url, basis).hostname; } catch { return ""; } };
      let r: Response;
      let redirectHost = "";
      try {
        const ophalen = (cookie = false) => fetch(j.url, { headers: cookie ? { Referer: "https://nieuwsinkort.nl/", Cookie: "CONSENT=YES+; SOCS=CAI" } : { Referer: "https://nieuwsinkort.nl/" }, signal: AbortSignal.timeout(5000), redirect: "manual" });
        r = await ophalen();
        if (j.kind === "ytoembed") return { url: j.url, ok: r.ok, status: r.status, ms: Date.now() - t0 };
        let html = r.ok ? await r.text() : "";
        if (r.status >= 300 && r.status < 400) redirectHost = host(r.headers.get("Location") || "", j.url);
        const consent = redirectHost === "consent.youtube.com" || /<title[^>]*>[^<]*consent/i.test(html) || /consent\.youtube\.com/i.test(html);
        if (consent) {
          r = await ophalen(true);
          html = r.ok ? await r.text() : "";
          if (r.status >= 300 && r.status < 400) redirectHost = host(r.headers.get("Location") || "", j.url);
        }
        const gevonden = ytEmbedStatus(html);
        const reden = r.status >= 300 && r.status < 400 ? "redirect" : gevonden ? `status:${gevonden}` : "geen-status";
        return { url: j.url, ok: r.ok, status: r.status, ms: Date.now() - t0, json: { geblokkeerd: r.ok ? ytEmbedGeblokkeerd(html) : null, status: gevonden, titel: (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "").trim().slice(0, 100), host: r.url ? host(r.url, j.url) : "", redirectHost, reden } };
      } catch (e: any) {
        return { url: j.url, ok: false, status: 0, ms: Date.now() - t0, json: { redirectHost, reden: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "fout" } };
      }
    }
    if (j.kind === "insta") return instagramToegestaan(igUser(j.url)) ? await runInsta(j, since, t0, ig) : { url: j.url, ok: false, status: 403, err: "bronrechten ontbreken", ms: 0 };
    if (j.kind === "og") return await runOg(j, t0);
    if (j.kind === "art") return await runArt(j, t0);
    if (j.kind === "artj") return rechtVoorHost(j.url, "jina") ? await runArtJ(j, t0) : { url: j.url, ok: false, status: 403, err: "bronrechten ontbreken", ms: 0 };
    if (j.kind === "x") return await runX(j, since, t0);
    // news.ycombinator.com/rss geeft 419 aan Cloudflare-IP's: dezelfde HN-lijst via hnrss.org (werkt wel)
    const u = HN_RSS.test(j.url) ? "https://hnrss.org/best" : j.url;
    // Reddit: RSS met een feedlezer-UA (Feedly) wordt wél doorgelaten; bot/browser-UA krijgt 429/403 vanaf Cloudflare
    const ua1 = j.kind === "reddit" ? FEED_UA : UA;
    let r = await get(u, 15000, ua1).catch(async () => { await sleep(1500); return get(u, 20000, ua1); }); // 1x opnieuw bij time-out/netwerkfout
    // De officiële uploads-playlist hoort bij hetzelfde kanaal; iedere run probeert eerst de kanaalfeed.
    const uploads = j.kind === "feed" ? /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=UC([A-Za-z0-9_-]+)$/.exec(j.url) : null;
    let ytPad: Res["ytPad"] = uploads && r.ok ? "primair" : undefined;
    if (uploads && (r.status === 404 || (r.status >= 500 && r.status < 600))) {
      r = await get(`https://www.youtube.com/feeds/videos.xml?playlist_id=UU${uploads[1]}`, 15000, ua1);
      if (r.ok) ytPad = "fallback";
    }
    // 403/429: nog één keer rustig; Reddit via old.reddit, anderen met een gewone browser-UA
    if (r.status === 403 || r.status === 429) {
      if (j.kind === "reddit") {
        await sleep(5000); r = await get(u.replace("://www.reddit.com", "://old.reddit.com"), 15000, FEED_UA);
        // daarna Redlib: 2 instances per bron, per uur roterend; alleen een pagina met echte posts telt
        if (!r.ok) { const rl = await viaRedlib(u); if (rl) r = rl; }
      }
      else { await sleep(1500); r = await get(u, 15000, BR_UA, hostHeaders(u)); }
    }
    if (uploads && r.ok && !ytPad) ytPad = "primair";
    status = r.status;
    if (!r.ok) return { url: j.url, ok: false, status, code: "SRC_HTTP", err: `HTTP ${status}`, ms: Date.now() - t0 };
    const body = await r.text();
    const base: Res = { url: j.url, ok: true, status, ms: 0, ...(ytPad ? { ytPad } : {}) };
    if (j.kind === "json") base.json = JSON.parse(body);
    else if (j.kind === "text") base.text = body.length > 400000 ? body.slice(0, 400000) : body;
    else if (j.kind === "dumpert") base.videos = parseDumpert(body, hhmm);
    else {
      if (!body.trim()) return { url: j.url, ok: false, status, code: "SRC_EMPTY", err: "lege respons", ms: Date.now() - t0 };
      if (/^\s*<!doctype html|^\s*<html/i.test(body.slice(0, 300))) throw new Error("HTML i.p.v. feed");
      const all = parseFeed(body, j.url, j.pad);
      const now = Date.now();
      base.total = all.length;
      base.newest = all.reduce<number | null>((m, e) => (e.d && e.d <= now && (m == null || e.d > m) ? e.d : m), null);
      base.entries = all.flatMap((e) => { const d = publicatieTijd(e.d, now); return d != null && vanVandaag(d, now) ? [{ ...e, d }] : []; });
      if (/youtube\.com\/feeds/.test(j.url)) base.videos = parseYouTube(body, j.label || "YouTube", since, hhmm);
      if (j.kind === "reddit") base.videos = parseRedditVideos(body, j.sub || "", since, hhmm);
    }
    base.ms = Date.now() - t0;
    return base;
  } catch (e: any) {
    return { url: j.url, ok: false, status, code: foutcode(e, status), err: String(e?.message || e).slice(0, 120), ms: Date.now() - t0, ...(j.kind === "x" && e instanceof XFout ? { xFout: { fx: e.fx, syn: e.syn } } : {}) };
  }
}

export class Fetcher extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const { jobs, since } = (await req.json()) as { jobs: Job[]; since: number };
    const out: Res[] = new Array(jobs.length);
    // Instagram-mp4-cache (20 uur) in DO-opslag: één lezing vooraf, één schrijfactie achteraf (de pool draait parallel)
    let ig: IgCache | undefined;
    if (jobs.some((j) => j.kind === "insta")) {
      try { ig = { map: ((await this.ctx.storage.get("igcache")) as IgCache["map"] | undefined) || {}, vuil: false }; } catch { console.error("igcache lezen mislukt"); }
    }
    const reddit = jobs.map((j, i) => [j, i] as const).filter(([j]) => j.kind === "reddit");
    const rest = jobs.map((j, i) => [j, i] as const).filter(([j]) => j.kind !== "reddit");
    const pool = async () => { for (let x; (x = rest.shift()); ) out[x[1]] = await this.mem(x[0], await runJob(x[0], since, ig), since); };
    const seq = async () => { for (let k = 0; k < reddit.length; k++) { if (k) await sleep(2000); out[reddit[k][1]] = await this.mem(reddit[k][0], await runJob(reddit[k][0], since), since); } };
    await Promise.all([seq(), ...Array.from({ length: reddit.length ? 3 : 4 }, pool)]);
    if (ig?.vuil) await this.ctx.storage.put("igcache", ruimIg(ig.map, Date.now())).catch(() => console.error("igcache schrijven mislukt"));
    return Response.json(out);
  }
  // Social (X/Reddit/Instagram): laatste gelukte resultaat bewaren (DO-opslag, niet KV: geen schrijflimiet-zorgen).
  // Mislukt het ophalen, dan blijven de berichten van vandaag staan (ok blijft false, dus Bronnen zegt eerlijk "Ophalen mislukt").
  async mem(j: Job, r: Res, since: number): Promise<Res> {
    if (!["x", "reddit", "insta"].includes(j.kind)) return r;
    const key = `lg:${j.url}`;
    try {
      if (r.ok) { await this.ctx.storage.put(key, { at: Date.now(), entries: r.entries || [], videos: r.videos || [], newest: r.newest ?? null }); return r; }
      const c: any = await this.ctx.storage.get(key);
      if (c && c.at >= since) return { ...r, cachedAt: c.at, entries: c.entries, videos: c.videos, newest: c.newest };
    } catch { /* opslag optioneel */ }
    return r;
  }
}

// ---------------------------------------------------------------- clusteren
// ---------------------------------------------------------------- runner-DO
const NIET_ALS_NIEUWS = new Set(["burgernet", "gemeenteraadhaarlem"]);
const BEKENDMAKING_HINTS = /raadsbesluit|collegebesluit|verordening|verkeersbesluit|omgevingsplan|bestemmingsplan|apv|referendum|parkeer|evenement|sluiting|aanwijzing|exploitatie/i;
const NEWS_CATS = ["nl", "tech", "haarlem", "showbizz", "politiek", "voetbal", "f1", "auto"];

type State ={ llm?: LlmState; okAt?: Record<string, string>; kortAt?: number; /** eerst gezien (ms) per cluster zonder samenvatting, voor het bundelen van AI (#453) */ aiGezien?: Record<string, number>; /** clusters waarvan de AI-som na de herpoging nog afgekeurd werd (#476): sleutel → tijdstip (ms); die gaan extractief en kosten geen AI meer, tot ze na 24 uur vervallen */ somAfgekeurd?: Record<string, number>; datum: string; /** UTC-dag van de neuronenteller (Cloudflare reset 00:00 UTC) */ neuronDag?: string; /** tijdstip (ms) van deze state; KV-kopie met nieuwer stAt wint van DO-opslag */ stAt?: number; neurons: number; calls: number; inTok?: number; outTok?: number; geschat?: number; foutN?: number; sums: Record<string, Sum & { at: number }>; links: Record<string, string>; hashes?: Record<string, string>; kortHash?: string; kort?: string; weerHash?: string; weerTxt?: string; runs: number;
  ytEmbed?: YtCache;
  /** artikeltekst per link (normLink); [] = niets bruikbaars/geweigerd */ art?: Record<string, string[]>;
  /** al via r.jina.ai geprobeerd */ artJ?: Record<string, 1>;
  /** uitgebreide uitleg per bericht (sleutel = normLink van de eerste bron) */ diep?: Record<string, Diep & { at: number }> };

export class Runner extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    // Alleen /run start een run; /info leest (vooraf-log en tellers uit DO-opslag), al het andere is 404 zonder run.
    if (u.pathname === "/info") return Response.json({ vooraf: (await this.ctx.storage.get<any>("vooraf"))?.laatst ?? null, tellers: (await this.ctx.storage.get<unknown[]>("tellers")) || [] });
    if (u.pathname !== "/run") return new Response("onbekend", { status: 404 });
    const force = u.searchParams.get("force") === "1", geplandP = u.searchParams.get("gepland"), geplandTijd = geplandP && /^\d{10,15}$/.test(geplandP) ? +geplandP : undefined;
    // Reserveer vóór de run; gelijktijdige force-verzoeken mogen niet door de limiet glippen.
    const nu = Date.now();
    const tel = maakTel(this.env.NIEUWS, this.ctx.storage);
    const opslag = tel.opslag as DurableObjectStorage;
    const slot = await this.ctx.blockConcurrencyWhile(async () => {
      const laatst = await opslag.get<number>("laatsteRun");
      if (force && laatst !== undefined && nu - laatst < 10 * 60e3) return "te-snel" as const;
      if (!await neemSlot(opslag, nu)) return "bezig" as const;
      await opslag.put("laatsteRun", nu);
      // interval uit de werkelijke afstand tussen geplande runs; een handmatige (force)run hergebruikt het laatste interval en verschuift de meting niet
      let interval = (await opslag.get<number>("runInterval")) ?? 60;
      if (!force) {
        interval = meetInterval(await opslag.get<number>("vorigeRunStart"), nu);
        await opslag.put("vorigeRunStart", nu);
        await opslag.put("runInterval", interval);
      }
      return interval;
    });
    // geweigerd verzoek is geen mislukte run: telt niet mee in de faalreeks
    if (slot === "te-snel") return Response.json({ ok: false, err: "Laatste run minder dan 10 minuten geleden" }, { status: 429 });
    if (slot === "bezig") return Response.json({ ok: false, overgeslagen: "vorige run nog bezig" }, { status: 409 });
    let res: Response;
    // KV-kopie van run-status: bij een andere faalreeks/laatste fout, anders hooguit elke 50 minuten (de DO-opslag blijft elke run bijwerken)
    const kvBeleid = {
      mag: async (s: { faalReeks: number; laatsteFout: string | null }, oud: { faalReeks: number; laatsteFout: string | null }) => s.faalReeks !== oud.faalReeks || s.laatsteFout !== oud.laatsteFout || moetSchrijven(((await opslag.get<KvStand>("kvstand")) || {})["run-status"], undefined, Date.now()),
      gedaan: () => bewaarKvStand(opslag, { "run-status": { at: Date.now() } }),
    };
    let bronfouten: Bronfout[] = [];
    try { res = await bewaakteRun(() => this.run(force, slot, tel, geplandTijd, (f) => { bronfouten = f; }), opslag, tel.kv, kvBeleid, () => bronfouten); }
    finally { await geefSlot(opslag, nu).catch(() => console.error("run-slot vrijgeven mislukt")); }
    await telKvDag(this.ctx.storage, utcDag(Date.now()), tel.kvN()).catch(() => console.error("kv-dagteller opslaan mislukt"));
    // lege succesrun zichtbaar maken (#478): alleen in het bestaande tellerregel-object, geen extra opslag-write
    const uitkomst: any = await res.clone().json().catch(() => null), leeg = legeRun(uitkomst);
    if (leeg) console.warn("LEGE RUN: success zonder effect");
    await voegTellerToe(this.ctx.storage, { at: new Date().toISOString(), soort: "run", kv: tel.kvN(), doWrites: tel.doN(), ...(leeg ? { leeg: true as const } : {}) }).catch(() => console.error("tellers opslaan mislukt"));
    return leeg ? Response.json({ ...uitkomst, leeg: true }, { status: res.status }) : res;
  }

  async alarm() {
    const tel = maakTel(this.env.NIEUWS, this.ctx.storage), env = { ...this.env, NIEUWS: tel.kv } as Env, opslag = tel.opslag as DurableObjectStorage;
    const A = ams(), U = utcDag(), BUDGET = +(env.BUDGET || 9000) / neuronFactor(env.NEURON_FACTOR);
    const uurNu = uurSleutel(Date.now());
    const k: any = (await opslag.get("vooraf")) || { uur: uurNu, n: 0 };
    if (k.uur !== uurNu || k.n >= MAX_ALARMS_PER_UUR) return;
    // eerlijk deel per run van wat er tot 85% nog over is na de nieuwsreserve, x1.5 (begin van de dag inhalen)
    const st: any = (await leesStateRest(opslag).catch(() => null)) ?? await env.NIEUWS.get("state", "json").catch(() => null); // DO-state; KV alleen vóór de eerste run na de overstap
    const vidN = +((await env.NIEUWS.get(`vid-neurons:${U}`).catch(() => null)) || 0) || 0;
    const used = nieuwsNeuronen(st, U) + vidN;
    const runsLeft = Math.max(1, 23 - A.h + 1);
    const vrij = 0.85 * BUDGET - used - Math.max(0, 23 - A.h) * 260;
    const perAlarm = Math.max(0, Math.min(1200, (vrij / runsLeft) * 1.5));
    const ks: KvStand = (await opslag.get("kvstand")) || {}, wijz: KvStand = {};
    let r: any = { overgeslagen: "geen budget", vrij: Math.round(vrij) };
    if (perAlarm >= 40) {
      try { r = await vooraf(env, perAlarm, ks["sv-klaar"] && ks["sv-klaar"].h ? { h: ks["sv-klaar"].h!, at: ks["sv-klaar"].at } : null); } catch (e: any) { r = { fout: String(e?.message || e).slice(0, 200) }; }
    }
    const sv0 = r.svKlaar; delete r.svKlaar;
    if (sv0?.geschreven) wijz["sv-klaar"] = { at: Date.now(), h: sv0.h };
    if (r.klaar !== undefined) {
      try {
        const [statR, uur, sv] = await Promise.all([
          fetch(`${env.SITE.replace(/\/$/, "")}/data.json?statisch=1`, { headers: { "User-Agent": UA } }),
          env.NIEUWS.get("uur", "json"), env.NIEUWS.get("sv-klaar", "json"),
        ]);
        if (statR.ok && uur) {
          const stat = await statR.json() as any;
          if (Array.isArray(stat?.items)) stat.items = stat.items.filter((i: any) => !isWeigering(i));
          const uurData = uur as any;
          if (Array.isArray(uurData?.items)) uurData.items = uurData.items.filter((i: any) => !isWeigering(i));
          const body = await berekenBody(stat, uur, sv);
          const tag = await etag(body), h = `${ams().iso}|${await etag(await berekenBody(zonderGisteren(stat), zonderGisteren(uurData), sv))}`;
          // alleen schrijven als de etag anders is (of de vorige write 24 uur of ouder is)
          if (moetSchrijven(ks["data-vooraf"], h, Date.now(), DAG_MS)) {
            await env.NIEUWS.put("data-vooraf", `${ams().iso}\n${tag}\n${body}`);
            wijz["data-vooraf"] = { at: Date.now(), h };
          }
        }
      } catch { console.error("KV-schrijffout data-vooraf na video-alarm"); }
    }
    k.n++; k.laatst = { ...r, perAlarm: Math.round(perAlarm), used: Math.round(used), at: new Date().toISOString() };
    await opslag.put("vooraf", k); // het vooraf-log staat alleen nog in DO-opslag (Worker /status leest het via /info)
    await bewaarKvStand(opslag, wijz).catch(() => console.error("kvstand opslaan mislukt"));
    console.log("vooraf", JSON.stringify(k.laatst));
    if (r.nogTeDoen > 0 && r.stop !== "dagbudget" && r.stop !== "run-budget" && k.n < MAX_ALARMS_PER_UUR) await this.ctx.storage.setAlarm(Date.now() + 5 * 60e3);
    await telKvDag(this.ctx.storage, utcDag(Date.now()), tel.kvN()).catch(() => console.error("kv-dagteller opslaan mislukt"));
    await voegTellerToe(this.ctx.storage, { at: new Date().toISOString(), soort: "alarm", kv: tel.kvN(), doWrites: tel.doN() }).catch(() => console.error("tellers opslaan mislukt"));
  }

  // Groq-verbruik van deze run (#431): wordt bij een mislukte run apart in `state.llm` bijgeschreven, anders gaat het verloren met `st`.
  private llmBewaar: (() => Promise<void>) | null = null;
  async run(force: boolean, interval = 60, tel: Tel = maakTel(this.env.NIEUWS, this.ctx.storage), geplandTijd?: number, meldBronfouten: (fouten: Bronfout[]) => void = () => {}) {
    this.llmBewaar = null;
    try { return await this.runBinnen(force, interval, tel, geplandTijd, meldBronfouten); }
    catch (e) { await this.bewaarLlm(); throw e; }
    finally { this.llmBewaar = null; }
  }
  private async bewaarLlm() { await this.llmBewaar?.(); }
  /** Schrijft het verbruik van een mislukte run bij in de state in DO-opslag; de KV-kopie volgt de 50-minutenregel. */
  private async bewaarLlmDo(tel: Tel, voor: LlmState, na: LlmState, klaar: { stAt: number; llm: string } | null = null): Promise<boolean> {
    const status = { volledig: true };
    try {
      const g = await leesState(tel.opslag);
      // basis als in runBinnen: wint de KV-kopie (halve DO-write), dan die als basis en alle DO-delen opnieuw schrijven
      const kv = g ? await tel.kv.get("state", "json").catch(() => null) : null;
      const kvWint = !!g && kvStateWint(g.st, kv, g.at);
      if (g?.onvolledig && !kvWint) console.error(onvolledigMelding(kv));
      const st = !g ? await tel.kv.get("state", "json") : kvWint ? (g.onvolledig ? herstelBasis(g.st, kv) : kv) : g.st;
      if (!st) return false;
      const vorige = kvWint ? Object.fromEntries(Object.keys(g!.json).map((k) => [k, ""])) : g?.json || {};
      // het verschil van deze run staat er al in (st:llm lukte, daarna faalde st:at/KV): niet nog een keer bijtellen
      if (klaar && st.stAt === klaar.stAt && JSON.stringify(st.llm || {}) === klaar.llm) return true;
      telOp(st.llm ||= {}, verschilStand(voor, na));
      await schrijfState(tel.opslag, st, vorige, status);
      // ingekorte DO-state: de commit-markering meteen wissen, vóór de KV-put; faalt die, dan blijft de oude KV-kopie winnen
      if (!status.volledig) await tel.opslag.delete("st:at");
      const ks: KvStand = (await tel.opslag.get("kvstand")) || {}, nu = Date.now();
      // ingekorte DO-state (te groot deel): KV direct volledig bijschrijven en de commit-markering wissen, zodat de volgende run de KV-kopie kiest
      if (!status.volledig || moetSchrijven(ks.state, undefined, nu)) { await tel.kv.put("state", JSON.stringify(st)); await bewaarKvStand(tel.opslag, { state: { at: nu } }); }
      return true;
    } catch (x) {
      console.error("opslagfout state (llm)", x);
      if (!status.volledig) await tel.opslag.delete("st:at").catch(() => {}); // best-effort: een onvolledige state houdt geen geldige markering
      return false;
    }
  }
  private async runBinnen(force: boolean, interval: number, tel: Tel, geplandTijd: number | undefined, meldBronfouten: (fouten: Bronfout[]) => void) {
    // KV en DO-opslag lopen via de tellende proxy's van deze run (meta.kvWritesRun, tellerregel)
    const env = { ...this.env, NIEUWS: tel.kv } as Env, opslag = tel.opslag as DurableObjectStorage, T0 = Date.now(), now = Date.now(), A = ams(now), U = utcDag(now), since = midnight(now);
    // BUDGET / NEURON_FACTOR: de echte Cloudflare-teller kan hoger staan dan onze schatting (docs/ai-budget.md)
    const model = env.MODEL, CAP = +(env.CAP || 40), FACTOR = neuronFactor(env.NEURON_FACTOR), BUDGET = +(env.BUDGET || 9000) / FACTOR;
    const site = env.SITE.replace(/\/$/, "");
    const [bronnenR, staticR, geladen] = await Promise.all([
      fetch(`${site}/bronnen.json?t=${now}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }),
      fetch(`${site}/data.json?statisch=1&t=${now}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }).catch(() => new Response(null, { status: 503 })),
      leesState(opslag),
    ]);
    // state staat primair in DO-opslag; de KV-kopie wordt alleen gelezen en wint bij nieuwere inhoud (terugrollen naar de vorige Worker, of een mislukte DO-write), zie kvStateWint
    const kvState = (await env.NIEUWS.get("state", "json").catch(() => null)) as State | null;
    const kvWint = !geladen || kvStateWint(geladen.st, kvState, geladen.at);
    if (geladen?.onvolledig && !kvWint) console.error(onvolledigMelding(kvState));
    const stateRaw: State | null = kvWint ? (geladen?.onvolledig ? herstelBasis(geladen.st, kvState) : kvState) ?? geladen?.st ?? null : geladen!.st;
    // KV-state gebruikt: alle delen opnieuw schrijven (lege vorige tekst = verschilt altijd) en DO-delen die KV niet kent wissen
    const vorigeDelen = kvWint ? Object.fromEntries(Object.keys(geladen?.json || {}).map((k) => [k, ""])) : geladen!.json;
    const bronnen: any = await bronnenR.json();
    const stat: any = staticR.ok ? await staticR.json().catch(() => null) : null;
    if (Array.isArray(stat?.items)) stat.items = stat.items.filter((i: any) => !isWeigering(i));
    // cache per Amsterdamse dag, neuronenteller per UTC-dag: de teller loopt door over de Amsterdamse datumgrens
    const st: State = stateRaw && stateRaw.datum === A.iso ? stateRaw : { datum: A.iso, neurons: stateRaw?.neurons || 0, calls: stateRaw?.calls || 0, inTok: stateRaw?.inTok, outTok: stateRaw?.outTok, geschat: stateRaw?.geschat, foutN: stateRaw?.foutN, neuronDag: stateRaw?.neuronDag ?? stateRaw?.datum, sums: stateRaw?.sums || {}, links: {}, hashes: stateRaw?.hashes || {}, runs: 0, okAt: stateRaw?.okAt || {} };
    st.ytEmbed = ruimYtCache(stateRaw?.ytEmbed, now);
    zetDagTeller(st, U);
    st.llm ||= stateRaw?.llm || {};
    st.okAt ||= {};
    st.hashes ||= {};
    st.runs++;

    // ---- jobs
    const jobs = new Map<string, Job>();
    const add = (j: Job) => { if (!jobs.has(j.url)) jobs.set(j.url, j); };
    const srcFeeds: { key: string; g: string; s: any; urls: string[] }[] = [];
    for (const g of bronnen.groepen || []) for (const s of g.bronnen || []) {
      const urls: string[] = (s.feeds || []).map((f: any) => f.url).filter((url: string) => !!url && (!igUser(url) || instagramToegestaan(igUser(url))));
      if (!urls.length) continue;
      srcFeeds.push({ key: `${g.id}|${s.id}`, g: g.id, s, urls });
      for (const url of urls) {
        const sub = /reddit\.com\/r\/([^/]+)/.exec(url)?.[1];
        const max = s.feeds.find((f: any) => f.url === url)?.max ?? (g.id === "politiek" ? 2 : undefined);
        const pad = s.feeds.find((f: any) => f.url === url)?.pad;
        add({ url, kind: sub ? "reddit" : igUser(url) ? "insta" : xUser(url) ? "x" : "feed", sub, label: s.naam.replace(/^Instagram\s+|\s*\(Kittygram\)$/g, ""), ...(max != null ? { max } : {}), ...(typeof pad === "string" && pad ? { pad } : {}) });
      }
    }
    for (const [naam, cid] of Object.entries(YT_NIEUWS)) add({ url: ytUrl(cid), kind: "feed", label: naam });
    for (const sub of REDDIT_SUBS) add({ url: redditUrl(sub), kind: "reddit", sub });
    for (const [u, naam] of Object.entries(X_VIDEO)) add({ url: `https://x.com/${u}`, kind: "x", label: naam, alleenVideo: true });
    // reddit-URL uit bronnen.json kan ?t=day zonder sub-label zijn: label alsnog zetten
    for (const j of jobs.values()) if (j.kind === "reddit") j.sub ||= /reddit\.com\/r\/([^/]+)/.exec(j.url)?.[1];
    add({ url: DUMPERT_URL, kind: "dumpert" });
    add({ url: BR_URL, kind: "json" }); add({ url: OM_URL, kind: "json" });
    add({ url: KNMI_VERW, kind: "text" });

    const all = [...jobs.values()];
    const reddit = all.filter((j) => j.kind === "reddit"), insta = all.filter((j) => j.kind === "insta"), xj = all.filter((j) => j.kind === "x");
    const rest = all.filter((j) => !["reddit", "insta", "x"].includes(j.kind) && jobGroep(j) === "core"), restYt = all.filter((j) => !["reddit", "insta", "x"].includes(j.kind) && jobGroep(j) !== "core");
    const batches: Job[][] = [reddit];
    // X apart en vast verdeeld (zelfde DO = zelfde 'laatst gelukt'-geheugen): 1 verzoek per account, terugval 1 extra
    for (let i = 0; i < xj.length; i += 15) batches.push(xj.slice(i, i + 15));
    // Instagram apart: per account 1 profiel + max 3 video-embeds = max 4 verzoeken (DO-limiet 50)
    for (let i = 0; i < insta.length; i += 10) batches.push(insta.slice(i, i + 10));
    for (let i = 0; i < rest.length; i += 30) batches.push(rest.slice(i, i + 30));
    for (let i = 0; i < restYt.length; i += 30) batches.push(restYt.slice(i, i + 30));
    // tiers (#465): core elke run, zwaar (Reddit, YouTube-feeds) elke 15 minuten, social (X, Instagram) elke 30; de rest komt uit de laatst gelukte run (tc:<url> in Runner-opslag)
    const bronTier = tierVan(geplandTijd);
    const tcCache = new Map<string, TierCache<Res>>();
    // altijd laden: ook een mislukte fetch in een 15/30-run valt terug op het tc:-resultaat van vandaag
    await Promise.all(all.filter((j) => jobGroep(j) !== "core").map(async (j) => {
      const c = await opslag.get<TierCache<Res>>(`tc:${j.url}`).catch(() => undefined);
      if (c && c.r && typeof c.at === "number") tcCache.set(j.url, c);
    }));
    const vd = verdeelJobs(all, bronTier, tcCache, since), uitvoeren = new Set(vd.uitvoeren.map((j) => j.url));
    let fetcherHoofd = 0;
    const haalBatch = async (b: Job[], naam: string): Promise<Res[]> => batchesOphalen([b], async () => {
      fetcherHoofd++;
      const stub = env.FETCHER.get(env.FETCHER.idFromName(naam));
      const r = await stub.fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: b, since }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as Res[];
    }, (url, code, ms) => ({ url, ok: false, status: 0, code, ms }));
    // #480: eerst één YouTube-feed (kanarie); bij 404/5xx slaan we de rest van de YouTube-feeds deze run over.
    // Alleen de overige YouTube-feeds wachten op de kanarie: alle andere batches vertrekken er direct naast.
    const isYt = (j: Job) => j.kind === "feed" && isYtFeed(j.url);
    const haalNietYt = async () => (await Promise.all(batches.map(async (b0, i) => {
      const b = b0.filter((j) => uitvoeren.has(j.url) && !isYt(j));
      if (!b.length) return [] as Res[];
      const naam = b[0].kind === "reddit" ? "reddit" : b[0].kind === "x" ? `x${i}` : b[0].kind === "insta" ? `ig${i}` : `f${i}`;
      return haalBatch(b, naam);
    }))).flat();
    let ytStoringUrls = new Set<string>(), ytStoring: { status: number; overgeslagen: number } | null = null;
    const haalYt = async () => {
      const yk = await ytCanary(vd.uitvoeren, (js) => haalBatch(js, "ytc"));
      ytStoring = yk.storing;
      if (yk.storing) {
        ytStoringUrls = new Set([...yk.canary.map((r) => r.url), ...yk.overslaan.map((j) => j.url)]);
        console.warn(`YouTube-feedstoring: canary HTTP ${yk.storing.status}, ${yk.storing.overgeslagen} feeds overgeslagen`);
      }
      const ytSkipRes: Res[] = yk.overslaan.map((j) => ({ url: j.url, ok: false, status: 0, err: "YouTube-feedstoring", ms: 0 }));
      const ytBatches: Job[][] = [];
      // Ook een netwerkherpoging en een 403/429-herpoging kosten subrequests.
      for (let i = 0; i < yk.rest.length; i += 12) ytBatches.push(yk.rest.slice(i, i + 12));
      const ytRest = (await Promise.all(ytBatches.map((b, i) => haalBatch(b, `fy${i}`)))).flat();
      return [...yk.canary, ...ytSkipRes, ...ytRest];
    };
    const [gehaaldAnder, gehaaldYt] = await Promise.all([haalNietYt(), haalYt()]);
    const gehaald = [...gehaaldYt, ...gehaaldAnder];
    meldBronfouten(gehaald.filter((r) => !r.ok).map((r) => ({ url: r.url, code: r.code || foutcode(r.err || "", r.status), ms: r.ms || 0, ...(r.status ? { status: r.status } : {}) })));
    const nieuwsUrls = new Set(srcFeeds.flatMap((f) => f.urls));
    if (nieuwsUrls.size && !gehaald.some((r) => nieuwsUrls.has(r.url) && r.ok)) throw new Error("Geen nieuwsbron bereikbaar; vorige data behouden");
    const xUrls = new Set(xj.map((j) => j.url));
    const xDiagnose = xFouten(gehaald.filter((r) => xUrls.has(r.url)));
    if (xDiagnose.length) console.warn(`X-accounts mislukt: ${xDiagnose.map((f) => f.account).join(", ")}`);
    // laatste gelukte resultaat van niet-core bronnen bewaren voor de runs waarin ze overgeslagen worden (alleen DO-opslag, geen KV)
    const tcNieuw: Record<string, TierCache<Res>> = {};
    for (const r of gehaald) if (r.ok && !(r.url in tcNieuw)) { const j = all.find((x) => x.url === r.url); if (j && jobGroep(j) !== "core") tcNieuw[`tc:${r.url}`] = { at: now, r }; }
    const tcSleutels = Object.keys(tcNieuw);
    for (let i = 0; i < tcSleutels.length; i += 100) await opslag.put(Object.fromEntries(tcSleutels.slice(i, i + 100).map((k) => [k, tcNieuw[k]]))).catch(() => console.error("tier-cache schrijven mislukt"));
    // mislukte niet-core fetch: tc:-resultaat van vandaag gebruiken (items, video's en bronstats blijven gelijk, de inhoudshash springt niet); de fout alleen in `laatsteFout` (buiten de hash)
    const terugval = gehaald.map((r) => {
      if (r.ok) return r;
      const j = all.find((x) => x.url === r.url), c = tcCache.get(r.url);
      return j && jobGroep(j) !== "core" && c && c.at >= since ? { ...c.r, cachedAt: c.at, terugvalFout: r.err || "geen antwoord" } as Res : r;
    });
    const results = [...terugval, ...vd.uitCache];
    const R = new Map(results.map((r) => [r.url, r]));
    const T1 = Date.now();

    // ---- bronstats
    const bronstats: Record<string, { vandaag: number | null; laatste?: string; fout?: string; ok?: string; laatsteFout?: string; storing?: boolean }> = {};
    const nowIso = new Date(now).toISOString();
    // uit de tier-cache: tijdstip van de laatste echte ophaalactie, niet "nu"
    const okVan = (ok: Res[]) => (ok.every((r) => r.cachedAt) ? new Date(Math.min(...ok.map((r) => r.cachedAt!))).toISOString() : nowIso);
    for (const f of srcFeeds) {
      const rs = f.urls.map((u) => R.get(u)).filter(Boolean) as Res[];
      const ok = rs.filter((r) => r.ok);
      const ob = onbereikbaar(rs, ytStoringUrls);
      if (!ok.length && ob.alleenYt) { bronstats[f.key] = { vandaag: null, fout: YT_STORING_TEKST, storing: true, ...(st.okAt![f.key] ? { ok: st.okAt![f.key] } : {}) }; continue; }
      if (!ok.length) { bronstats[f.key] = { vandaag: null, fout: rs.map((r) => r.err).filter(Boolean).join("; ").slice(0, 80) || "geen antwoord", ...(st.okAt![f.key] ? { ok: st.okAt![f.key] } : {}) }; continue; }
      const okTijd = okVan(ok);
      st.okAt![f.key] = okTijd;
      const seen = new Set<string>();
      let newest: number | null = null;
      for (const r of ok) {
        for (const e of r.entries || []) seen.add(normLink(e.l || e.t));
        if (r.newest && (newest == null || r.newest > newest)) newest = r.newest;
      }
      const o: any = { vandaag: seen.size, ok: okTijd };
      if (newest) o.laatste = new Date(newest).toISOString();
      if (ob.alleenYt) o.fout = YT_STORING_TEKST;
      else if (ob.fout) o.fout = `${ob.fout} van ${ob.totaal} feeds niet bereikbaar`;
      if (ob.storing) o.storing = true;
      const tf = rs.find((r) => r.terugvalFout && !ytStoringUrls.has(r.url)); if (tf) o.laatsteFout = tf.terugvalFout!.slice(0, 80);
      bronstats[f.key] = o;
    }

    // Filmpjes/Dumpert: per platform één regel in Bronnen (laatst gelukt / Ophalen mislukt)
    const vidStat = (key: string, js: Job[]) => {
      const rs = js.map((j) => R.get(j.url)).filter(Boolean) as Res[];
      if (!rs.length) return;
      const ok = rs.filter((r) => r.ok);
      const n = rs.reduce((a, r) => a + (r.videos?.length || 0), 0);
      const storing = js.some((j) => ytStoringUrls.has(j.url));
      if (storing && !ok.length) { bronstats[key] = { vandaag: null, fout: YT_STORING_TEKST, storing: true, ...(st.okAt![key] ? { ok: st.okAt![key] } : {}) }; return; }
      if (!ok.length) { bronstats[key] = { vandaag: null, fout: [...new Set(rs.map((r) => r.err).filter(Boolean))].join("; ").slice(0, 80) || "geen antwoord", ...(st.okAt![key] ? { ok: st.okAt![key] } : {}) }; return; }
      const okTijd = okVan(ok);
      st.okAt![key] = okTijd;
      const tf = rs.find((r) => r.terugvalFout && !ytStoringUrls.has(r.url));
      const ob = onbereikbaar(rs, ytStoringUrls);
      bronstats[key] = { vandaag: n, ok: okTijd, ...(ob.fout ? { fout: `${ob.fout} van ${ob.totaal} niet bereikbaar` } : storing ? { fout: YT_STORING_TEKST } : {}), ...(storing ? { storing: true } : {}), ...(tf ? { laatsteFout: tf.terugvalFout!.slice(0, 80) } : {}) };
    };
    vidStat("filmpjes|youtube", Object.values(YT_NIEUWS).map((cid) => ({ url: ytUrl(cid), kind: "feed" } as Job)));
    vidStat("filmpjes|reddit", REDDIT_SUBS.map((sub) => ({ url: redditUrl(sub), kind: "reddit" } as Job)));
    vidStat("filmpjes|instagram", insta);
    vidStat("filmpjes|x", xj);
    vidStat("dumpert|dumpert", [{ url: DUMPERT_URL, kind: "dumpert" }]);

    // ---- nieuws-kandidaten
    const cands: Cand[] = [];
    const seenL = new Set<string>();
    const buitenL = new Set<string>(); // links uit buitenlandfeeds, ook als een algemene feed ze eerder bracht
    for (const f of srcFeeds) {
      // Politiek: ook Instagram/YouTube-posts van partijen zijn 'nieuws' (eigen rubriek); andere social-bronnen niet.
      if (!NEWS_CATS.includes(f.g) || NIET_ALS_NIEUWS.has(f.s.id)) continue;
      for (const u of f.urls) {
        if (nietAlsNieuws(f.g, f.s.info || "", u)) continue; // per feed-URL: RTL Boulevard-site telt, de YouTube-feed niet
        if (/known_exploited|\.json($|\?)/.test(u)) continue;
        for (const e of [...(R.get(u)?.entries || [])].sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, f.s.feeds.find((feed: any) => feed.url === u)?.max)) {
          if (!e.t || !e.l) continue;
          if (f.s.id === "officielebekendmakingen" && !BEKENDMAKING_HINTS.test(e.t + " " + e.s)) continue;
          const k = normLink(e.l);
          if (/buitenland/i.test(u)) buitenL.add(k);
          if (seenL.has(k)) continue;
          seenL.add(k);
          cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, img: e.img });
        }
      }
    }
    let clusters = cluster(cands);
    // Een politieke post over hetzelfde verhaal hoort bij dat nieuwsbericht (rubriek van het nieuws, partij als extra bron)
    for (const k of clusters) {
      if (!k.c.some((c) => ["f1", "voetbal", "auto", "sport"].includes(c.cat))) k.cat = k.c.find((c) => c.cat !== "politiek")?.cat || "politiek";
      herindeelSport(k);
      herindeelShow(k);
    }

    // ---- wat de routine (08:00) al heeft: niet opnieuw samenvatten
    const statToday = stat && typeof stat.gegenereerd === "string" && ams(Date.parse(stat.gegenereerd)).iso === A.iso;
    const statItems: any[] = statToday ? stat.items || [] : [];
    for (const i of statItems) {
      i.cat = sportCatItem(i) || i.cat;
      i.cat = showCat({ cat: i.cat, items: (i.bronnen || []).map((b: any) => ({ href: b.href || "" })), kop: `${i.kop || ""} ${i.ai || ""}` }) || i.cat;
    }
    const statLinks = new Set(statItems.flatMap((i: any) => (i.bronnen || []).map((b: any) => normLink(b.href || ""))));
    const statTok = statItems.map((i: any) => toks(`${i.kop} ${i.ai}`));
    const covered = (k: Cluster) => k.c.some((c) => statLinks.has(normLink(c.href))) || statTok.some((t) => { const { n, j } = sim(k.tok, t); return n >= 4 && j >= 0.25; });
    const nCovered = clusters.filter(covered).length;
    clusters = clusters.filter((k) => !covered(k));

    // ---- samenvattingen: eerst per link, daarna per titel en rubriek
    // Ook een gecachete som wordt gecontroleerd (#476): een slechte telt als afwezig (en wordt binnen de normale caps opnieuw gemaakt), slechte punten vallen weg.
    const zuiver = (som: (Sum & { at: number }) | null | undefined) => som && !isWeigering(som) ? zuiverSom(som) : null;
    st.somAfgekeurd ||= {};
    const opgegeven = (k: Cluster) => !!st.somAfgekeurd![k.key];
    const ruweSumOf = (k: Cluster) => {
      for (const c of k.c) { const id = st.links[normLink(c.href)]; if (id && st.sums[id]) return st.sums[id]; }
      return vindClusterSum(st.hashes!, st.sums, k.c[0].t, k.cat, now);
    };
    const sumOf = (k: Cluster) => zuiver(ruweSumOf(k));
    // Afgekeurde gecachete som die deze run niet opnieuw gemaakt wordt: niet verdwijnen maar extractief tonen
    const slechtGecachet = (k: Cluster) => !sumOf(k) && !!ruweSumOf(k);
    // Keten-stand = Worker-stand + wat /samenvatting vandaag al via Groq gebruikte (KV groq-chat:<UTC-dag>), zodat de dagslimiet per model over beide telt.
    const groqChatKey = `groq-chat:${U}`;
    const groqChat = ((await env.NIEUWS.get(groqChatKey, "json").catch(() => null)) as LlmState | null) || {};
    const ketenStand = somStand(st.llm!, groqChat, U), ketenVoor = kopieStand(ketenStand);
    const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llmTimeoutMs: llmTimeoutMs(env.LLM_TIMEOUT_MS), llm: { sleutel: env.GROQ_API_KEY, mistralSleutel: env.MISTRAL_API_KEY, mistralMaandTokens: env.MISTRAL_MAAND_TOKENS, mistralTussenpoos: env.MISTRAL_TUSSENPOOS_MS, state: ketenStand } };
    let llmKlaar: { stAt: number; llm: string } | null = null;
    this.llmBewaar = async () => { await this.bewaarLlmDo(tel, ketenVoor, ketenStand, llmKlaar); };
    // Alleen-politiek (losse partijposts) nooit door de AI: die tonen we zoals de partij ze schrijft.
    const geweigerd = new Set(clusters.filter((k) => { const s = ruweSumOf(k); return s && isWeigering(s); }).map((k) => k.key));
    const todo = clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k) && bruikbareInvoer(k.c.slice(0, 4)));
    // ---- AI-budget in trappen (gratis = 10.000 neuronen/dag, BUDGET = eigen plafond daaronder)
    //  <70%: hoofdmodel voor alles · 70–90%: klein model, minder berichten · 90–100%: klein model, alleen NL/Haarlem · daarna: geen AI.
    // Per run hooguit 2x het eerlijke deel van wat er nog over is, zodat ook de late uren samenvattingen krijgen.
    const SMALL = env.SMALL_MODEL || "@cf/meta/llama-3.2-1b-instruct";
    // video-samenvattingen op verzoek (functions/samenvatting.ts) tellen mee in hetzelfde dagbudget
    const leesVid = async () => +((await env.NIEUWS.get(`vid-neurons:${U}`).catch(() => null)) || 0) || 0;
    let vidN = await leesVid();
    const used = () => st.neurons + vidN + usage.neurons;
    const tier = () => budgetTier(used(), BUDGET);
    // aandeel van deze run uit de tijd (interval tussen runs en minuten tot 24:00), niet uit een uuraanname
    const runsLeft = runsOver(now, interval);
    const runBudget = runPlafonds(BUDGET - st.neurons - vidN, runsLeft, interval).runBudget;
    const tier0 = tier();
    usage.kleinModel = SMALL;
    usage.magKlein = () => tier() < 4 && usage.neurons < runBudget && usage.llm?.cloudflare !== false;
    usage.magRetry = () => tier() === 1 && usage.neurons < runBudget; // retry na timeout alleen in de ruimste tier en binnen het runplafond (#873)
    let runCapped = false;
    const modelsUsed = new Set<string>();
    // prioriteit: meer bronnen eerst, dan nieuwste; eerlijk verdeeld over rubrieken
    const byCat: Record<string, Cluster[]> = {};
    for (const k of todo.sort((a, b) => b.c.length - a.c.length || Math.max(...b.c.map((c) => c.d)) - Math.max(...a.c.map((c) => c.d)))) (byCat[k.cat] ||= []).push(k);
    const capN = tier0 === 1 ? CAP : tier0 === 2 ? Math.min(CAP, 15) : tier0 === 3 ? 8 : 0;
    const pick = kiesVoorAI(byCat, tier0, capN);
    // budget op (>=100%): geen AI-aanroep, wel één eenduidige logregel per run (alleen als er werk lag)
    if (tier0 === 4 && todo.length) logLlmFout("LLM_BUDGET", "budget", "-", 0);
    // quotaOut = alleen echt op: eigen budget bereikt of een echte dagquota-fout (KV-vlag ai-quota:<UTC-dag>). Een tijdelijke fout (429/rate-limit) stopt alleen de rest van deze run.
    const quotaBekend = !!(await env.NIEUWS.get(quotaSleutel(U)).catch(() => null));
    let quotaOut = quotaBekend || st.neurons + vidN >= BUDGET, quotaReden = quotaBekend ? "dagquota" : quotaOut ? "budget" : "", tijdelijk = 0, quotaKvWrites = 0;
    const aiFoutAf = async (e: any) => {
      const soort = aiFout(e);
      if (soort === "dagquota") {
        quotaOut = true; quotaReden = "dagquota";
        if (!quotaBekend && !quotaKvWrites) { quotaKvWrites++; await env.NIEUWS.put(quotaSleutel(U), "1", { expirationTtl: 2 * 86400 }).catch((x) => console.error("KV-schrijffout ai-quota", x)); }
      } else if (soort === "tijdelijk") tijdelijk++;
    };
    // Echte Cloudflare-dagquota die Groq opving: toch quotaOut + KV-vlag, en Cloudflare wordt overgeslagen.
    const cfStand = async () => { if (usage.llm!.cloudflareFout) await aiFoutAf(usage.llm!.cloudflareFout); };
    if (quotaOut) usage.llm!.cloudflare = false;
    const modelNu = () => { const m = kiesModel(tier(), model, SMALL); modelsUsed.add(m); return m; };
    const toIn = (k: Cluster, id: number): In => {
      const cs = k.c.slice(0, 4);
      return { id, cat: k.cat, bronnen: [...new Set(cs.map((c) => c.site))], titels: [...new Set(cs.map((c) => c.t))].slice(0, 3), tekst: cs.map((c) => invoerBijKop(c.s, c.href)).join(" // ").slice(0, 900) };
    };
    // bundelen (#453): nieuwe clusters wachten op een volle batch of op de 10-minutengrens; force en interval 60 gaan direct
    st.aiGezien ||= {};
    bijwerkGezien(st.aiGezien, todo.map((k) => k.key), now);
    const bundel = bundelBeslis(st.aiGezien, pick.map((k) => k.key), now, interval, force);
    const groups: Cluster[][] = [];
    if (!bundel.uitgesteld) for (let i = 0; i < pick.length; i += BATCH) groups.push(pick.slice(i, i + BATCH));
    const doGroup = async (g: Cluster[]) => {
      if (tijdelijk) return;
      // Cloudflare op of eigen budget bereikt: met Groq-sleutel gaan de samenvattingen via Groq door (kost geen neuronen).
      if (quotaOut || used() >= BUDGET) { quotaOut = true; quotaReden ||= "budget"; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      if (usage.neurons >= runBudget) { runCapped = true; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      try {
        const afgekeurd = new Set<number>();
        const res = await summarize(env.AI, modelNu(), g.map((k, i) => toIn(k, i + 1)), usage, afgekeurd);
        g.forEach((k, i) => {
          if (afgekeurd.has(i + 1)) { st.somAfgekeurd![k.key] = now; return; } // geen som bewaren; volgende runs niet opnieuw proberen
          const s = res.get(i + 1);
          if (!s) return;
          if (isWeigering(s)) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          st.sums[id] = { ...s, at: now };
          for (const c of k.c) st.links[normLink(c.href)] = id;
          const hash = clusterHash(k.c[0].t, k.cat);
          if (hash) st.hashes![hash] = id;
        });
      } catch (e: any) {
        telAanroepFout(usage, e);
        await aiFoutAf(e);
      }
      await cfStand();
    };
    for (const groep of groups) await doGroup(groep);
    bijwerkGezien(st.aiGezien, todo.filter((k) => !sumOf(k)).map((k) => k.key), now); // klaar = niet meer bijhouden

    // ---- items opbouwen
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    const noAI = quotaOut || runCapped || bundel.uitgesteld || tijdelijk > 0 || !env.AI; // uitgesteld = zelfde terugval als een volle run
    const politiekLos = clusters.filter((k) => k.cat === "politiek").sort((a, b) => Math.max(...b.c.map((c) => c.d)) - Math.max(...a.c.map((c) => c.d))).slice(0, 40);
    // afgekeurde AI-som (#476): dezelfde extractieve route (ruw: true) als zonder AI
    const shown = clusters.filter((k) => !geweigerd.has(k.key) && (sumOf(k) || (k.cat === "politiek" ? politiekLos.includes(k) : (noAI || opgegeven(k) || slechtGecachet(k) || !bruikbareInvoer(k.c.slice(0, 4))) && extractief(k.c[0], isNL(k)))));
    // ---- filmpjes + dumpert
    let dumpert = (R.get(DUMPERT_URL)?.videos || []) as (Video & { _pub: number })[];
    dumpert = dumpert.filter((v) => vanVandaag(v._pub, now)).slice(0, 25);
    const statD = new Map<string, any>((stat?.dumpert || []).map((v: any) => [v.href, v]));
    const kortAi = (s: string) => (s.length > 140 ? s.slice(0, 137).replace(/\s+\S*$/, "") + "…" : s);
    const dOut = dumpert.map(({ _score, _pub, ...v }) => ({ ...v, t: publicatieTijd(_pub, now), tijd: hhmm(publicatieTijd(_pub, now)!), ai: statD.get(v.href)?.ai || kortAi(v.ai) }));
    const fv: Video[] = [];
    for (const [naam, cid] of Object.entries(YT_NIEUWS)) for (const v of R.get(ytUrl(cid))?.videos || []) fv.push({ ...v, ai: kortAi(v.ai), ...({ _k: naam } as any) });
    for (const sub of REDDIT_SUBS) for (const v of R.get(redditUrl(sub))?.videos || []) fv.push(v);
    for (const j of insta) for (const v of R.get(j.url)?.videos || []) fv.push(v);
    for (const j of xj) for (const v of R.get(j.url)?.videos || []) if (v.embed) fv.push({ ...v, ai: kortAi(v.ai) });
    // YouTube-kanalen van partijen/overheid (bronnen.json, Politiek): max 2 per kanaal
    const polHref = new Set<string>(); // kanalen uit de rubriek Politiek: terugvalgroep van de filmpje-indeling (#459)
    for (const f of srcFeeds) if (f.g === "politiek") for (const u of f.urls) if (/youtube\.com\/feeds/.test(u)) for (const v of (R.get(u)?.videos || []).slice(0, 2)) { polHref.add(v.href); fv.push({ ...v, ai: kortAi(v.ai) }); }
    const ytIds = [...new Set([...dOut, ...fv, ...(stat?.filmpjes || []), ...(stat?.dumpert || [])].map(ytVideoId).filter((id): id is string => !!id))];
    const ytKanaalBlokkades = ytGeblokkeerdeShorts(fv);
    const ytNieuw = ytNieuweControles(ytIds.filter((id) => !ytKanaalBlokkades.includes(id)), st.ytEmbed);
    let ytControles = 0;
    const ytDiag: YtDiag[] = [];
    const voegYtToe = (batches: Job[][]) => {
      if (!ytControleMag(bronTier)) return;
      for (const b of batches) {
        // Reserveer per controle ook ruimte voor een eventuele consent-herpoging.
        const aantal = Math.min(ytNieuw.length - ytControles, Math.floor((50 - b.length) / 3));
        for (const id of ytNieuw.slice(ytControles, ytControles + aantal)) {
          b.push({ url: `https://www.youtube-nocookie.com/embed/${id}`, kind: "ytembed" }, { url: `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`, kind: "ytoembed" });
        }
        ytControles += aantal;
      }
    };
    const verwerkYt = (rs: Res[]) => {
      for (const id of ytNieuw.slice(0, ytControles)) {
        const embed = rs.find((r) => r.url === `https://www.youtube-nocookie.com/embed/${id}`);
        const oembed = rs.find((r) => r.url === `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`);
        if (!embed && !oembed) continue;
        const diag = ytCombineer(id, embed, oembed);
        ytDiag.push(diag);
        st.ytEmbed![id] = { geblokkeerd: diag.uitkomst === "onbekend" ? null : diag.uitkomst === "geblokkeerd", at: now };
      }
      st.ytEmbed = ruimYtCache(st.ytEmbed, now);
    };
    // ---- foto's: uit de feeds; ontbreekt die bij een bron, dan og:image van het artikel (gecachet 3 dagen in DO-opslag, niet in KV)
    const ogLinks = begrensOg(shown.flatMap((k) => k.c.filter((c) => !c.img && !/instagram\.com|youtube\.com|youtu\.be|reddit\.com|x\.com|twitter\.com/.test(c.href)).slice(0, 3).map((c) => c.href).filter((h) => externeUrl(h) !== null)));
    const ogSl = (u: string) => normLink(u).slice(0, 500);
    let ogCache: OgCache = {};
    try { ogCache = (await opslag.get<OgCache>("ogcache")) || {}; } catch { console.error("ogcache lezen mislukt"); }
    // alleen onbekende (of verlopen) links naar de Fetchers; per genormaliseerde link één keer
    const ogOnbekend = [...new Map(ogLinks.filter((u) => !ogVers(ogCache, ogSl(u), now)).map((u) => [ogSl(u), u])).values()];
    const og = new Map<string, string>();
    const ogB: Job[][] = [];
    for (let i = 0; i < ogOnbekend.length; i += 30) ogB.push(ogOnbekend.slice(i, i + 30).map((url) => ({ url, kind: "og" as const })));
    voegYtToe(ogB);
    try {
      const { uit: rs } = await haalArtikelBatches(env, "og", ogB, since);
      verwerkYt(rs);
      // zelfde regels als voorheen: gelukt, 404 en 403 worden gecachet
      const ogSet = new Set(ogOnbekend);
      let nieuwOg = false;
      for (const r of rs) if (ogSet.has(r?.url) && typeof r.text === "string" && (r.ok || r.status === 404 || r.status === 403)) { ogCache[ogSl(r.url)] = [r.text, now]; nieuwOg = true; }
      if (nieuwOg) { ogCache = ruimOg(ogCache, now); await opslag.put("ogcache", ogCache).catch(() => console.error("ogcache schrijven mislukt")); }
    } catch { /* zonder og-foto's verder */ }
    for (const u of ogLinks) { const c = ogVers(ogCache, ogSl(u), now); if (c?.[0]) og.set(u, c[0]); }
    const items: any[] = [];
    for (const k of shown) {
      const s = sumOf(k);
      const id = linkId(k.c.map((c) => st.links[normLink(c.href)]).find((x) => x && st.sums[x]) || k.key);
      const buitenland = k.cat === "nl" && isBuitenland({ kop: k.c.map((c) => c.t).join(" "), ai: s?.ai, omschrijving: k.c.map((c) => (c.s || "").slice(0, 300)).join(" "), bronnen: k.c.map((c) => ({ href: c.href, buitenFeed: buitenL.has(normLink(c.href)) })) });
      const laatst = nieuwsteTijd(k.c);
      if (buitenland) k.cat = "buitenland";
      const bron = eenPerUitgever(k.c.map((c) => ({ site: c.site, href: c.href, ft: c.t.slice(0, 200), fd: (c.s || "").slice(0, 300) }))).slice(0, 6); // één link per uitgever (#443)
      const beelden = uniekeBeelden(k.c.flatMap((c) => [c.img, og.get(c.href)]));
      const bb = beelden.length ? { beelden } : {};
      if (s) items.push({ id, cat: k.cat, kop: s.kop, ai: s.ai, samenvatting: s.samenvatting, punten: bron.some((b) => verzamelUrl(b.href)) ? relevantePunten(s.punten, s.kop, s.ai, s.samenvatting) : s.punten, tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true });
      else {
        const desc = (k.c[0].s || k.c[0].t.replace(/\s*(…|\.\.\.)$/, "")).replace(/\s+/g, " ").trim();
        // kop = eerste zin van de post (partijposts hebben geen aparte titel); korte tekst = wat daarna komt, nooit twee keer hetzelfde
        const zin = desc.match(/^.{15,120}?[.!?](\s|$)/)?.[0]?.trim();
        const knip = desc.length > 120 ? desc.slice(0, 117).replace(/\s+\S*$/, "") : desc;
        const kop = zin || (knip.length < desc.length ? knip + "…" : knip);
        const rest = desc.slice((zin || knip).length).replace(/^[\s.!?,:;…-]+/, "");
        const ai = rest ? firstSentence(rest) : "";
        if (k.cat === "politiek") items.push({ id, cat: k.cat, kop, ai, samenvatting: rest.slice(0, 700), punten: [], tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true, ruw: true });
        else items.push({ id, cat: k.cat, ...extractief(k.c[0], isNL(k), bron.some((b: { site: string; href: string }) => /offici[eë]le bekendmakingen/iu.test(b.site) || /officielebekendmakingen\.nl/iu.test(b.href)))!, punten: [], tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true, ruw: true }); // extractief, alle rubrieken; Engels met "(Engels)"
      }
    }
    for (let i = items.length - 1; i >= 0; i--) if (isWeigering(items[i])) items.splice(i, 1);
    items.sort((a, b) => b._t - a._t);
    for (const i of items) delete i._t;
    // Na de AI-stap staat de AI-kop er (bijv. "voetballer"): sport opnieuw bepalen, ook voor items uit eerdere runs; buitenland pas daarna
    for (const i of items) i.cat = sportCatItem(i) || i.cat;
    for (const i of items) if (i.cat === "nl" && isBuitenland({ kop: i.kop, ai: i.ai, omschrijving: i.bronnen.map((b: any) => b.fd || "").join(" "), bronnen: i.bronnen.map((b: any) => ({ ...b, buitenFeed: buitenL.has(normLink(b.href)) })) })) i.cat = "buitenland";
    // Sport kan pas hier samenkomen (heringedeeld na de AI-stap): dezelfde race in meerdere clusters samenvoegen (#440)
    { const sd = ontdubbelSport(items); if (sd.samengevoegd) { items.length = 0; items.push(...sd.items); } }

    // ---- "Lees verder": artikeltekst ophalen (zonder AI) en, zolang het dagbudget het toelaat, een langere uitleg
    // + kernpunten per bron (Workers AI). Ook voor de berichten van de routine (08:00). Resultaat in KV "meer"
    // (1 schrijfactie per run); de site haalt het per bericht op via /meer?k=<sleutel>.
    const SOCIAAL = /instagram\.com|youtube\.com|youtu\.be|reddit\.com|(^|\.)x\.com|twitter\.com|officielebekendmakingen|openraadsinformatie/;
    st.art ||= {}; st.diep ||= {};
    type MC = { key: string; kop: string; kort: string; bronnen: { site: string; href: string }[]; t: number; item?: any };
    const mc: MC[] = [];
    const mGezien = new Set<string>();
    const pushM = (m: MC) => { if (m.key && !mGezien.has(m.key)) { mGezien.add(m.key); mc.push(m); } };
    for (const i of items) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: Date.parse(`${A.iso}T${i.tijd || "00:00"}:00`) || 0, item: i });
    for (const i of statItems) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: 0 });
    const hp = (h: string) => { try { const x = new URL(h); return /^https?:$/.test(x.protocol) ? x.hostname + x.pathname : ""; } catch { return ""; } };
    const artLinks = (m: MC) => m.bronnen.filter((b) => { const x = hp(b.href || ""); return externeUrl(b.href) !== null && x && !SOCIAAL.test(x); }).slice(0, 3);
    // nieuwste/meeste bronnen eerst; max 120 nieuwe artikelen per run (4 Fetcher-DO's x 30)
    const mOrde = [...mc].sort((a, b) => b.bronnen.length - a.bronnen.length || b.t - a.t);
    const nodig = [...new Set(mOrde.flatMap((m) => artLinks(m).map((b) => b.href)).filter((h) => !(normLink(h) in st.art!)))].slice(0, 120);
    const artB: Job[][] = [];
    for (let i = 0; i < nodig.length; i += 30) artB.push(nodig.slice(i, i + 30).map((url) => ({ url, kind: "art" as const })));
    if (!ytControles) voegYtToe(artB);
    let artOk = 0, artFout = 0, artJina = 0;
    const artErr: Record<string, string> = {};
    try {
      const { uit: rs, mislukt } = await haalArtikelBatches(env, "art", artB, since);
      for (const i of mislukt) {
        const aantal = artB[i].filter((j) => j.kind === "art").length;
        artFout += aantal;
        artErr[`batch${i}`] = `fetcher-batch mislukt (${aantal} artikelen)`;
      }
      verwerkYt(rs);
      const artRs = rs.filter((r) => !r.url.startsWith("https://www.youtube-nocookie.com/embed/") && !r.url.startsWith("https://www.youtube.com/oembed?"));
      const mis: string[] = [];
      for (const r of artRs) {
        if (!r) continue;
        const al: string[] = Array.isArray(r.json) ? r.json : [];
        st.art[normLink(r.url)] = al;
        if (al.join(" ").length >= 300) artOk++;
        else { mis.push(r.url); const h = hp(r.url).split("/")[0].replace(/^www\./, ""); artErr[h] = r.ok ? "geen tekst (betaalmuur?)" : r.err || `HTTP ${r.status}`; }
      }
      artFout += artRs.length - artOk;
    } catch (e: any) { artErr._run = String(e?.message || e).slice(0, 80); }
    // tweede poging via r.jina.ai voor links zonder tekst (geweigerd/betaalmuur), elk maar één keer;
    // max 15 per run (gratis limiet 20/min), nieuwste/meeste bronnen eerst
    st.artJ ||= {};
    const jLinks = [...new Set(mOrde.flatMap((m) => artLinks(m).map((b) => b.href)).filter((h) => { const l = normLink(h); return rechtVoorHost(h, "jina") && l in st.art! && st.art![l].join(" ").length < 300 && !st.artJ![l]; }))].slice(0, 15);
    if (jLinks.length) {
      try {
        const rj = (await (await env.FETCHER.get(env.FETCHER.idFromName("artj")).fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: jLinks.map((url) => ({ url, kind: "artj" })), since }) })).json()) as Res[];
        for (const r of rj) {
          if (!r) continue;
          const l = normLink(r.url);
          st.artJ[l] = 1;
          const al: string[] = Array.isArray(r.json) ? r.json : [];
          if (al.join(" ").length >= 300) { st.art[l] = al; artJina++; }
          else { const h = hp(r.url).split("/")[0].replace(/^www\./, ""); artErr[`jina:${h}`] = r.ok ? "geen tekst" : r.err || `HTTP ${r.status}`; }
        }
      } catch (e: any) { artErr._jina = String(e?.message || e).slice(0, 80); }
    }
    const artVan = (m: MC) => artLinks(m).filter((b) => !verzamelUrl(b.href)).map((b) => ({ ...b, al: st.art![normLink(b.href)] || [] })).filter((b) => b.al.join(" ").length >= 300);
    // AI-uitleg: alleen in trap 1 en onder 65% van het dagbudget (nieuws en video-samenvattingen gaan voor),
    // per run een eerlijk deel van wat er tot die grens over is (min 120, max 700 neuronen).
    vidN = await leesVid(); // video-samenvattingen lopen door tijdens deze run; niet met de waarde van het begin rekenen
    const diepGrens = 0.65 * BUDGET;
    const diepRun = runPlafonds(0, runsLeft, interval).diepRun(diepGrens - used());
    const diepStart = usage.neurons;
    let diepNieuw = 0, diepStop = "";
    const diepTodo = zonderUitleg(mOrde, st.diep!).filter((m) => artVan(m).length);
    const dGroepen: MC[][] = [];
    for (let i = 0; i < diepTodo.length; i += 2) dGroepen.push(diepTodo.slice(i, i + 2));
    const doDiep = async (g: MC[]) => {
      // Met Groq-sleutel gaat de uitleg via Groq (geen neuronen), ook als Cloudflare op is.
      if (tijdelijk || !env.GROQ_API_KEY && (!env.AI || quotaOut || tier() !== 1 || used() >= diepGrens)) { diepStop ||= "dagbudget"; return; }
      if (!env.GROQ_API_KEY && usage.neurons - diepStart >= diepRun) { diepStop ||= "run-budget"; return; }
      try {
        usage.llm!.groqEerst = true;
        const res = await verdiep(env.AI, model, g.map((m, i) => {
          const bs = artVan(m);
          const per = Math.floor(3600 / bs.length);
          return { id: i + 1, kop: m.kop, kort: m.kort.slice(0, 500), bronnen: bs.map((b) => ({ site: b.site, tekst: b.al.join(" ").slice(0, Math.min(2000, per)) })) };
        }), usage);
        modelsUsed.add(model);
        g.forEach((m, i) => { const d = res.get(i + 1); if (d) { st.diep![m.key] = { ...d, at: now }; diepNieuw++; } });
      } catch (e: any) {
        telAanroepFout(usage, e);
        await aiFoutAf(e);
      }
      await cfStand();
    };
    for (const groep of dGroepen) await doDiep(groep);
    usage.llm!.groqEerst = false;
    const diepN = usage.neurons - diepStart;
    // "meer" per bericht: AI-uitleg + kernpunten per bron, anders (zonder AI) het begin van het artikel zelf.
    const meer: Record<string, any> = {};
    for (const m of mc) {
      const d = m.bronnen.some((b) => verzamelUrl(b.href)) ? undefined : st.diep[m.key];
      const art = artVan(m);
      const href = (site: string) => m.bronnen.find((b) => b.site === site)?.href || "";
      const uittreksel = art.slice(0, 2).map((b) => {
        const al: string[] = [];
        for (const p of b.al) { if (al.length && al.join(" ").length + p.length > 1100) break; al.push(p); }
        return { site: b.site, href: b.href, alineas: al };
      });
      if (d) meer[m.key] = { uitleg: d.uitleg, perBron: d.perBron.map((b) => ({ ...b, href: href(b.site) })) };
      else if (uittreksel.length) meer[m.key] = { uittreksel };
      if (meer[m.key] && m.item) m.item.meer = m.key;
    }
    const meerKeys = Object.keys(meer);
    // artikeltekst niet langer bewaren dan nodig (state blijft klein): alleen voor berichten die nu getoond worden
    const nuLinks = new Set(mc.flatMap((m) => m.bronnen.map((b) => normLink(b.href))));
    for (const l of Object.keys(st.art)) if (!nuLinks.has(l)) { delete st.art[l]; delete st.artJ[l]; }
    for (const k of Object.keys(st.diep)) if (!mGezien.has(k) && now - st.diep[k].at > 6 * 3600e3) delete st.diep[k];

    // ---- In het kort (één keer per run, alleen als de berichten veranderd zijn)
    const lijst = [...items.filter((i) => !i.ruw), ...statItems].slice(0, 70);
    const order = ["nl", "buitenland", "voetbal", "f1", "auto", "sport", "tech", "haarlem", "showbizz"];
    const lines = order.flatMap((c) => lijst.filter((i) => i.cat === c).slice(0, c === "nl" ? 22 : 10)).map((i) => `${i.cat}: ${i.kop} — ${i.ai}`);
    const kh = await hash(lines.join("\n"));
    let kort = st.kort || "";
    // trap 1: elke keer als het nieuws verandert; trap 2: klein model, hooguit elke 3 uur; trap 3+: niet meer
    const kortMag = kortToegestaan(st.kortAt, now, force) && (tier() === 1 || (tier() === 2 && now - (st.kortAt || 0) > 3 * 3600e3));
    if ((kh !== st.kortHash || force) && lines.length && !quotaOut && kortMag) {
      try { const k = await inHetKort(env.AI, modelNu(), lines, usage); if (k.length > 40) st.kortAt = now; if (k.length > 40) { kort = k; st.kort = k; st.kortHash = kh; } } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); }
      await cfStand();
    }

    // Taboverzichten volgen de berichtsamenvattingen en gebruiken alleen resterend budget.
    const tabItems = [...items, ...statItems.map(herindeel)];
    const tabSam: Record<string, any> = {};
    const tabs = [...new Set(tabItems.map((i) => i.cat as string))];
    for (const tab of tabs) {
      const berichten = tabItems.filter((i) => i.cat === tab);
      if (!berichten.length) continue;
      const route = tabAiRoute(tier(), quotaOut || runCapped || usage.neurons >= runBudget, !!tijdelijk, !!env.AI, !!(env.GROQ_API_KEY || env.MISTRAL_API_KEY));
      if (route === "extern") usage.llm!.cloudflare = false;
      const maak = route !== "geen" ? async () => {
        const voor = Object.fromEntries(Object.entries(usage.aanbieders || {}).map(([k, v]) => [k, v.inTok + v.outTok]));
        try {
          const tekst = await tabTekst(env.AI, modelNu(), berichten, usage);
          const bron = Object.keys(usage.aanbieders || {}).find((k) => (usage.aanbieders![k].inTok + usage.aanbieders![k].outTok) > (voor[k] || 0)) || "ai";
          return { tekst, bron };
        } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); throw e; }
        finally { await cfStand(); }
      } : undefined;
      const resultaat = await maakTabSam(env.NIEUWS, tab, berichten, now, maak);
      tabSam[tab] = resultaat.sam;
    }

    // ---- weer
    const W = buildWeer(R.get(BR_URL)?.json, R.get(OM_URL)?.json, R.get(KNMI_VERW)?.text || null, A.iso, A.hhmm);
    if (W.knmiTekst) {
      const wh = await hash("nl:" + W.knmiTekst); // "nl:" = landelijke prompt; ververst een oude Haarlem-tekst eenmalig
      if (wh !== st.weerHash && !quotaOut && tier() <= 2) {
        try { const t = await simpelWeer(env.AI, modelNu(), W.knmiTekst, usage); if (t.length > 30 && !isPromptEcho(t)) { st.weerTxt = t; st.weerHash = wh; } } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); }
        await cfStand();
      }
      if (st.weerTxt && isPromptEcho(st.weerTxt)) { st.weerTxt = undefined; st.weerHash = undefined; } // eerder bewaarde prompt-echo (#378) niet hergebruiken
      if (st.weerHash === wh && st.weerTxt) W.weer.verwachting = st.weerTxt;
    }

    const ytGeblokkeerd = ytBlokkades(ytIds, ytKanaalBlokkades, st.ytEmbed);
    const ytGeblokkeerdSet = new Set(ytGeblokkeerd);
    const ytToegestaan = (v: Video) => videoToegestaan(ytVideoId(v), ytGeblokkeerdSet, st.ytEmbed!);
    const ytWeggelaten = dOut.filter((v) => !ytToegestaan(v)).length + fv.filter((v) => !ytToegestaan(v)).length;
    dOut.splice(0, dOut.length, ...dOut.filter(ytToegestaan));
    fv.splice(0, fv.length, ...fv.filter(ytToegestaan));
    // Shorts en Journaals apart, elk met een eigen plafond (anders drukken de Shorts de journaals weg)
    // Geen dubbele filmpjes: zelfde video-id/clip op meerdere platforms, tracking-parameters, bijna-gelijke titels.
    // Beste kopie blijft (in de site afspeelbaar, beste kwaliteit, populairst); wat al bij Dumpert staat valt hier weg.
    const dD = dedupVideos(dOut as any[]);
    dOut.splice(0, dOut.length, ...(dD.list as any[]));
    const dF = dedupVideos(fv.filter((v) => vanVandaag(v._pub, now)).map((v) => ({ ...v, _pub: publicatieTijd(v._pub, now)! })).sort((a, b) => (b._score || 0) - (a._score || 0)).map((v) => ({ ...v, soort: soortVan(v) })), dOut);
    const uniek = dF.list;
    const fKeuze = selecteerFilmpjes(uniek);
    // Onderwerpgroep per filmpje (#459): alleen nieuwe filmpjes naar de AI, één call per run, bewaard in DO-opslag (geen KV); zonder budget geldt de kanaalregel (niet bewaard)
    const fgRoute = tabAiRoute(tier(), quotaOut || runCapped || usage.neurons >= runBudget, !!tijdelijk, !!env.AI, !!(env.GROQ_API_KEY || env.MISTRAL_API_KEY));
    const fg = await groepeerFilmpjes(fKeuze as FilmIn[], leesOpslag(await opslag.get("filmgroep").catch(() => { console.error("filmgroep lezen mislukt"); return undefined; })), now, fgRoute !== "geen", async (nieuw) => {
      if (fgRoute === "extern") usage.llm!.cloudflare = false;
      try { return await deelIn(env.AI, modelNu(), nieuw, usage); } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); throw e; } finally { await cfStand(); }
    }, (v) => (polHref.has(v.href) ? "Politiek" : undefined));
    if (fg.gewijzigd) await opslag.put("filmgroep", fg.opslag).catch(() => console.error("filmgroep schrijven mislukt"));
    const fOut = fKeuze
      .map(({ _score, _pub, ...v }: any) => { const groep = fg.groepen.get(groepSleutel(v.href)); delete v._k; return { ...v, groep, t: _pub, tijd: hhmm(_pub) }; });

    // ---- wegschrijven
    st.stAt = now;
    telOp(st.llm!, verschilStand(ketenVoor, ketenStand)); // alleen het eigen verschil, niet de meegenomen Function-stand
    llmKlaar = { stAt: now, llm: JSON.stringify(st.llm) };
    const groqVandaag = groqTokens(U, st.llm, (await env.NIEUWS.get(groqChatKey, "json").catch(() => null)) as LlmState | null);
    st.neurons += usage.neurons; st.calls += usage.calls;
    st.inTok = (st.inTok || 0) + usage.inTok; st.outTok = (st.outTok || 0) + usage.outTok; st.geschat = (st.geschat || 0) + (usage.geschat || 0); st.foutN = (st.foutN || 0) + (usage.foutN || 0);
    const out = {
      datum: datumNL(now), gegenereerd: new Date(now).toISOString(), dag_samenvatting: kort, tab_samenvatting: tabSam, weer: W.weer, filmpjes: fOut, dumpert: dOut, items, bronstats, meerKeys, ytGeblokkeerd,
      meta: { tier: bronTier, xFouten: xDiagnose, ytStoring, ytFeeds: gehaaldYt.filter((r) => r.ytPad).map((r) => ({ url: r.url, pad: r.ytPad })), bronnenOvergeslagen: vd.overgeslagen, fetcherHoofd, kvWrites: 0, kvWritesRun: 0, kvWritesDag: 0, publiceerInterval: 10 as number | string, kvSleutels: [] as string[], kvWritesOg: 0, ogTreffers: ogLinks.length - ogOnbekend.length, ogNieuw: ogOnbekend.length, ytWeggelaten, ytControles, ytDiag, model, routine: stat?.gegenereerd || null, nieuweSamenvattingen: Object.values(st.sums).filter((s) => s.at === now).length, kandidaten: cands.length, clusters: clusters.length + nCovered, alInRoutine: nCovered, items: items.length, ruw: items.filter((i) => i.ruw).length, quotaOp: quotaOut, aiStand: ["", "normaal", "zuinig", "krap", "op"][quotaOut ? 4 : tier()], aiModellen: [...modelsUsed], runBudget: Math.round(runBudget), runInterval: interval, runsLeft: Math.round(runsLeft * 100) / 100, runVol: runCapped, aiWachtend: bundel.uitgesteld ? bundel.wachtend : 0, aiGebundeld: bundel.uitgesteld, dubbeleFilmpjes: dF.removed + dD.removed, filmGroepNieuw: fg.nieuw, filmGroepAi: fg.aiCall, filmGroepUitgesteld: fg.uitgesteld, dubbelVoorbeelden: [...dD.groups, ...dF.groups].slice(0, 8), metFoto: items.filter((i) => i.beelden?.length).length, ogOpgehaald: ogLinks.length, leesVerder: { berichten: mc.length, metMeer: meerKeys.length, metUitleg: meerKeys.filter((k) => meer[k].uitleg).length, nieuweUitleg: diepNieuw, uitlegStop: diepStop, uitlegRunBudget: Math.round(diepRun), neuronenUitleg: Math.round(diepN), artikelenOpgehaald: nodig.length, artikelenMetTekst: artOk, artikelenZonderTekst: artFout, viaJina: artJina, jinaGeprobeerd: jLinks.length, artikelFouten: artErr }, neuronenRun: Math.round(usage.neurons), tokensRun: { in: usage.inTok, uit: usage.outTok }, aiGeschat: usage.geschat || 0, neuronenFoutRun: Math.round(usage.foutN || 0), aiTijdelijk: tijdelijk, quotaReden: quotaReden || null, neuronFactor: FACTOR, budgetDag: U, dag: { neuronen: Math.round(st.neurons), calls: st.calls, tokensIn: st.inTok, tokensUit: st.outTok, geschat: st.geschat, neuronenFout: Math.round(st.foutN || 0) }, neuronenVandaag: Math.round(st.neurons), neuronenVideo: Math.round(vidN), aiTokens: usage.aanbieders || {}, aiCalls: usage.calls, aiFouten: usage.fails, aiFoutenAanroep: usage.fAanroep || 0, aiFoutenOutput: usage.fOutput || 0, aiLaatsteFout: usage.laatsteFout || null, aiTerugval: usage.terugval || 0, aiTerugvalGroq: usage.terugvalGroq || 0, somAfgekeurd: usage.somAfgekeurd || 0, somHerpoging: usage.somHerpoging || 0, somOpgegeven: usage.somOpgegeven || 0, somOpgegevenOpen: Object.keys(st.somAfgekeurd!).length, groqTokensVandaag: groqVandaag, feeds: results.length, feedsFout: results.filter((r) => !r.ok).map((r) => `${r.url} ${r.err}`), msOphalen: T1 - T0, msTotaal: Date.now() - T0 },
    };
    // De inhoudshash volgt uitsluitend de oorspronkelijke selectie van vandaag.
    const momenten: [string, { dag: string; lijst: any[] }][] = [];
    for (const tab of ["filmpjes", "dumpert"] as const) {
      const sleutel = `video-moment:${tab}`;
      try {
        const vorig = await opslag.get<{ dag: string; lijst: any[] }>(sleutel);
        const keuze = videomoment(out[tab], vorig, now, ytToegestaan);
        if (keuze.bewaar) momenten.push([sleutel, keuze.bewaar]);
        out[tab] = keuze.lijst as typeof out["dumpert"] & typeof out["filmpjes"];
      } catch { console.error("videomoment lezen mislukt"); }
    }
    // oude samenvattingen (niet meer in de feeds) opruimen
    for (const [k, t] of Object.entries(st.somAfgekeurd!)) if (now - t >= 24 * 3600e3) delete st.somAfgekeurd![k];
    const live = new Set(clusters.map((k) => k.key));
    for (const id of Object.keys(st.sums)) if (!live.has(id) && now - st.sums[id].at >= 24 * 3600e3) { delete st.sums[id]; }
    for (const [l, id] of Object.entries(st.links)) if (!st.sums[id]) delete st.links[l];
    for (const [h, id] of Object.entries(st.hashes)) if (!st.sums[id] || now - st.sums[id].at >= 24 * 3600e3) delete st.hashes[h];
    // ---- KV alleen bij wijziging (of hartslag van 50 minuten); state staat primair in DO-opslag (#452)
    const ks: KvStand = (await opslag.get("kvstand")) || {}, wijz: KvStand = {};
    const uurH = await hash(`${A.iso}\n${uurInhoudVandaag(out)}`), meerH = await hash(JSON.stringify({ datum: A.iso, items: meer }));
    // publicatie hooguit elke PUBLICEER_MIN_MS (en bij veel writes vandaag langzamer, zie publiceerInterval); hartslag blijft 50 minuten
    const kvDag = await leesKvDag(this.ctx.storage, U), pubInt = publiceerInterval(kvDag);
    const schrijfUur = moetPubliceren(ks.uur, uurH, now, pubInt), schrijfMeer = moetPubliceren(ks.meer, meerH, now, Math.max(pubInt, MEER_MIN_MS)), schrijfStateKv = moetSchrijven(ks.state, undefined, now);
    // data-vooraf: de body volgt `uur` (nieuw, of anders de laatst geschreven versie), de statische data en sv-klaar; alleen schrijven bij een andere etag
    let voorafNieuw: { h: string; waarde: string } | null = null;
    if (stat) {
      try {
        const sv = await env.NIEUWS.get("sv-klaar", "json");
        const H: any = schrijfUur ? out : await env.NIEUWS.get("uur", "json");
        if (Array.isArray(H?.items)) H.items = H.items.filter((i: any) => !isWeigering(i));
        if (H) {
          const body = await berekenBody(stat, H, sv, Date.now()), tag = await etag(body), h = `${A.iso}|${await etag(await berekenBody(zonderGisteren(stat), zonderGisteren(H), sv, Date.now()))}`;
          if (moetPubliceren(ks["data-vooraf"], h, now, pubInt)) voorafNieuw = { h, waarde: `${A.iso}\n${tag}\n${body}` };
        }
      } catch { console.error("data-vooraf berekenen mislukt"); }
    }
    // vooraf meegeteld zodat de opgeslagen `uur`-metadata ze bevat (kvWritesRun = puts tot nu + de geplande eindschrijfacties)
    const gepland = [...(schrijfUur ? ["uur"] : []), ...(schrijfStateKv ? ["state"] : []), ...(schrijfMeer ? ["meer"] : []), ...(voorafNieuw ? ["data-vooraf"] : [])];
    out.meta.kvWritesRun = out.meta.kvWrites = tel.kvN() + gepland.length;
    out.meta.kvSleutels = [...new Set([...tel.kvSleutels(), ...gepland])];
    out.meta.kvWritesDag = kvDag + out.meta.kvWritesRun; out.meta.publiceerInterval = Number.isFinite(pubInt) ? Math.round(pubInt / 60e3) : "hartslag";
    let stateOpgeslagen = false;
    // tellende proxy: slaagt de put niet, dan komt de stand niet in `wijz` en probeert de volgende run het opnieuw
    const kvPut = async (naam: string, v: string, h: string | undefined) => { await env.NIEUWS.put(naam, v); wijz[naam] = { at: now, ...(h !== undefined ? { h } : {}) }; };
    const uurGelukt = await schrijfRun({ put: async (k: string, v: string) => {
      if (k === "uur") { if (schrijfUur) await kvPut("uur", v, uurH); }
      else if (k === "meer") { if (schrijfMeer) await kvPut("meer", v, meerH); }
      else {
        const status = { volledig: true };
        try { await schrijfState(opslag, st, vorigeDelen, status); stateOpgeslagen = true; }
        catch (x) { console.error("opslagfout state (DO)", x); status.volledig = false; }
        // KV-kopie voor /samenvatting en terugdraaien: hooguit ±50 minuten oud; mislukte DO-write = altijd schrijven (de volgende run en /samenvatting hebben de neuronenstand nodig)
        // ook bij een overgeslagen deel (geen st:at): de KV-kopie wint dan bij de volgende run, zie kvStateWint
        if (schrijfStateKv || !status.volledig) { await kvPut("state", v, undefined); if (!stateOpgeslagen) stateOpgeslagen = true; /* KV-kopie bevat de llm-stand van deze run al */ }
      }
    } }, out, st, { datum: A.iso, gegenereerd: out.gegenereerd, items: meer }, async () => {
      // Eigen CPU/subrequest-budget voor video-samenvattingen na het nieuws.
      // teller per Amsterdams uur: bij runs elke 5 minuten niet bij elke run resetten
      await opslag.put("vooraf", voorafTeller(await opslag.get<{ uur: number; n: number }>("vooraf"), uurSleutel(Date.now()), Date.now()));
      const gepland = await opslag.getAlarm(), over = Date.now() + 60e3;
      if (gepland === null || gepland > over) await opslag.setAlarm(over);
    });
    if (schrijfUur && uurGelukt) for (const [sleutel, moment] of momenten) {
      await opslag.put(sleutel, moment).catch(() => console.error("videomoment schrijven mislukt"));
    }
    if (stateOpgeslagen) this.llmBewaar = null; else await this.bewaarLlm(); // state niet weggeschreven: Groq-verbruik toch bijschrijven
    if (voorafNieuw && uurGelukt && ams().iso === A.iso) {
      try { await kvPut("data-vooraf", voorafNieuw.waarde, voorafNieuw.h); } catch { console.error("KV-schrijffout data-vooraf"); }
    }
    await bewaarKvStand(opslag, wijz).catch(() => console.error("kvstand opslaan mislukt"));
    // de afronding hierboven is gedaan; een mislukte nieuwswrite telt voor bewaakteRun toch als mislukte run (500, faalReeks)
    const fout = uurFout(schrijfUur, uurGelukt);
    if (fout) throw fout;
    return { ok: true, ...out.meta, gegenereerd: out.gegenereerd, kvWritesRun: tel.kvN(), kvWritesDag: out.meta.kvWritesDag, publiceerInterval: out.meta.publiceerInterval, kvSleutels: tel.kvSleutels(), doWritesRun: tel.doN() };
  }
}
async function hash(s: string) {
  const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

async function toegelaten(req: Request, sleutel?: string): Promise<boolean> {
  const bearer = /^Bearer ([^\s]+)$/i.exec(req.headers.get("Authorization") || "");
  if (!sleutel || !bearer) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([sleutel, bearer[1]].map(async (s) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))));
  let verschil = 0;
  for (let i = 0; i < a.length; i++) verschil |= a[i] ^ b[i];
  return verschil === 0;
}

// ---------------------------------------------------------------- worker
export default {
  async scheduled(ev: ScheduledController, env: Env, _ctx: ExecutionContext) {
    const h = ams(ev.scheduledTime).h;
    if (h < 6 || h > 23) { console.log(`skipped: buiten venster 06-23 Amsterdam (uur=${h})`); return; } // cron draait in UTC; dit houdt het op 06:00–23:00 Amsterdam (zomer- en wintertijd)
    const stub = env.RUNNER.get(env.RUNNER.idFromName("runner"));
    try {
      const r = await stub.fetch(`https://do/run?gepland=${ev.scheduledTime}`);
      const body = await r.text();
      if (r.status === 409) console.log("skipped: vorige run nog bezig", body.slice(0, 200));
      else if (!r.ok) console.error("run mislukt", r.status, body.slice(0, 500));
      else {
        let leeg = false;
        try { leeg = JSON.parse(body).leeg === true; } catch { /* geen JSON */ }
        if (leeg) console.warn("LEGE RUN: success zonder effect");
        console.log(body.slice(0, 2000));
      }
    } catch {
      console.error("run starten mislukt");
    }
  },
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/run") {
      if (!await toegelaten(req, env.RUN_KEY)) return new Response("nee", { status: 403 });
      const stub = env.RUNNER.get(env.RUNNER.idFromName("runner"));
      return stub.fetch(`https://do/run?force=${u.searchParams.get("force") || ""}`);
    }
    if (u.pathname === "/uur") {
      if (!await toegelaten(req, env.RUN_KEY)) return new Response("nee", { status: 403 });
      return new Response((await env.NIEUWS.get("uur")) || "{}", { headers: { "content-type": "application/json" } });
    }
    if (u.pathname === "/status") {
      const d: any = await env.NIEUWS.get("uur", "json");
      // vooraf-log en KV-tellers staan in DO-opslag van de Runner (/info); KV `vooraf-log` alleen als terugval voor de overgang
      let vf: unknown = null, tellers: unknown[] = [];
      try { const i: any = await (await env.RUNNER.get(env.RUNNER.idFromName("runner")).fetch("https://do/info")).json(); vf = i.vooraf ?? null; tellers = Array.isArray(i.tellers) ? i.tellers.slice(-12) : []; } catch { /* Runner onbereikbaar: terugval */ }
      if (!vf) vf = await env.NIEUWS.get("vooraf-log", "json").catch(() => null);
      return Response.json(d ? { gegenereerd: d.gegenereerd, ...d.meta, vooraf: vf, kvTellers: tellers } : { leeg: true });
    }
    return new Response("nieuwsinkort-uur", { status: 200 });
  },
};
