import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { parseYouTube, soortVan, selecteerFilmpjes, ytGeblokkeerdeShorts, ytBlokkades, YT_NIEUWS } from "../worker/src/videos";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
let n = 0;
const t = async (naam: string, fn: () => Promise<void>) => { await fn(); n++; console.log("✓", naam); };
await t("socials krijgen plaats binnen de plafonds en behouden scorevolgorde", async () => {
  const videos = [
    ...Array.from({ length: 22 }, (_, i) => ({ bron: "YouTube", soort: "short", id: `s${i}` })),
    ...Array.from({ length: 16 }, (_, i) => ({ bron: "YouTube", soort: "journaal", id: `j${i}` })),
    { bron: "X", soort: "journaal", id: "x" },
    ...Array.from({ length: 5 }, (_, i) => ({ bron: "Instagram", soort: "short", id: `i${i}` })),
  ];
  const gekozen = selecteerFilmpjes(videos);
  assert.equal(gekozen.filter((v) => v.soort === "short").length, 18);
  assert.equal(gekozen.filter((v) => v.soort === "journaal").length, 14);
  assert.deepEqual(gekozen.filter((v) => v.bron !== "YouTube").map((v) => v.id), ["i0", "i1", "x"]);
  for (const soort of ["short", "journaal"]) {
    assert.deepEqual(gekozen.filter((v) => v.soort === soort), videos.filter((v) => v.soort === soort && gekozen.includes(v)));
  }
});
await t("YouTube-nieuwskanalen bevatten de nieuwe kanalen", async () => {
  assert.equal(YT_NIEUWS["NOS Stories"], "UCoakeH4bmdUYtptWdmoUrRQ");
  assert.equal(YT_NIEUWS["Nieuwsuur"], "UCExcZNwh_3Mwm4fF4VSiu2w");
  assert.equal(YT_NIEUWS["Omroep PowNed"], "UCihqgpWn_ns1gJUdhNLsSMQ");
  assert.equal(YT_NIEUWS["Radar"], "UCGUhzuD1eYIgJoSGe0c_rNg");
});
await t("YouTube-Short krijgt een embed en de soort short", async () => {
  const xml = `<feed><entry><yt:videoId>abcdefghijk</yt:videoId><title>Kort nieuws</title><link rel="alternate" href="https://www.youtube.com/shorts/abcdefghijk"/><published>2026-10-29T12:00:00Z</published></entry></feed>`;
  const videos = parseYouTube(xml, "NOS Stories", Date.parse("2026-10-28T00:00:00Z"), () => "13:00");
  assert.equal(videos.length, 1);
  assert.equal(videos[0].embed, "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0");
  assert.equal(soortVan(videos[0]), "short");
});
await t("F1-Shorts worden ondanks een speelbare cache geblokkeerd, lange video's blijven staan", async () => {
  const entry = (id: string, pad: string) => `<entry><yt:videoId>${id}</yt:videoId><title>Video</title><link rel="alternate" href="https://www.youtube.com/${pad}/${id}"/><published>2026-10-29T12:00:00Z</published></entry>`;
  const f1 = parseYouTube(entry("gmkJBKiE77Q", "shorts") + entry("oCN0cP1RnFc", "shorts") + entry("abcdefghijk", "watch"), "FORMULA 1", 0, () => "13:00");
  const ander = parseYouTube(entry("12345678901", "shorts"), "NOS Sport", 0, () => "13:00");
  const ids = ytGeblokkeerdeShorts([...f1, ...ander]);
  assert.deepEqual(ids, ["gmkJBKiE77Q", "oCN0cP1RnFc"]);
  const cache = { gmkJBKiE77Q: { geblokkeerd: false, at: Date.now() } };
  const geblokkeerd = ytBlokkades([...ids, "abcdefghijk", "12345678901"], ids, cache);
  assert.deepEqual(geblokkeerd, ids);
  assert.deepEqual(selecteerFilmpjes([...f1, ...ander].filter((v) => !geblokkeerd.some((id) => v.embed?.includes(id))).map((v) => ({ ...v, soort: soortVan(v) }))).map((v) => v.href), [ander[0].href, f1[2].href]);
});
await t("Sport- en autokanalen en NOS Sport-Short", async () => {
  assert.equal(YT_NIEUWS["NOS Sport"], "UCT4oPufBQa0f6C67Fw_HXNg");
  assert.equal(YT_NIEUWS["Ziggo Sport"], "UCueOZEvMffxjJyVO1fGiJNQ");
  assert.equal(YT_NIEUWS["ESPN NL"], "UCXnPiEv1DoUCDAqDUXT9shQ");
  assert.equal(YT_NIEUWS["OnsOranje"], "UCpnmJcBhJqKIHFkKvgdkdMQ");
  assert.equal(YT_NIEUWS["FORMULA 1"], "UCB_qr75-ydFVKSF9Dmo6izg");
  assert.equal(YT_NIEUWS["AutoWeek"], "UCzToShYR6Sw_k1i6FsdEr6g");
  assert.equal(YT_NIEUWS["Autovisie"], "UCAkqAwuyz_qu3vfgAMQPCBw");
  const xml = `<feed><entry><yt:videoId>abcdefghijk</yt:videoId><title>Sport</title><link rel="alternate" href="https://www.youtube.com/shorts/abcdefghijk"/><published>2026-10-29T12:00:00Z</published></entry></feed>`;
  const videos = parseYouTube(xml, "NOS Sport", Date.parse("2026-10-28T00:00:00Z"), () => "13:00");
  assert.equal(videos.length, 1);
  assert.equal(videos[0].embed, "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0");
  assert.equal(soortVan(videos[0]), "short");
});

console.log(`\n${n} video-tests geslaagd`);
