import { openBron, OPEN_UA } from "../../src/open-bronnen";
import { controleerRobots, paginaBeperking, retryTijd } from "./open-robots";
import { haalOpenFeed } from "./open-feed";
import { openArtikelTekst, prorailMeta } from "./open-regels";
import { alleenTekst, PRIMAIR_UA, primairVan } from "../../src/primaire-bronnen";
import { AUTEURSRECHT, leesPrimairArtikel, ONVOLLEDIG } from "./primair-regels";
import { officieleUrl } from "../../src/aparte-kaart";
import { officieelDocument } from "../../src/officieel-document";
import { documentBron } from "./tekstbron";
import { ogImage } from "../../src/beeld";
import { instagramToegestaan } from "../../src/bronrechten";
import { jinaHostToegestaan } from "./jina-hosts";
import { publicatieTijd, vanVandaag } from "../../src/vandaag";
import { artikelTekst, jinaTekst } from "./artikel";
import { Env, hhmm } from "./basis";
import { UA, BR_UA, IG_UA } from "./ua";
import { foutcode, type Broncode } from "./bronfouten";
import { IG_TTL_MS, ruimIg, type IgCache } from "./opslag";
import { parseFeed, type Entry } from "./parse";
import { isPromotie } from "./puzzel";
import { haal } from "./haal";
import { externeUrl } from "./url";
import { igPostEmbed, igProfileUrl, igUser, igVideo, igVideoUrl, parseIgProfile, parseYouTube, type Video, ytEmbedGeblokkeerd, ytEmbedStatus } from "./videos";
import { XFout, xEntry, xPosts, xUser, xVideo } from "./x";
import { DurableObject } from "cloudflare:workers";

// ---------------------------------------------------------------- fetcher-DO
export type Job = { url: string; kind: "feed" | "json" | "text" | "insta" | "og" | "x" | "art" | "artj" | "ytembed" | "ytoembed" | "dagcheck"; label?: string; max?: number; pad?: string; alleenVideo?: boolean };

export type Res = { auteursrecht?: true; openMeta?: { titel: string; datum: string }; openWachtTot?: number; rssToegestaan?: boolean; uitgesteld?: boolean; geblokkeerd?: boolean; code?: Broncode; url: string; ok: boolean; status: number; err?: string; xFout?: { fx: string; syn: string }; ms: number; via?: string; cachedAt?: number; terugvalFout?: string; ytPad?: "primair" | "fallback"; entries?: Entry[]; newest?: number | null; total?: number; videos?: Video[]; json?: any; text?: string };

export async function haalArtikelBatches(env: Env, fase: "og" | "art", batches: Job[][], since: number, timeout = 180000): Promise<{ uit: Res[]; mislukt: number[] }> {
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
      return await Promise.race([ophalen(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeout); })]);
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


export const igGet = (url: string) => haal(url, { ua: IG_UA, accept: "text/html", headers: { "Accept-Language": "nl-NL,nl;q=0.9" }, timeout: 15000 });

// Instagram: profiel-embed -> entries (bronstats) + van vandaag de video's met hun MP4 (max 3 per account).
export async function runInsta(j: Job, _since: number, t0: number, ig?: IgCache): Promise<Res> {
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
export async function runOg(j: Job, t0: number): Promise<Res> {
  if ((openBron(j.url) || alleenTekst(j.url))) return { url: j.url, ok: true, status: 200, ms: 0, text: "" };
  if (!externeUrl(j.url)) throw new Error("geweigerde externe URL");
  const r = await haal(j.url, { ua: UA, accept: "text/html", timeout: 8000, redirect: "follow", extern: true });
  let html = "";
  if (r.ok && r.body && /html/i.test(r.headers.get("content-type") || "html")) {
    const rd = r.body.getReader(), dec = new TextDecoder();
    while (html.length < 250000) {
      const { done, value } = await rd.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    rd.cancel().catch(() => {}); // best-effort: stream sluiten
  } else r.body?.cancel().catch(() => {}); // best-effort
  const img = ogImage(html, r.url || j.url);
  return { url: j.url, ok: r.ok, status: r.status, ms: Date.now() - t0, text: img, ...(r.ok ? {} : { err: `HTTP ${r.status}` }) };
}

/** Staat een artikel van een bewaarde kaart er nog ongewijzigd (#1653)? `text` is de vingerafdruk (eindpad, titel, beschrijving en artikeltekst); leeg = niet te beoordelen. */
export async function runDagcheck(j: Job, t0: number): Promise<Res> {
  const uit = (status: number, text = ""): Res => ({ url: j.url, ok: status === 200, status, ms: Date.now() - t0, text });
  if (openBron(j.url) || alleenTekst(j.url) || !externeUrl(j.url)) return uit(0);
  const r = await haal(j.url, { ua: BR_UA, accept: "text/html", timeout: 8000, redirect: "follow", extern: true });
  const van = new URL(j.url), naar = new URL(r.url || j.url);
  const zelfdeSite = van.hostname.replace(/^www\./, "") === naar.hostname.replace(/^www\./, "");
  // Doorverwezen naar de voorpagina = het artikel is weg; naar een andere site (toestemmingsmuur) zegt niets.
  if (r.status === 404 || r.status === 410 || (zelfdeSite && naar.pathname === "/" && van.pathname !== "/")) { r.body?.cancel().catch(() => {}); return uit(410); }
  if (!r.ok || !r.body || !zelfdeSite || !/html/i.test(r.headers.get("content-type") || "html")) { r.body?.cancel().catch(() => {}); return uit(0); }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let html = "";
  while (html.length < 900000) {
    const { done, value } = await rd.read();
    if (done) break;
    html += dec.decode(value, { stream: true });
  }
  rd.cancel().catch(() => {}); // best-effort: stream sluiten
  const meta = (naam: string) => {
    const tag = (html.match(/<meta\b[^>]*>/gi) || []).find((t) => new RegExp(`\\b(?:property|name)\\s*=\\s*["']${naam}["']`, "i").test(t));
    return (/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(tag || "")?.[2] || "").trim();
  };
  const titel = meta("og:title");
  return uit(200, titel ? JSON.stringify([titel, meta("og:description"), naar.pathname, ...artikelTekst(html, 30000)]) : "");
}

// "Lees verder": de artikeltekst zelf (alinea's, zonder AI). Browser-UA (DPG e.d. weigeren bots), max 900 kB lezen.
async function runOpenArt(j: Job, t0: number): Promise<Res> {
  const open = openBron(j.url)!;
  const blok = (reden: string, status = 403): Res => ({ url: j.url, ok: false, status, err: reden, ms: Date.now() - t0, json: [], geblokkeerd: true });
  if (!externeUrl(j.url)) throw new Error("geweigerde externe URL");
  const robots = await controleerRobots(j.url);
  if (!robots.artikel) return robots.bron
    ? { url: j.url, ok: false, status: 0, err: robots.reden, ms: Date.now() - t0, json: [], ...(robots.reden === "robots.txt: artikel niet toegestaan" ? { rssToegestaan: true } : {}), ...(robots.wachtTot && robots.wachtTot > Date.now() ? { openWachtTot: robots.wachtTot } : {}) }
    : blok(robots.reden || "robots.txt");
  let r: Response;
  let redirectTijdelijk = "";
  let redirectRss = false;
  let redirectWacht: number | undefined;
  try {
    r = await haal(j.url, { ua: OPEN_UA, accept: "text/html,application/xhtml+xml", headers: { "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8" }, timeout: 10000, redirect: "follow", extern: true, weigerRedirect: async (u) => {
      if (openBron(u)?.id !== open.id) return true;
      const doel = await controleerRobots(u);
      if (doel.artikel) return false;
      if (doel.bron) { redirectWacht = doel.wachtTot; redirectTijdelijk = doel.reden || "robots.txt niet beschikbaar"; redirectRss = doel.reden === "robots.txt: artikel niet toegestaan"; throw new Error("redirect niet gecontroleerd"); }
      return true;
    } });
  } catch (e: any) {
    if (redirectTijdelijk) return { url: j.url, ok: false, status: 0, err: redirectTijdelijk, ms: Date.now() - t0, json: [], ...(redirectRss ? { rssToegestaan: true } : {}), ...(redirectWacht && redirectWacht > Date.now() ? { openWachtTot: redirectWacht } : {}) };
    if (String(e?.message || "").startsWith("geblokkeerde redirect")) return blok(String(e.message));
    throw e;
  }
  if (!r.ok || !r.body || !/html/i.test(r.headers.get("content-type") || "html")) {
    r.body?.cancel().catch(() => {}); // best-effort
    if ([401, 402, 403, 451].includes(r.status) || r.headers.get("tdm-reservation") === "1" || r.headers.get("cf-mitigated") === "challenge") return blok("HTTP " + r.status, r.status);
    const wacht = retryTijd(r);
    return { url: j.url, ok: false, status: r.status, err: "HTTP " + r.status, ms: Date.now() - t0, json: [], ...(wacht ? { openWachtTot: wacht } : {}) };
  }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let html = "";
  while (html.length < 900000) {
    const { done, value } = await rd.read();
    if (done) break;
    html += dec.decode(value, { stream: true });
  }
  rd.cancel().catch(() => {}); // best-effort: stream sluiten
  const beperking = paginaBeperking(r, html);
  if (beperking) return blok(beperking, r.status);
  if (openBron(r.url || j.url)?.id !== open.id) return blok("artikel verwijst naar een andere bron", r.status);
  if (r.url && r.url !== j.url) {
    const eind = await controleerRobots(r.url);
    if (!eind.artikel) return blok(eind.reden || "robots.txt", r.status);
  }
  if (open.id === "prorail") {
    const meta = prorailMeta(html);
    if (!meta) return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, json: [] };
    return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, json: openArtikelTekst(html, j.url), openMeta: meta };
  }
  return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, json: openArtikelTekst(html, j.url) };
}

export async function runArt(j: Job, t0: number): Promise<Res> {
  if (openBron(j.url)) return runOpenArt(j, t0);
  const primair = primairVan(j.url);
  const antwoord = (status: number, tekst: string[]): Res =>
    tekst.includes(AUTEURSRECHT)
      ? { url: j.url, ok: false, status, ms: Date.now() - t0, auteursrecht: true }
      : { url: j.url, ok: true, status, ms: Date.now() - t0, json: tekst };
  const doc = documentBron(j.url);
  // Kamerstuk zonder leesbaar document: nooit de webpagina als brontekst lezen.
  if (doc === "") return { url: j.url, ok: false, status: 0, err: "geen document", ms: 0, json: [] };
  if (doc) {
    const d = await haal(doc.url, { ua: PRIMAIR_UA, accept: "*/*", timeout: 10000, extern: true, ...(doc.vastAdres ? { weigerRedirect: () => true } : {}) });
    if (d.status !== 200 || (d.url && (doc.vastAdres ? d.url !== new URL(doc.url).href : primairVan(d.url)?.id !== primair!.id))) { d.body?.cancel().catch(() => {}); return { url: j.url, ok: false, status: d.status, err: `HTTP ${d.status}`, ms: Date.now() - t0, json: [] }; }
    return antwoord(d.status, await doc.lees(d));
  }
  const document = officieelDocument(j.url);
  const r = await haal(j.url, { ua: primair ? PRIMAIR_UA : BR_UA, accept: "text/html,application/xhtml+xml", headers: { "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8" }, timeout: 10000, redirect: "follow", extern: true, ...(document ? { weigerRedirect: (url: string) => officieelDocument(url) !== document } : {}) });
  if (!r.ok || !r.body || !/html/i.test(r.headers.get("content-type") || "html")) {
    r.body?.cancel().catch(() => {}); // best-effort
    return { url: j.url, ok: false, status: r.status, err: `HTTP ${r.status}`, ms: Date.now() - t0, json: [] };
  }
  const rd = r.body.getReader(), dec = new TextDecoder("utf-8", { fatal: officieleUrl(j.url), ignoreBOM: false });
  let html = "";
  while (html.length < 900000) {
    const { done, value } = await rd.read();
    if (done) { html += dec.decode(); break; }
    html += dec.decode(value, { stream: true });
  }
  rd.cancel().catch(() => {}); // best-effort: stream sluiten
  if (primair) {
    const eind = r.url || j.url;
    if (primairVan(eind)?.id !== primair.id || (document && officieelDocument(eind) !== document)) return { url: j.url, ok: false, status: r.status, err: "artikel verwijst naar een andere bron", ms: Date.now() - t0, json: [] };
    const tekst = leesPrimairArtikel(html, j.url);
    if (tekst.includes(AUTEURSRECHT)) return antwoord(r.status, tekst);
    return antwoord(r.status, officieleUrl(j.url) && (html.length >= 900000 || r.status !== 200) ? [ONVOLLEDIG] : tekst);
  }
  return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, json: artikelTekst(html) };
}

// Terugval voor sites die Cloudflare weigeren (DPG: AD/NU/RTL/Volkskrant/Trouw/Tweakers): r.jina.ai (Reader) leest de pagina.
export async function runArtJ(j: Job, t0: number): Promise<Res> {
  if ((openBron(j.url) || alleenTekst(j.url))) return { url: j.url, ok: false, status: 403, err: "geen tussenpartij voor deze bron", ms: 0, json: [] };
  if (!externeUrl(j.url)) throw new Error("geweigerde externe URL");
  const r = await haal(`https://r.jina.ai/${j.url}`, { accept: "text/plain", headers: { "X-Return-Format": "markdown", "X-Timeout": "15" }, timeout: 25000 });
  if (!r.ok) { r.body?.cancel().catch(() => {}); /* best-effort */ return { url: j.url, ok: false, status: r.status, err: `jina HTTP ${r.status}`, ms: Date.now() - t0, json: [] }; }
  const md = (await r.text()).slice(0, 400000);
  return { url: j.url, ok: true, status: r.status, ms: Date.now() - t0, via: "jina", json: jinaTekst(md) };
}

// X: fxtwitter -> syndication. Tekstposts als entries (bronstats + politiek), video's van vandaag als filmpjes.
export async function runX(j: Job, _since: number, t0: number): Promise<Res> {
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

export const HN_RSS = /^https?:\/\/news\.ycombinator\.com\/rss\/?$/;


// Extra headers voor de 403-retry, alleen voor uitgevers met botbescherming (#572): passende Accept per feedtype en een Referer van dezelfde uitgever
export function hostHeaders(url: string): Record<string, string> {
  let h = ""; try { h = new URL(url).hostname; } catch { return {}; } // ongeldige URL: geen extra headers
  if (h !== "www.bleepingcomputer.com" && h !== "www.cisa.gov") return {};
  return { Accept: /\.json(\?|$)/.test(url) ? "application/json, */*;q=0.5" : "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5", Referer: `https://${h}/` };
}

export async function get(url: string, timeout = 15000, ua = UA, extra: Record<string, string> = {}): Promise<Response> {
  // SRU (overheid.nl) geeft JSON terug zodra "application/json" in Accept staat: dan alleen XML vragen
  const accept = /\/sru\?/.test(url) ? "application/xml, text/xml" : "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5";
  // ORI-elastic zonder query geeft willekeurige documenten: nieuwste eerst
  if (/openraadsinformatie\.nl\/.*\/_search$/.test(url)) url += "?size=50&sort=start_date:desc&_source=name,start_date,last_discussed_at,date_modified,@type";
  return haal(url, { ua, accept, headers: { "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8", ...extra }, timeout, redirect: "follow" });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runJob(j: Job, since: number, ig?: IgCache): Promise<Res> {
  const t0 = Date.now();
  let status = 0;
  try {
    if (j.kind === "ytembed" || j.kind === "ytoembed") {
      const host = (url: string, basis: string) => { try { return new URL(url, basis).hostname; } catch { return ""; /* ongeldige URL: geen host */ } };
      let r: Response;
      let redirectHost = "";
      try {
        const ophalen = (cookie = false) => haal(j.url, { headers: cookie ? { Referer: "https://nieuwsinkort.nl/", Cookie: "CONSENT=YES+; SOCS=CAI" } : { Referer: "https://nieuwsinkort.nl/" }, timeout: 5000, redirect: "manual" });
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
    if (j.kind === "dagcheck") return await runDagcheck(j, t0);
    if (j.kind === "art") return await runArt(j, t0);
    if (j.kind === "artj") return jinaHostToegestaan(j.url) ? await runArtJ(j, t0) : { url: j.url, ok: false, status: 403, err: "bronrechten ontbreken", ms: 0 };
    if (j.kind === "x") return await runX(j, since, t0);
    if (j.kind === "feed" && openBron(j.url)) return await haalOpenFeed(j.url, t0);
    // news.ycombinator.com/rss geeft 419 aan Cloudflare-IP's: dezelfde HN-lijst via hnrss.org (werkt wel)
    const u = HN_RSS.test(j.url) ? "https://hnrss.org/best" : j.url;
    const ua1 = primairVan(u) ? PRIMAIR_UA : UA;
    let r = await get(u, 15000, ua1).catch(async () => { await sleep(1500); return get(u, 20000, ua1); }); // 1x opnieuw bij time-out/netwerkfout
    // De officiële uploads-playlist hoort bij hetzelfde kanaal; iedere run probeert eerst de kanaalfeed.
    const uploads = j.kind === "feed" ? /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=UC([A-Za-z0-9_-]+)$/.exec(j.url) : null;
    let ytPad: Res["ytPad"] = uploads && r.ok ? "primair" : undefined;
    if (uploads && (r.status === 404 || (r.status >= 500 && r.status < 600))) {
      r = await get(`https://www.youtube.com/feeds/videos.xml?playlist_id=UU${uploads[1]}`, 15000, ua1);
      if (r.ok) ytPad = "fallback";
    }
    if ((r.status === 403 || r.status === 429) && !primairVan(u)) { await sleep(1500); r = await get(u, 15000, BR_UA, hostHeaders(u)); }
    if (uploads && r.ok && !ytPad) ytPad = "primair";
    status = r.status;
    if (!r.ok) return { url: j.url, ok: false, status, code: "SRC_HTTP", err: `HTTP ${status}`, ms: Date.now() - t0 };
    const body = await r.text();
    const base: Res = { url: j.url, ok: true, status, ms: 0, ...(ytPad ? { ytPad } : {}) };
    if (j.kind === "json") base.json = JSON.parse(body);
    else if (j.kind === "text") base.text = body.length > 400000 ? body.slice(0, 400000) : body;
    else {
      if (!body.trim()) return { url: j.url, ok: false, status, code: "SRC_EMPTY", err: "lege respons", ms: Date.now() - t0 };
      if (/^\s*<!doctype html|^\s*<html/i.test(body.slice(0, 300))) throw new Error("HTML i.p.v. feed");
      const all = parseFeed(body, j.url, j.pad);
      const now = Date.now();
      base.total = all.length;
      base.newest = all.reduce<number | null>((m, e) => (e.d && e.d <= now && (m == null || e.d > m) ? e.d : m), null);
      base.entries = all.flatMap((e) => { if (isPromotie(e.t, e.l, e.s)) return []; const d = publicatieTijd(e.d, now); return d != null && vanVandaag(d, now) ? [{ ...e, d }] : []; });
      if (/youtube\.com\/feeds/.test(j.url)) base.videos = parseYouTube(body, j.label || "YouTube", since, hhmm);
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
    const rest = jobs.map((j, i) => [j, i] as const);
    const pool = async () => { for (let x; (x = rest.shift()); ) out[x[1]] = await this.mem(x[0], await runJob(x[0], since, ig), since); };
    await Promise.all(Array.from({ length: jobs.length && jobs.every((j) => openBron(j.url)) ? 1 : 4 }, pool));
    if (ig?.vuil) await this.ctx.storage.put("igcache", ruimIg(ig.map, Date.now())).catch(() => console.error("igcache schrijven mislukt"));
    return Response.json(out);
  }
  // Social (X/Instagram): laatste gelukte resultaat bewaren (DO-opslag, niet KV: geen schrijflimiet-zorgen).
  // Mislukt het ophalen, dan blijven de berichten van vandaag staan (ok blijft false, dus Bronnen zegt eerlijk "Ophalen mislukt").
  async mem(j: Job, r: Res, since: number): Promise<Res> {
    if (!["x", "insta"].includes(j.kind)) return r;
    const key = `lg:${j.url}`;
    try {
      if (r.ok) { await this.ctx.storage.put(key, { at: Date.now(), entries: r.entries || [], videos: r.videos || [], newest: r.newest ?? null }); return r; }
      const c: any = await this.ctx.storage.get(key);
      if (c && c.at >= since) return { ...r, cachedAt: c.at, entries: c.entries, videos: c.videos, newest: c.newest };
    } catch { /* opslag optioneel */ }
    return r;
  }
}
