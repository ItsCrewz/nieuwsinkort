import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { ArtikelVideo } from "../src/artikelvideo-ui";
import { DetailView } from "../src/detail";
import { maakBewaard } from "../src/bewaard";
import { bewaarOffline } from "../src/offline-data";
import type { ArtikelYoutube } from "../src/youtube-api";
import type { Item } from "../src/types";

const f = JSON.parse(readFileSync("tests/fixtures/artikelvideo-wk-darts.json", "utf8"));
const video: ArtikelYoutube = { api: "youtube-v3", titel: f.video.titel, t: f.video.t, href: "https://www.youtube.com/watch?v=IWIHfyXCL7o", kanaal: "NOS Sport", opgehaald: Date.now() };
const item: Item = { ...f.items[0], kop: f.video.titel, cat: "sport", samenvatting: "", punten: [], tijd: "12:00", bronnen: [] };
const toon = (vs: any[]) => renderToStaticMarkup(createElement(ArtikelVideo, { item, filmpjes: vs }));
const html = toon([video]);
assert.match(html, /YouTube-video laden/);
assert.match(html, /NOS Sport/);
assert.match(html, /https:\/\/www.youtube.com\/watch\?v=IWIHfyXCL7o/);
assert.match(html, /YouTube-voorwaarden/);
assert.doesNotMatch(html, /<iframe|<img|ytimg|modestbranding|autoplay/, "geen contact met YouTube vóór toestemming of losse thumbnail");
assert.equal(toon([{ ...video, api: undefined }]), "", "RSS-video wordt geen artikelspeler");
assert.equal(toon([{ ...video, opgehaald: Date.now() - 30 * 86400e3 }]), "");
assert.equal(renderToStaticMarkup(createElement(ArtikelVideo, { item: { ...item, ...f.items[1] }, filmpjes: [video] })), "", "andere dartsdeelnemer geweigerd");
const detail = renderToStaticMarkup(createElement(DetailView, { item, filmpjes: [video], dag: "2026-12-29", onBack: () => {}, bionic: false }));
assert.match(detail, /YouTube-video laden/, "regulier artikelpad rendert de API-video");
const bewaard = maakBewaard({ ...item, geverifieerd: true }, "2026-12-29");
const bewaardHtml = renderToStaticMarkup(createElement(DetailView, { item: bewaard.item, bewaard, filmpjes: [video], dag: bewaard.dag, onBack: () => {}, bionic: false, zonderNavigatie: true }));
assert.match(bewaardHtml, /YouTube-video laden/, "Bewaard gebruikt actuele API-data naast de lokale artikelkopie");
assert.doesNotMatch(JSON.stringify(bewaard), /youtube-v3|opgehaald/, "API-record niet in de bewaarde artikelkopie");
let opgeslagen = "";
const oud = globalThis.localStorage;
try {
  globalThis.localStorage = { setItem: (_k: string, v: string) => { opgeslagen = v; }, removeItem: () => {} } as any;
  bewaarOffline({ items: [item], artikelVideos: [video] });
  assert.equal("artikelVideos" in JSON.parse(opgeslagen).data, false, "geen API-metadata in offline-opslag");
} finally { globalThis.localStorage = oud; }
console.log("YouTube artikel-UI: API-herkomst, toestemming, verval en offline-opslag geslaagd");
