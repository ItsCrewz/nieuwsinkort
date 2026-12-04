// #565 punt 23: de YouTube-ID-regexes verschillen bewust en worden hier naast elkaar vastgelegd (niet samengevoegd).
//  - src/slug.ts `youtubeId`: host-/padbewust, id is `[\w-]{6,}` (ruim: ook oude/korte of niet-standaard ids).
//  - worker/src/videos.ts `ytVideoId`: roept `youtubeId` aan en eist daarna precies 11 tekens (`[\w-]{11}`).
//  - worker/src/videos.ts `ruimYtCache` (sleutels) en `dumpertEmbed` (kale id in een Dumpert-variant): `/^[\w-]{11}$/` op de ruwe string.
//  (reddit.ts is met #1502 verwijderd en heeft geen regex meer.) Geen netwerk, geen klok.
import assert from "node:assert/strict";
import { youtubeId } from "../src/slug";
import { dumpertEmbed, ruimYtCache, ytVideoId } from "../worker/src/videos";

let n = 0;
const t = (naam: string, fn: () => void) => { fn(); n++; console.log("✓", naam); };
const ID = "dQw4w9WgXcQ"; // 11 tekens

// Dezelfde voorbeeld-URL's voor beide functies: [url, youtubeId, ytVideoId]
const voorbeelden: [string, string | null, string | null][] = [
  [`https://www.youtube.com/watch?v=${ID}`, ID, ID],
  [`https://www.youtube.com/watch?v=${ID}&t=42s&list=PLabc`, ID, ID],
  [`https://youtube.com/watch?feature=share&v=${ID}`, ID, ID],
  [`https://m.youtube.com/watch?v=${ID}`, ID, ID],
  [`https://youtu.be/${ID}`, ID, ID],
  [`https://youtu.be/${ID}?si=abc123&t=10`, ID, ID],
  [`https://www.youtube.com/shorts/${ID}`, ID, ID],
  [`https://www.youtube.com/shorts/${ID}?feature=share`, ID, ID],
  [`https://www.youtube.com/embed/${ID}`, ID, ID],
  [`https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0`, ID, ID],
  [`https://www.youtube.com/live/${ID}?si=x`, ID, ID],
  ["https://www.youtube.com/watch?v=a-_B1c2D3e4", "a-_B1c2D3e4", "a-_B1c2D3e4"],
  // lengte: youtubeId eist minstens 6, ytVideoId precies 11
  ["https://www.youtube.com/watch?v=abcdef", "abcdef", null],
  ["https://www.youtube.com/watch?v=abcdefghij", "abcdefghij", null],
  ["https://www.youtube.com/watch?v=abcdefghijkl", "abcdefghijkl", null],
  ["https://youtu.be/abcdef", "abcdef", null],
  ["https://www.youtube.com/watch?v=abcde", null, null],
  ["https://youtu.be/abcde", null, null],
  // geen video-URL
  ["https://www.youtube.com/watch", null, null],
  ["https://www.youtube.com/watch?v=", null, null],
  ["https://www.youtube.com/watch?v=ab%20cdefghijk", null, null],
  ["https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv", null, null],
  ["https://www.youtube.com/feeds/videos.xml?channel_id=UCabc", null, null],
  ["https://www.youtube.com/", null, null],
  [`https://www.youtube.com/watch/${ID}`, null, null],
  [`https://notyoutube.com/watch?v=${ID}`, null, null],
  [`https://youtube.com.example.nl/watch?v=${ID}`, null, null],
  [`https://example.nl/embed/${ID}`, null, null],
  [`ftp://youtu.be/${ID}`, null, null],
  [`javascript:youtu.be/${ID}`, null, null],
  ["geen url", null, null],
  ["", null, null],
];

t("youtubeId en ytVideoId op dezelfde set voorbeeld-URL's", () => {
  for (const [url, ytId, ytVid] of voorbeelden) {
    assert.equal(youtubeId(url), ytId, `youtubeId(${url})`);
    assert.equal(ytVideoId({ embed: url }), ytVid, `ytVideoId embed ${url}`);
    assert.equal(ytVideoId({ href: url }), ytVid, `ytVideoId href ${url}`);
  }
});

t("ytVideoId: embed gaat voor href en valt terug als embed geen geldig id heeft", () => {
  assert.equal(ytVideoId({ embed: `https://youtu.be/${ID}`, href: "https://youtu.be/AAAAAAAAAAA" }), ID);
  assert.equal(ytVideoId({ embed: "https://youtu.be/abcdef", href: `https://youtu.be/${ID}` }), ID);
  assert.equal(ytVideoId({}), null);
});

t("ruimYtCache: sleutels moeten precies 11 tekens zijn", () => {
  const nu = 1e12;
  const verse = { geblokkeerd: false, at: nu - 1000 };
  const cache = ruimYtCache({ [ID]: verse, abcdefghij: verse, abcdefghijkl: verse, "ab cdefghijk": verse, "abc-_defgh1": verse }, nu);
  assert.deepEqual(Object.keys(cache).sort(), [ID, "abc-_defgh1"].sort());
});

t("dumpertEmbed: kaal id (YOUTUBE-mediatype) moet precies 11 tekens zijn; een youtube-URL gebruikt youtubeId", () => {
  const item = (mediatype: string, uri: string) => ({ media: [{ mediatype, variants: [{ version: "stream", uri }] }] });
  const embed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
  assert.equal(dumpertEmbed(item("YOUTUBE", ID)), embed(ID));
  assert.notEqual(dumpertEmbed(item("YOUTUBE", "abcdefghij")), embed("abcdefghij"));
  assert.notEqual(dumpertEmbed(item("YOUTUBE", "abcdefghijkl")), embed("abcdefghijkl"));
  assert.equal(dumpertEmbed(item("VIDEO", `https://youtu.be/${ID}`)), embed(ID));
  assert.equal(dumpertEmbed(item("VIDEO", "https://youtu.be/abcdef")), embed("abcdef")); // youtubeId is ruimer dan {11}
});

console.log(`\n${n} YouTube-id-regextests geslaagd`);
