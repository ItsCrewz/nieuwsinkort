import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { haalYoutube, ruimYoutube, youtubeDag, youtubeWektijd, VIDEO_MARGE, YOUTUBE_DAGLIMIET, YOUTUBE_DATA, YOUTUBE_INTERVAL } from "../worker/src/youtube-api";
import { verseYoutube, YOUTUBE_MAX_LEEFTIJD } from "../src/youtube-api";
import { YT_NIEUWS } from "../worker/src/videos";
import { slim, merge } from "../src/dagdata";

const A = "UC5xziMuoFAOpX9mwUVhe2Jw", B = "UCv4NUJ5BGSpJz_leIfayDzQ";
let nu = Date.parse("2026-12-29T10:00:00Z");
const klok = () => nu;
function opslag() {
  const map = new Map<string, any>();
  return { map, get: async <T>(k: string): Promise<T | undefined> => structuredClone(map.get(k)), put: async (k: string, v: any) => { map.set(k, structuredClone(v)); }, delete: async (k: string) => map.delete(k) };
}
const calls: URL[] = [];
let status = 200, reden = "", variant = "goed";
const netwerk = (async (input: any) => {
  const u = new URL(String(input)); calls.push(u);
  assert.ok(["channels", "playlistItems", "videos"].includes(u.pathname.split("/").at(-1)!));
  if (status !== 200 || reden) return Response.json({ error: { errors: [{ reason: reden }] } }, { status });
  if (u.pathname.endsWith("channels")) return Response.json({ items: (u.searchParams.get("id") || "").split(",").map((id) => ({ id, contentDetails: { relatedPlaylists: { uploads: "UU" + id.slice(2) } } })) });
  if (u.pathname.endsWith("playlistItems")) return Response.json({ items: [{ contentDetails: { videoId: "IWIHfyXCL7o" } }] });
  const fixture = JSON.parse(readFileSync("tests/fixtures/artikelvideo-wk-darts.json", "utf8"));
  return Response.json({ items: [{ id: "IWIHfyXCL7o", snippet: { title: fixture.video.titel, channelTitle: "NOS Sport", channelId: A, publishedAt: new Date(nu).toISOString() }, status: { embeddable: variant !== "geblokkeerd", madeForKids: variant === "kinderen", privacyStatus: variant === "prive" ? "private" : "public" } }] });
}) as typeof fetch;
const reset = () => { calls.length = 0; status = 200; reden = ""; variant = "goed"; };
const s = opslag();
assert.deepEqual(await haalYoutube(s, undefined, [A], netwerk, klok), []);
assert.equal(calls.length, 0, "zonder sleutel geen API-verzoeken");
const eerste = await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
assert.equal(calls.length, 4, "één channels + twee playlists + één videocontrole");
assert.equal(s.map.get("youtube-api-meter").units, 4);
assert.equal(eerste.length, 1);
assert.equal(eerste[0].titel, JSON.parse(readFileSync("tests/fixtures/artikelvideo-wk-darts.json", "utf8")).video.titel, "originele titel");
assert.deepEqual(Object.keys(eerste[0]).sort(), ["api", "href", "kanaal", "opgehaald", "t", "titel"], "geen thumbnail, beschrijving of AI-data");
assert.deepEqual(await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok), eerste);
assert.equal(calls.length, 4, "twee-uurscache");
nu += YOUTUBE_INTERVAL;
reset();
await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
assert.equal(calls.length, 3, "uploads-playlists blijven gecachet");
assert.equal(s.map.get("youtube-api-meter").units, 7);
nu += YOUTUBE_INTERVAL;
s.map.set("youtube-api-meter", { dag: youtubeDag(nu), units: YOUTUBE_DAGLIMIET - 1 });
reset();
await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
assert.equal(calls.length, 1, "harde limiet stopt midden in een ronde");
assert.equal(s.map.get("youtube-api-meter").units, YOUTUBE_DAGLIMIET);
for (const fout of [{ status: 403, reden: "forbidden" }, { status: 429, reden: "quotaExceeded" }]) {
  nu += 86400e3;
  reset(); status = fout.status; reden = fout.reden;
  await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
  assert.equal(calls.length, 1, "geen volgende call na 403/quotumfout");
  assert.equal(s.map.get("youtube-api-meter").units, 1, "fout kost één unit");
  assert.equal(s.map.get("youtube-api-meter").stop, true);
  nu += YOUTUBE_INTERVAL; reset();
  await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
  assert.equal(calls.length, 0, "blijft gestopt op dezelfde Pacific-dag");
}
nu += 86400e3; reset();
await haalYoutube(s, "uitsluitend-testwaarde", [A, B], netwerk, klok);
assert.equal(calls.length, 3, "volgende quotumdag weer ophalen");
for (const v of ["geblokkeerd", "kinderen", "prive"]) {
  nu += YOUTUBE_INTERVAL; reset(); variant = v;
  assert.deepEqual(await haalYoutube(s, "uitsluitend-testwaarde", [A], netwerk, klok), [], v);
}
nu += YOUTUBE_INTERVAL; reset();
await haalYoutube(s, "uitsluitend-testwaarde", [A], netwerk, klok);
const cache = s.map.get(YOUTUBE_DATA);
const verval = cache.videos[0].opgehaald + YOUTUBE_MAX_LEEFTIJD;
assert.equal(verseYoutube(cache.videos, verval - 1).length, 1);
assert.equal(verseYoutube(cache.videos, verval).length, 0, "exact na 30 dagen weg");
assert.equal(await youtubeWektijd(s), Math.min(...Object.values(cache.kanalen).map((k: any) => k.at + YOUTUBE_MAX_LEEFTIJD), cache.videos[0].opgehaald + YOUTUBE_MAX_LEEFTIJD - VIDEO_MARGE));
nu = verval; reset(); status = 403;
assert.deepEqual(await haalYoutube(s, "uitsluitend-testwaarde", [A], netwerk, klok), [], "ook bij API-uitval geen vervallen video");
assert.equal(s.map.get(YOUTUBE_DATA).videos.length, 0);
assert.equal(calls[0].pathname.endsWith("channels"), true, "playlist-ID na 30 dagen opnieuw opvragen");
await ruimYoutube(s, nu + YOUTUBE_MAX_LEEFTIJD);
assert.equal(s.map.has(YOUTUBE_DATA), false, "alarm kan alle verlopen metadata verwijderen");
assert.deepEqual(verseYoutube([{ ...eerste[0], api: undefined }], eerste[0].opgehaald), [], "RSS zonder API-herkomst geweigerd");
// Vaste klok: de uitkomst mag niet afhangen van het moment waarop de test draait.
const echteNu = Date.now, vervallen = eerste[0].opgehaald + YOUTUBE_MAX_LEEFTIJD;
Date.now = () => vervallen - 1;
assert.equal(slim({ artikelVideos: eerste }).artikelVideos.length, 1);
Date.now = () => vervallen;
assert.deepEqual(slim({ artikelVideos: eerste }).artikelVideos, [], "server verwijdert oude API-data");
assert.equal(youtubeDag(Date.parse("2026-12-29T07:59:59Z")), "2026-12-28");
assert.equal(youtubeDag(Date.parse("2026-12-29T08:00:00Z")), "2026-12-29");
assert.equal(youtubeDag(Date.parse("2026-07-01T06:59:59Z")), "2026-06-30");
assert.equal(youtubeDag(Date.parse("2026-07-01T07:00:00Z")), "2026-07-01");
const bronnen = JSON.parse(readFileSync("public/bronnen.json", "utf8"));
const ids = new Set([...Object.values(YT_NIEUWS), ...[...JSON.stringify(bronnen).matchAll(/channel_id=([\w-]+)/g)].map((m) => m[1])]);
assert.equal(ids.size, 37, "alle bestaande kanalen inclusief Politiek");
const gegenereerd = new Date(vervallen).toISOString();
const merged: any = merge({ items: [], filmpjes: [], gegenereerd }, { items: [], filmpjes: [], artikelVideos: eerste, gegenereerd });
assert.deepEqual(merged.artikelVideos, [], "merge neemt geen vervallen metadata over");
Date.now = echteNu;

// Eén verdwenen uploadlijst (404) raakt alleen dat kanaal.
const meldingen: unknown[][] = [], echteError = console.error, echteFetch = globalThis.fetch;
console.error = (...a: unknown[]) => { meldingen.push(a); };
let weg = ["UU" + B.slice(2)];
const half = (async (input: any) => {
  const u = new URL(String(input));
  return weg.includes(u.searchParams.get("playlistId") || "") ? Response.json({ error: { errors: [{ reason: "playlistNotFound" }] } }, { status: 404 }) : netwerk(input);
}) as typeof fetch;
nu += 86400e3; reset();
const s404 = opslag();
assert.equal((await haalYoutube(s404, "uitsluitend-testwaarde", [B, A], half, klok)).length, 1, "overige kanalen worden gepubliceerd");
assert.equal(s404.map.get("youtube-api-meter").stop, undefined);
assert.deepEqual(meldingen, [["artikelvideo: kanaal overgeslagen"]], "vaste melding zonder URL, sleutel of foutobject");
weg = ["UU" + A.slice(2), "UU" + B.slice(2)];
nu += YOUTUBE_INTERVAL;
assert.equal((await haalYoutube(s404, "uitsluitend-testwaarde", [A, B], half, klok)).length, 1, "alles mislukt: eerdere data blijft");

// Standaardpad zonder netwerk-mock: Workers accepteert alleen "follow" of "manual".
let omleiding = false;
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  if (init?.redirect !== "manual") throw new TypeError("Invalid redirect value");
  return omleiding ? Response.json({ items: [] }, { status: 302 }) : netwerk(input);
}) as typeof fetch;
nu += YOUTUBE_INTERVAL; reset();
const sStandaard = opslag();
assert.equal((await haalYoutube(sStandaard, "uitsluitend-testwaarde", [A], undefined, klok)).length, 1, "standaardpad haalt video's op");
omleiding = true; nu += YOUTUBE_INTERVAL; reset();
assert.equal((await haalYoutube(sStandaard, "uitsluitend-testwaarde", [A], undefined, klok)).length, 1, "3xx geweigerd, eerdere data blijft");
globalThis.fetch = echteFetch;
console.error = echteError;
console.log("YouTube API: quotum, cache, terugval, fouten en verval geslaagd");
