import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { VideoGrid } from "../src/video";
import type { Video } from "../src/types";
import { readFileSync } from "node:fs";
import { act } from "react";
import { zetNepDom } from "./hulp/nepdom";
import { viaProxy } from "../src/videosoort";

const filmpje = (extra: Partial<Video> = {}): Video => ({
  titel: "Een filmpje", ai: "Een korte uitleg", bron: "Bron A", href: "https://example.com/video",
  embed: "https://example.com/video.mp4", thumb: "https://example.com/plaatje.jpg",
  populariteit: "123 views", tijd: "12:00", soort: "short", ...extra,
});
const render = (list: Video[], extra: Partial<Parameters<typeof VideoGrid>[0]> = {}) => renderToStaticMarkup(createElement(VideoGrid, {
  list, cat: "filmpjes", bionic: false, bronFilter: true, enter: true, video: null,
  onOpen: () => {}, onCloseFeed: () => {}, ...extra,
}));

const leeg = render([]);
assert.match(leeg, /Nog geen filmpjes vandaag/);
assert.match(render([], { cat: "dumpert" }), /Nog geen Dumpert-filmpjes vandaag/);

const kaarten = render([
  filmpje(),
  filmpje({ titel: "Ander filmpje", bron: "Bron B", href: "https://example.com/twee", thumb: "", populariteit: "42 likes", ai: "", tijd: "" }),
  filmpje({ titel: "Het journaal", soort: "journaal" }),
]);
assert.match(kaarten, /Soort filmpjes/);
assert.match(kaarten, /Filter op bron/);
assert.match(kaarten, /Bron A/);
assert.match(kaarten, /Bron B/);
assert.match(kaarten, /Een korte uitleg/);
assert.match(kaarten, /123 views/);
assert.match(kaarten, /42 likes/);
assert.match(kaarten, /vthumb-name/);
assert.doesNotMatch(kaarten, /Het journaal/);
assert.match(kaarten, /loading="eager"/);

const groepen = render([filmpje({ groep: "Sport" }), filmpje({ titel: "Nieuwsbericht", groep: "Nieuws" })]);
assert.ok(groepen.indexOf('id="vgroep-Nieuws"') < groepen.indexOf('id="vgroep-Sport"'));
assert.match(groepen, /Nieuwsbericht/);
const dumpert = render([filmpje({ titel: "Dumpertclip", embed: undefined })], { cat: "dumpert" });
assert.match(dumpert, /Dumpertclip/);
assert.doesNotMatch(dumpert, /Soort filmpjes/);
assert.match(dumpert, /speelt alleen bij Bron A/);
assert.match(dumpert, /Bekijk op Dumpert/);

const journaal = render([filmpje({ titel: "Uitzending", soort: "journaal" })]);
assert.match(journaal, /Uitzending/);
assert.match(render([filmpje({ soort: "journaal" })], { video: "onbekend" }), /Soort filmpjes/);

// Roving tabindex (#791): precies één tab met tabstop, en dat is de geselecteerde.
const tabstops = (html: string) => [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
for (const html of [kaarten, render([filmpje({ titel: "Uitzending", soort: "journaal" })])]) {
  const tabs = tabstops(html);
  const stops = tabs.filter((t) => t.includes('tabindex="0"'));
  assert.equal(stops.length, 1, "één tabstop");
  assert.match(stops[0], /aria-selected="true"/, "de tabstop is de geselecteerde tab");
  assert.equal(tabs.filter((t) => t.includes('aria-selected="true"')).length, 1);
}

// Paneel ↔ tab (#940): tabpanel alleen met tablijst, verwijst naar de actieve tab.
{
  const actief = kaarten.match(/<button[^>]*id="(video-tab-[^"]+)"[^>]*aria-selected="true"/)?.[1];
  assert.ok(actief, "actieve tab heeft id");
  assert.match(kaarten, new RegExp(`id="video-paneel"[^>]*aria-labelledby="${actief}"|aria-labelledby="${actief}"[^>]*id="video-paneel"`));
  assert.match(kaarten, /role="tabpanel"/);
  assert.doesNotMatch(dumpert, /role="tabpanel"/);
  assert.match(dumpert, /id="video-paneel"/);
}

// ---- samengevoegd uit tests/regressie/1341-videobron-nieuw-tabblad.test.ts (eigen scope) ----
{
for (const embed of ["https://example.com/film.mp4", undefined]) {
  const video: Video = { titel: "Een filmpje", bron: "Bron A", href: "https://example.com/film", embed, ai: "", thumb: "", populariteit: "", tijd: "", soort: "short" };
  const html = renderToStaticMarkup(createElement(VideoGrid, {
    list: [video], cat: "filmpjes", bionic: false, bronFilter: true, enter: false, video: null,
    onOpen: () => {}, onCloseFeed: () => {},
  }));
  assert.match(html, /<a href="https:\/\/example\.com\/film" target="_blank" rel="noreferrer" class="v-ext">Open bij bron \(nieuw tabblad\)/);
  assert.match(html, embed ? /Speel af: Een filmpje/ : /Een filmpje \(speelt alleen bij Bron A\)/);
}
}

// ---- samengevoegd uit tests/regressie/1422-video-thumbnail.test.ts (eigen scope) ----
{
const fixture = JSON.parse(readFileSync("tests/fixtures/filmpjes-live-31-10.json", "utf8")) as { filmpjes: Video[] };
const video = fixture.filmpjes[0];
const dom = zetNepDom({});
const { createRoot } = await import("react-dom/client");
const { VideoGrid } = await import("../src/video");
const root = createRoot(dom.container as unknown as Element);
const toon = (v: Video) => act(async () => root.render(createElement(VideoGrid, {
  list: [v], cat: "filmpjes", bionic: false, bronFilter: false, enter: false,
  video: null, onOpen: () => {}, onCloseFeed: () => {},
})));
const img = () => dom.container.vind((n) => n.nodeName === "img")[0];
const terugval = () => dom.container.vind((n) => n.getAttribute("class") === "vthumb-name")[0];

await toon(video);
assert.equal(img().getAttribute("src"), viaProxy(video.thumb!));
const sleutel = Object.keys(img()).find((k) => k.startsWith("__reactProps$"));
assert.ok(sleutel);
await act(async () => img()[sleutel].onError());
assert.equal(img(), undefined);
assert.equal(terugval().textContent, video.bron);
for (let i = 0; i < 5; i++) {
  await toon({ ...video });
  assert.equal(img(), undefined, "een ongewijzigde kapotte URL wordt niet opnieuw geladen");
  assert.ok(terugval());
}
const nieuweUrl = `${video.thumb}?vernieuwd=1`;
await toon({ ...video, thumb: nieuweUrl });
assert.equal(img().getAttribute("src"), viaProxy(nieuweUrl));
assert.equal(terugval(), undefined);
await act(async () => root.unmount());
console.log("✓ videothumbnail krijgt een nieuwe poging bij een gewijzigde URL (#1422)");
}
