import assert from "node:assert/strict";
import { planVoorladen, laagsteVariant, segmenten, type Hulp, type Speler } from "../src/voorladen";
import type { Video } from "../src/types";
import { readFileSync } from "node:fs";
import { segmentenBereik } from "../src/voorladen";

const t = (naam: string, f: () => void) => {
  f();
  console.log("✓", naam);
};
const vid = (id: string, embed: string, thumb = `https://img.example/${id}.jpg`): Video =>
  ({ titel: id, ai: "", bron: "x", href: `https://x.nl/${id}`, embed, thumb, populariteit: "", tijd: "" });
// kleine stand-in voor playerFor/viaProxy uit video.tsx (die haalt React-componenten mee)
const h: Hulp = {
  playerFor: (v): Speler => (/\.m3u8/.test(v.embed || "") ? { kind: "hls", src: v.embed! } : /\.mp4/.test(v.embed || "") ? { kind: "mp4", src: v.embed! } : /youtube/.test(v.embed || "") ? { kind: "youtube", src: v.embed! } : null),
  viaProxy: (s) => s,
};
const hls = (n: number) => Array.from({ length: n }, (_, i) => vid(`h${i}`, `https://media.example/v/${i}/index.m3u8`));
const flm = (n: number) => Array.from({ length: n }, (_, i) => vid(`f${i}`, `https://scontent-lis1-1.cdninstagram.com/o1/${i}.mp4?x=1`));

t("alle verbindingen: 6 thumbs per tab, chunk, 2 hls via proxy, eerste mp4, preconnect", () => {
  const p = planVoorladen([...flm(4).slice(0, 1), ...hls(3), ...flm(4).slice(1)], false, h);
  assert.equal(p.thumbs.length, 6);
  assert.equal(p.hlsChunk, true);
  assert.deepEqual(p.hls, ["https://media.example/v/0/index.m3u8", "https://media.example/v/1/index.m3u8"]);
  assert.equal(p.mp4, flm(1)[0].embed);
  assert.deepEqual(p.preconnect, ["https://scontent-lis1-1.cdninstagram.com"]);
});
t("Safari: geen hls.js-chunk, preconnect rechtstreeks naar de videobron", () => {
  const p = planVoorladen(hls(4), true, h);
  assert.equal(p.hlsChunk, false);
  assert.deepEqual(p.hls, []);
  assert.deepEqual(p.preconnect, ["https://media.example"]);
  assert.equal(p.thumbs.length, 4);
});
t("ontdubbelen en ongeldige thumbs", () => {
  const a = vid("a", "https://media.example/v/a/index.m3u8", "https://img.example/zelfde.jpg");
  const b = vid("b", "https://media.example/v/a/index.m3u8", "https://img.example/zelfde.jpg");
  const c = vid("c", "https://media.example/v/c/index.m3u8", "javascript:alert(1)");
  const d = vid("d", "https://media.example/v/d/index.m3u8", "");
  const p = planVoorladen([a, b, c, d], false, h);
  assert.deepEqual(p.thumbs, ["https://img.example/zelfde.jpg"]);
  assert.deepEqual(p.hls, ["https://media.example/v/a/index.m3u8", "https://media.example/v/c/index.m3u8"]);
});
t("youtube: alleen preconnect; mp4 buiten de eerste drie telt niet", () => {
  const yt = vid("y", "https://www.youtube-nocookie.com/embed/abcdefghijk");
  const p = planVoorladen([yt, ...flm(1).map((v) => ({ ...v, embed: "x" })), vid("z", "x"), ...flm(2)], false, h);
  assert.deepEqual(p.preconnect, ["https://www.youtube-nocookie.com"]);
  assert.equal(p.mp4, null);
});
t("Video-thumbs blijven bij voorladen", () => {
  const d = vid("d", "https://media.example/vid/ab/index.m3u8", "https://media.example/vid/ab/poster-small.jpg");
  const f = vid("f", "x", "https://img.example/f.jpg");
  const p = planVoorladen([f, d], false, h);
  assert.deepEqual(p.thumbs, ["https://img.example/f.jpg", "https://media.example/vid/ab/poster-small.jpg"]);
});
t("zonder video (Home): alleen thumbs, geen chunk/hls/mp4/preconnect; met video hetzelfde als voorheen", () => {
  const hls2 = [vid("h1", "https://media.example/v/h1/index.m3u8"), vid("h2", "https://media.example/v/h2/index.m3u8")];
  const zonder = planVoorladen([...hls2, ...flm(6)], false, h, false);
  assert.equal(zonder.thumbs.length, 6);
  assert.deepEqual({ ...zonder, thumbs: [] }, { thumbs: [], preconnect: [], hlsChunk: false, hls: [], mp4: null });
  const met = planVoorladen([...hls2, ...flm(6)], false, h, true);
  assert.deepEqual(met, planVoorladen([...hls2, ...flm(6)], false, h));
  assert.equal(met.hlsChunk, true);
  assert.equal(met.hls.length, 2);
  assert.ok(met.mp4);
  assert.deepEqual(met.thumbs, zonder.thumbs);
});
t("playlist: tussenregels tussen varianttag en URI", () => {
  const b = "https://s.nl/a/master.m3u8";
  const tus = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\nhi/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=500000\n\n# commentaar\n  \nlo/index.m3u8\n";
  assert.equal(laagsteVariant(tus, b), "https://s.nl/a/lo/index.m3u8");
  // ontbrekende URI: volgende tag of einde; die variant telt niet mee
  const mis = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\n#EXT-X-STREAM-INF:BANDWIDTH=900\nhi/index.m3u8\n";
  assert.equal(laagsteVariant(mis, b), "https://s.nl/a/hi/index.m3u8");
  assert.equal(laagsteVariant("#EXT-X-STREAM-INF:BANDWIDTH=10\n\n#c\n", b), "");
});
t("lege lijsten", () => {
  assert.deepEqual(planVoorladen([], false, h), { thumbs: [], preconnect: [], hlsChunk: false, hls: [], mp4: null });
});
t("playlist: laagste variant en eerste segmenten", () => {
  const m = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\nhi/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=1x1\nlo/index.m3u8\n";
  assert.equal(laagsteVariant(m, "https://s.nl/a/master.m3u8"), "https://s.nl/a/lo/index.m3u8");
  assert.equal(laagsteVariant("#EXTM3U\n", "https://s.nl/a/"), "");
  const v = "#EXTM3U\n#EXTINF:4,\ns0.ts\n#EXTINF:4,\ns1.ts\n#EXTINF:4,\ns2.ts\n";
  assert.deepEqual(segmenten(v, "https://s.nl/a/lo/index.m3u8"), ["https://s.nl/a/lo/s0.ts", "https://s.nl/a/lo/s1.ts"]);
});

// ---- samengevoegd uit tests/regressie/1255-hls-bytebereik.test.ts (eigen scope) ----
{
const basis = "https://video.example/";
const gewoon = readFileSync("tests/regressie/fixtures/voorladen-1114/playlist.m3u8", "utf8");
assert.deepEqual(segmentenBereik(gewoon, basis), [{ url: `${basis}segment.ts` }]);

// Een synthetische playlist: voor dit probleem is geen echte playlist aangeleverd.
const bereiken = "#EXTM3U\n#EXT-X-BYTERANGE:100@0\ngroot.mp4\n#EXT-X-BYTERANGE:50\ngroot.mp4";
assert.deepEqual(segmentenBereik(bereiken, basis), [
  { url: `${basis}groot.mp4`, bereik: { van: 0, tot: 99 } },
  { url: `${basis}groot.mp4`, bereik: { van: 100, tot: 149 } },
]);
assert.deepEqual(segmentenBereik(`${bereiken}\nander.ts\n#EXT-X-BYTERANGE:10\ngroot.mp4`, basis, 4).length, 3);
console.log("✓ HLS-bytebereiken sluiten alleen aan op het vorige segment; gewone playlists blijven werken");
}
