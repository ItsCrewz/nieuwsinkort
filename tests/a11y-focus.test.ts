// #328: ARIA en focus in de bron: slider-waarden, YouTube-iframe zonder tabIndex=-1, focus bij artikel openen/terug.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const scrub = readFileSync("src/feed-scrub.tsx", "utf8");
const youtube = readFileSync("src/feed-youtube.tsx", "utf8");
const app = readFileSync("src/App.tsx", "utf8");
const detail = readFileSync("src/detail.tsx", "utf8");
const kopfocus = readFileSync("src/kopfocus.ts", "utf8");
const t = (name: string, fn: () => void) => { fn(); console.log("✓", name); };

t("scrubber heeft altijd aria-valuenow en aria-valuetext", () => {
  const slider = scrub.slice(scrub.indexOf('role="slider"'), scrub.indexOf("onPointerDown={enabled"));
  assert.match(slider, /aria-valuenow=\{[^}]*: 0\}/);
  assert.doesNotMatch(slider, /aria-valuenow=\{[^}]*undefined/);
  assert.match(slider, /aria-valuetext=/);
  assert.match(scrub, /scrubDoel\(e\.key/); // pijlen/Home/End: zie tests/scrub-toetsen.test.ts
});

t("YouTube-iframe is niet uit de tabvolgorde gehaald", () => {
  const iframe = youtube.slice(youtube.indexOf("<iframe"), youtube.indexOf("/>", youtube.indexOf("<iframe")));
  assert.match(iframe, /<iframe/);
  assert.doesNotMatch(iframe, /tabIndex/);
});

t("artikel: focus op h1 (tabindex -1), Escape = terug, focus terug op de kaart", () => {
  assert.match(detail, /<h1 className="d-title" ref=\{kopRef\} tabIndex=\{-1\}>/);
  assert.match(detail, /useKopFocus\(kopRef, /);
  assert.match(kopfocus, /kopRef\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(kopfocus, /escapeSluit\(e\) && terug\.current\(\)/);
  assert.match(app, /scrollIntoView\(\{ block: "center" \}\);[\s\S]{0,300}f\.focus\(\{ preventScroll: true \}\)/);
});
