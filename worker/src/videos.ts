// Port van /workspace/nieuws/filmpjes.py (Dumpert-toppers, YouTube-nieuwskanalen).
import { decode, stripHtml } from "./parse";
import { youtubeId } from "../../src/slug";
import { soortVan } from "../../src/soort";

export const YT_NIEUWS: Record<string, string> = {
  NOS: "UC5xziMuoFAOpX9mwUVhe2Jw", "RTL Nieuws": "UCv4NUJ5BGSpJz_leIfayDzQ", "NU.nl": "UCCw1aOc9x3sEjrUzT-qmMGw",
  "Hart van Nederland": "UCgOkhebo_ZU8rawIXsbyPXQ", "RTL Boulevard": "UC2Jbya_u-rQ0xBNHBYXvpTg", Shownieuws: "UCnZkUwDLBgLFEpXSeyEx3YA", "NH Nieuws": "UCSpctzQgGRJV84At2dV73qg", PowNews: "UCHTtspK-G7Wt68awRpTSkiw",
  WNL: "UCUSrVHoJrz68z3Q5qHZZC4w", EenVandaag: "UCjxk-pBIdYXjBQGie4uJGoA", "RTL Z": "UC3lleI2WsaIiW8IzkJ0kIYA", BNR: "UCWALr0VavEm8SgPXGafhFDQ",
  "NOS Stories": "UCoakeH4bmdUYtptWdmoUrRQ", Nieuwsuur: "UCExcZNwh_3Mwm4fF4VSiu2w", "Omroep PowNed": "UCihqgpWn_ns1gJUdhNLsSMQ", Radar: "UCGUhzuD1eYIgJoSGe0c_rNg",
  "NOS Sport": "UCT4oPufBQa0f6C67Fw_HXNg",
  "Haarlem105": "UCFDVl_p6fwkloGr8lraSZgQ",
  "GeenStijl": "UCE51aiJ30nQY14kFY021urg",
  "De Telegraaf": "UC1Et9K-hHf-P_LzQkE_Q3Jw",
  "Ziggo Sport": "UCueOZEvMffxjJyVO1fGiJNQ",
  "ESPN NL": "UCXnPiEv1DoUCDAqDUXT9shQ",
  "OnsOranje": "UCpnmJcBhJqKIHFkKvgdkdMQ",
  "FORMULA 1": "UCB_qr75-ydFVKSF9Dmo6izg",
  "AutoWeek": "UCzToShYR6Sw_k1i6FsdEr6g",
  "Autovisie": "UCAkqAwuyz_qu3vfgAMQPCBw",
};
export const ytUrl = (cid: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`;
export const DUMPERT_URL = "https://api-live.dumpert.nl/mobile_api/json/rss";

export type Video = { titel: string; ai: string; bron: string; href: string; embed?: string; thumb: string; populariteit: string; tijd: string; _score?: number; _pub?: number; soort?: Soort };

export function kortGetal(n: number | undefined | null, eenheid: string) {
  if (n == null) return "";
  let s: string;
  if (n >= 1e6) s = (n / 1e6).toFixed(1).replace(".", ",").replace(",0", "") + "M";
  else if (n >= 1000) s = (n / 1000).toFixed(1).replace(".", ",").replace(",0", "") + "k";
  else s = String(n);
  return `${s} ${eenheid}`;
}
// Alleen een herkenbare status van de embedspeler is bewijs; andere pagina's blijven onbekend.
export function ytEmbedStatus(html: string): string | null {
  return /"(?:previewPlayabilityStatus|playabilityStatus)"\s*:\s*\{\s*"status"\s*:\s*"([A-Z_]+)"/.exec(html.replace(/\\+"/g, '"'))?.[1] || null;
}

export function ytEmbedGeblokkeerd(html: string): boolean | null {
  const tekst = html.replace(/\\+"/g, '"');
  const m = /"(?:previewPlayabilityStatus|playabilityStatus)"\s*:\s*\{\s*"status"\s*:\s*"([A-Z_]+)"/.exec(tekst);
  if (!m) return null;
  if (m[1] === "OK") return false;
  if (m[1] === "UNPLAYABLE" && /blocked it from display/i.test(tekst)) return true;
  return null;
}

export function ytVideoId(v: { embed?: string; href?: string }): string | null {
  for (const u of [v.embed, v.href]) {
    const id = youtubeId(u || "");
    if (id && /^[\w-]{11}$/.test(id)) return id;
  }
  return null;
}

// Deze kanalen blokkeren het insluiten van Shorts, ook als een servercontrole speelbaar meldt.
export const YT_SHORTS_GEBLOKKEERDE_KANALEN = new Set(["FORMULA 1"]);
export function ytGeblokkeerdeShorts(videos: (Video & { _k?: string; _kanaal?: string })[]): string[] {
  return [...new Set(videos.filter((v) => v.bron === "YouTube" && YT_SHORTS_GEBLOKKEERDE_KANALEN.has(v._k || v._kanaal || "") && soortVan(v) === "short")
    .map(ytVideoId).filter((id): id is string => !!id))];
}

export type YtDiag = { id: string; http: number; uitkomst: "geblokkeerd" | "speelbaar" | "onbekend"; reden?: string; status: string | null; titel: string; host: string; redirectHost: string; oembed: number };
export function ytCombineer(id: string, embed: { status: number; json?: any; err?: string } | undefined, oembed: { status: number } | undefined): YtDiag {
  const d = embed?.json || {};
  const geblokkeerd = d.geblokkeerd === true || [401, 403, 404].includes(oembed?.status || 0);
  const speelbaar = !geblokkeerd && d.geblokkeerd === false;
  const reden = d.reden || (embed?.err ? "fout" : "geen-status");
  return { id, http: embed?.status || 0, uitkomst: geblokkeerd ? "geblokkeerd" : speelbaar ? "speelbaar" : "onbekend", ...(!geblokkeerd && !speelbaar ? { reden } : {}), status: d.status || null, titel: d.titel || "", host: d.host || "", redirectHost: d.redirectHost || "", oembed: oembed?.status || 0 };
}

export type YtCache = Record<string, { geblokkeerd: boolean | null; at: number }>;

export function ytBlokkades(ids: string[], kanaalBlokkades: string[], cache: YtCache): string[] {
  const kanalen = new Set(kanaalBlokkades);
  return ids.filter((id) => kanalen.has(id) || cache[id]?.geblokkeerd === true);
}

export function ruimYtCache(cache: YtCache | undefined, nu: number): YtCache {
  return Object.fromEntries(Object.entries(cache || {}).filter(([id, v]) =>
    /^[\w-]{11}$/.test(id) && v && (typeof v.geblokkeerd === "boolean" || v.geblokkeerd === null) && Number.isFinite(v.at) && v.at <= nu && nu - v.at < (v.geblokkeerd === null ? 3600e3 : (v.geblokkeerd ? 2 : 7) * 86400e3)
  ).sort((a, b) => b[1].at - a[1].at).slice(0, 300));
}

export function ytNieuweControles(ids: string[], cache: YtCache, max = 15): string[] {
  return [...new Set(ids)].filter((id) => !cache[id]).slice(0, max);
}

/** Lees uitsluitend openbare RSS-velden; ontbrekende thumbnails blijven leeg. */
export function parseDumpert(xml: string, hhmm: (t: number) => string): (Video & { _pub: number })[] {
  if (!/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error("geen Dumpert RSS-feed");
  const out: (Video & { _pub: number })[] = [];
  for (const item of xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || []) {
    const veld = (naam: string) => decode((new RegExp(`<${naam}[^>]*>([\\s\\S]*?)<\/${naam}>`, "i").exec(item)?.[1] || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
    const titel = veld("title"), href = veld("link"), pub = Date.parse(veld("pubDate"));
    try {
      const u = new URL(href);
      if (!titel || !Number.isFinite(pub) || u.protocol !== "https:" || u.username || u.password || u.port || !["dumpert.nl", "www.dumpert.nl"].includes(u.hostname) || !/^\/item\/[\w-]+\/?$/.test(u.pathname)) continue;
    } catch { continue; }
    const thumb = decode(/<media:thumbnail\b[^>]*\burl=["']([^"']+)["']/i.exec(item)?.[1] || "");
    out.push({ titel, ai: "", bron: "Dumpert", href, thumb: /^https:\/\//i.test(thumb) ? thumb : "", populariteit: "", tijd: hhmm(pub), _pub: pub });
  }
  return out;
}

/** Bronbeschrijving inkorten op een woordgrens met "…" (geen half woord, #2612). */
const woordKap = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, "").replace(/[\s.,:;!?-]+$/, "")}…`);

export function parseYouTube(xml: string, kanaal: string, since: number, hhmm: (t: number) => string): Video[] {
  const out: Video[] = [];
  for (const e of xml.match(/<entry>[\s\S]*?<\/entry>/g) || []) {
    const pub = Date.parse(/<published>(.*?)<\/published>/.exec(e)?.[1] || "");
    if (!(pub >= since)) continue;
    const vid = /<yt:videoId>(.*?)<\/yt:videoId>/.exec(e)?.[1];
    if (!vid) continue;
    const views = /views="(\d+)"/.exec(e);
    const desc = /<media:description>([\s\S]*?)<\/media:description>/.exec(e);
    out.push({
      titel: decode(/<title>(.*?)<\/title>/.exec(e)?.[1] || "").trim(), ai: desc ? woordKap(stripHtml(desc[1]), 300) : "", bron: "YouTube",
      href: /<link rel="alternate" href="([^"]+)"/.exec(e)?.[1] || `https://www.youtube.com/watch?v=${vid}`,
      embed: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`, thumb: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      populariteit: views ? kortGetal(+views[1], "views") : "", tijd: hhmm(pub), _score: views ? +views[1] : 0, _pub: pub,
      ...({ _kanaal: kanaal } as any),
    });
  }
  return out;
}


// ---------------------------------------------------------------- Shorts vs. Journaals
/** "journaal" = uitzending/reportage (liggend, langer); "short" = kort clipje (YouTube Shorts, Reels, X). */
export type Soort = "short" | "journaal";
// De invoer is al ontdubbeld en op score gesorteerd.
export function selecteerFilmpjes<T extends { bron?: string; soort?: string }>(videos: T[]): T[] {
  const gereserveerd = new Set<T>();
  for (const bron of ["X", "Instagram"]) {
    for (const video of videos.filter((v) => v.bron === bron).slice(0, 2)) gereserveerd.add(video);
  }
  return ([["short", 18], ["journaal", 14]] as const).flatMap(([soort, max]) => {
    const kandidaten = videos.filter((v) => v.soort === soort);
    const vast = kandidaten.filter((v) => gereserveerd.has(v));
    const gekozen = new Set([...vast, ...kandidaten.filter((v) => !gereserveerd.has(v)).slice(0, max - vast.length)]);
    return kandidaten.filter((v) => gekozen.has(v));
  });
}
export { soortVan };

// ---------------------------------------------------------------- Instagram (zonder login)
// Kittygram blokkeert Cloudflare-IP's (HTTP 500 "Blocked"). Instagram's eigen profiel-embed
// (instagram.com/<naam>/embed/) is openbaar en geeft de laatste 6 posts met echte tijd, tekst en of het een video is.
export const igUser = (url: string) => /kg\.meowing\.de\/([^/]+)\/atom\.xml|instagram\.com\/([\w.]+)\/?(?:embed\/?)?$/i.exec(url)?.slice(1).find(Boolean) || "";
export const igProfileUrl = (user: string) => `https://www.instagram.com/${user}/embed/`;
export const igPostEmbed = (code: string) => `https://www.instagram.com/p/${code}/embed/captioned/`;
type IgPost = { code: string; video: boolean; t: number; text: string; img: string; likes: number; user: string };
export function parseIgProfile(html: string): IgPost[] {
  const m = /"contextJSON":"((?:[^"\\]|\\.)*)"/.exec(html);
  if (!m) throw new Error("geen Instagram-embeddata");
  const ctx = JSON.parse(JSON.parse(`"${m[1]}"`)).context || {};
  return (ctx.graphql_media || []).map((g: any) => g.shortcode_media).filter(Boolean).map((s: any) => ({
    code: s.shortcode, video: !!s.is_video, t: (s.taken_at_timestamp || 0) * 1000,
    text: String(s.edge_media_to_caption?.edges?.[0]?.node?.text || "").trim(),
    img: s.display_resources?.[0]?.src || s.display_url || "", likes: s.edge_liked_by?.count || 0, user: s.owner?.username || ctx.username || "",
  }));
}
/** MP4-adres uit de post-embed (openbaar, ondertekend, enkele dagen geldig; CORS/CORP staan open). */
export function igVideoUrl(html: string): string {
  const m = /video_url(?:\\+)?":(?:\\+)?"(https:[^"]+?\.mp4[^"]*?)(?:\\+)?"/.exec(html);
  if (!m) return "";
  return m[1].replace(/\\+\//g, "/").replace(/\\+u0026/g, "&").replace(/\\+/g, "");
}
const eersteZin = (s: string) => (s.match(/^[\s\S]{15,140}?[.!?](\s|$)/)?.[0] || s.split("\n")[0]).replace(/\s+/g, " ").trim();
export function igVideo(p: IgPost, mp4: string, naam: string, hhmm: (t: number) => string): Video {
  const tekst = p.text.replace(/(\s*#[\p{L}\d_]+)+\s*$/u, "").trim();
  let titel = eersteZin(tekst) || `Video van ${naam}`;
  if (titel.length > 110) titel = titel.slice(0, 107).replace(/\s+\S*$/, "") + "…";
  const rest = tekst.slice(tekst.indexOf(titel) >= 0 ? titel.length : 0).replace(/\s+/g, " ").trim();
  return {
    titel, ai: rest.length > 140 ? rest.slice(0, 137).replace(/\s+\S*$/, "") + "…" : rest, bron: "Instagram",
    href: `https://www.instagram.com/reel/${p.code}/`, embed: mp4, thumb: p.img, populariteit: p.likes ? kortGetal(p.likes, "likes") : "",
    tijd: hhmm(p.t), _score: p.likes * 20, _pub: p.t, soort: "short", ...({ _k: naam } as any),
  };
}
