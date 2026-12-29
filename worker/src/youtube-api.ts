// De Budget-DO draait hooguit één ronde tegelijk: reserveren vóór netwerk-I/O, geen KV-teller.
import { YOUTUBE_MAX_LEEFTIJD, verseYoutube, type ArtikelYoutube } from "../../src/youtube-api";
import { UA } from "./ua";
import { haal } from "./haal";

const apiFetch: typeof fetch = (input) => haal(String(input), { ua: UA, accept: "application/json", timeout: 10000, redirect: "manual" });
/** Quotum, daglimiet of rondetijd op: de hele ronde stopt. Elke andere fout raakt alleen die ene call. */
class Stop extends Error {}
export const YOUTUBE_DAGLIMIET = 600;
export const YOUTUBE_INTERVAL = 2 * 3600e3;
const KANAAL_VERS = 29 * 86400e3;
/** Video's gaan een dag vóór de bewaartermijn weg, zodat ook een oudere KV-kopie op tijd wordt opgeschoond. */
export const VIDEO_MARGE = 86400e3;
export const YOUTUBE_DATA = "youtube-api-data";
const METER = "youtube-api-meter";
interface Opslag { get<T>(key: string): Promise<T | undefined>; put(key: string, value: any): Promise<unknown>; delete(key: string): Promise<unknown> }
type Meter = { dag: string; units: number; stop?: boolean };
const PARALLEL = 6; // Workers: hooguit zes open verbindingen
const RONDE_MAX = 30000; // de uurrun wacht op de ronde
type Data = { poging: number; bezig?: boolean; kanalen: Record<string, { playlist: string; at: number }>; videos: ArtikelYoutube[] };
export const youtubeDag = (nu: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nu));

export async function ruimYoutube(opslag: Opslag, nu: number) {
  const d = await opslag.get<Data>(YOUTUBE_DATA);
  if (!d) return;
  d.kanalen = Object.fromEntries(Object.entries(d.kanalen).filter(([, k]) => nu - k.at < YOUTUBE_MAX_LEEFTIJD));
  d.videos = verseYoutube(d.videos, nu + VIDEO_MARGE);
  if (!Object.keys(d.kanalen).length && !d.videos.length && nu - d.poging >= YOUTUBE_INTERVAL) await opslag.delete(YOUTUBE_DATA);
  else await opslag.put(YOUTUBE_DATA, d);
}

interface VideoKv { get(key: string, type: "json"): Promise<any>; put(key: string, value: string): Promise<unknown>; delete(key: string): Promise<unknown> }
/** Alleen als de uurrun weken stilstaat: verlopen metadata uit KV halen. Geen vervaltijd op de sleutels, want dan verdwijnen ook de artikelen. */
export async function ruimKvYoutube(kv: VideoKv, nu: number) {
  const uur = await kv.get("uur", "json");
  if (!Array.isArray(uur?.artikelVideos)) return;
  const vers = verseYoutube(uur.artikelVideos, nu + VIDEO_MARGE);
  if (vers.length === uur.artikelVideos.length) return;
  await kv.delete("data-vooraf"); // afgeleide kopie; zonder valt de Function terug op `uur`
  await kv.put("uur", JSON.stringify({ ...uur, artikelVideos: vers }));
}

/** Hooguit één ronde tegelijk (Budget bewaakt dat, buiten zijn budgetmutex); maximaal 45 netwerkcalls per DO-aanroep.
 *  `bezig` bij de start betekent dus dat de vorige ronde is afgebroken: die hoeft niet twee uur te wachten. */
export async function haalYoutube(opslag: Opslag, sleutel: string | undefined, kanalen: string[], netwerk: typeof fetch = apiFetch, klok = Date.now): Promise<ArtikelYoutube[]> {
  const nu = klok();
  if (!sleutel) { await opslag.delete(YOUTUBE_DATA); return []; }
  await ruimYoutube(opslag, nu);
  const ids = [...new Set(kanalen.filter((id) => /^UC[\w-]{22}$/.test(id)))].slice(0, 40);
  const d = await opslag.get<Data>(YOUTUBE_DATA) || { poging: 0, kanalen: {}, videos: [] };
  const vers = () => verseYoutube(d.videos, klok());
  if (!d.bezig && nu - d.poging < YOUTUBE_INTERVAL) return vers();
  d.poging = nu;
  d.bezig = true;
  await opslag.put(YOUTUBE_DATA, d); // ook een mislukte ronde wacht twee uur
  // Tellerwijzigingen lopen achter elkaar, anders overschrijven parallelle calls elkaars unit of stop.
  let rij: Promise<unknown> = Promise.resolve();
  const meter = (wijzig: (m: Meter) => void) => {
    const r = rij.then(async () => {
      const dag = youtubeDag(klok());
      let m = await opslag.get<Meter>(METER);
      if (!m || m.dag !== dag) m = { dag, units: 0 };
      wijzig(m);
      await opslag.put(METER, m);
    });
    rij = r.catch(() => {}); // de fout zelf gaat via `r` naar de aanroeper
    return r;
  };
  const api = async (pad: string, params: Record<string, string>) => {
    if (klok() - nu > RONDE_MAX) throw new Stop();
    await meter((m) => {
      if (m.stop || m.units >= YOUTUBE_DAGLIMIET) throw new Stop();
      m.units++; // mislukte en afgebroken calls kosten eveneens één unit
    });
    const u = new URL(`https://www.googleapis.com/youtube/v3/${pad}`);
    u.search = new URLSearchParams({ ...params, key: sleutel }).toString();
    const r = await netwerk(u, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10000), redirect: "manual" }); // Workers kent geen "error"; een 3xx is hieronder niet `ok`
    // Geen foutobjecten, URLs of responsebodies loggen: die kunnen de sleutel bevatten.
    const b: any = await r.json().catch(() => null);
    const quota = b?.error?.errors?.some((e: any) => /quota|dailyLimit/i.test(e?.reason || ""));
    if (r.status === 403 || quota) { await meter((m) => { m.stop = true; }); throw new Stop(); }
    if (!r.ok || b?.error || !Array.isArray(b?.items)) throw new Error("youtube");
    return b.items as any[];
  };
  try {
    const ontbreekt = ids.filter((id) => !d.kanalen[id] || nu - d.kanalen[id].at >= KANAAL_VERS);
    if (ontbreekt.length) try {
      const cs = await api("channels", { part: "contentDetails", id: ontbreekt.join(","), maxResults: "50", fields: "items(id,contentDetails/relatedPlaylists/uploads)" });
      for (const c of cs) {
        const playlist = c.contentDetails?.relatedPlaylists?.uploads;
        if (ontbreekt.includes(c.id) && typeof playlist === "string" && /^[\w-]+$/.test(playlist)) d.kanalen[c.id] = { playlist, at: nu };
      }
      await opslag.put(YOUTUBE_DATA, d);
    } catch (e) {
      if (e instanceof Stop) throw e;
      console.error("artikelvideo: kanaalgegevens niet opgehaald");
    }
    const videoIds = new Set<string>();
    const playlists = ids.flatMap((id) => d.kanalen[id] ? [d.kanalen[id].playlist] : []);
    let gelukt = 0;
    // De eerste alleen: bij een quotumfout blijft het bij één call.
    for (let i = 0, n = 1; i < playlists.length; i += n, n = PARALLEL) {
      const uit = await Promise.allSettled(playlists.slice(i, i + n).map((playlistId) => api("playlistItems", { part: "contentDetails", playlistId, maxResults: "5", fields: "items(contentDetails/videoId)" })));
      for (const r of uit) {
        if (r.status === "rejected") {
          if (r.reason instanceof Stop) throw r.reason;
          console.error("artikelvideo: kanaal overgeslagen");
          continue;
        }
        gelukt++;
        for (const v of r.value.slice(0, 5)) if (/^[\w-]{11}$/.test(v.contentDetails?.videoId)) videoIds.add(v.contentDetails.videoId);
      }
    }
    if (ids.length && !gelukt) throw new Error("youtube"); // niets gecontroleerd: eerdere, niet vervallen data blijft
    const videos: ArtikelYoutube[] = [], alleIds = [...videoIds];
    for (let i = 0; i < alleIds.length; i += 50) {
      const vs = await api("videos", { part: "snippet,status", id: alleIds.slice(i, i + 50).join(","), fields: "items(id,snippet(title,channelId,channelTitle,publishedAt),status(embeddable,madeForKids,privacyStatus))" });
      for (const v of vs) if (alleIds.includes(v.id) && ids.includes(v.snippet?.channelId) && v.status?.embeddable === true && v.status?.privacyStatus === "public" && v.status?.madeForKids === false && typeof v.snippet?.title === "string" && typeof v.snippet?.channelTitle === "string") {
        videos.push({ api: "youtube-v3", titel: v.snippet.title, kanaal: v.snippet.channelTitle, href: `https://www.youtube.com/watch?v=${v.id}`, t: Date.parse(v.snippet.publishedAt), opgehaald: klok() });
      }
    }
    d.videos = verseYoutube(videos, klok());
    await opslag.put(YOUTUBE_DATA, d); // vervangt ook verwijderde/private/geblokkeerde video's
  } catch {
    console.error("artikelvideo: YouTube-ronde afgebroken"); // alleen nog niet vervallen metadata teruggeven
  }
  d.bezig = false;
  await opslag.put(YOUTUBE_DATA, d);
  return vers();
}

export async function youtubeWektijd(opslag: Opslag): Promise<number | null> {
  const d = await opslag.get<Data>(YOUTUBE_DATA);
  const tijden = d ? [...Object.values(d.kanalen).map((k) => k.at + YOUTUBE_MAX_LEEFTIJD), ...d.videos.map((v) => v.opgehaald + YOUTUBE_MAX_LEEFTIJD - VIDEO_MARGE)] : [];
  return tijden.length ? Math.min(...tijden) : null;
}
