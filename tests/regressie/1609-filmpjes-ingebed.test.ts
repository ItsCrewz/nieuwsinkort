import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { zetNepDom, Knoop } from "../hulp/nepdom";
import { videoSlug } from "../../src/slug";
import type { Video } from "../../src/types";

const film: Video = JSON.parse(readFileSync("tests/regressie/fixtures/video-miniatuur-790.json", "utf8"));
const { container, doc } = zetNepDom({});
const maak = doc.createElement;
const venster = { postMessage() {} };
doc.createElement = (tag: string) => {
  const node: Knoop = maak(tag);
  node.focus = () => { doc.activeElement = node; };
  Object.defineProperty(node, "isConnected", { get: () => doc.contains(node) || doc.body.contains(node) });
  if (tag === "iframe") node.contentWindow = venster;
  if (tag === "dialog") {
    node.showModal = () => node.setAttribute("open", "");
    node.close = () => node.removeAttribute("open");
    node.querySelector = () => node.vind((n) => n.nodeName === "iframe" || n.getAttribute("class") === "btn filmpje-start")[0] ?? null;
  }
  return node;
};
Object.assign(window, { open: () => assert.fail("De speelknop mag geen ander tabblad openen") });

const { createRoot } = await import("react-dom/client");
const { VideoGrid } = await import("../../src/video");
const root = createRoot(container as unknown as Element);
const vind = (f: (n: Knoop) => boolean) => container.vind(f)[0];
const iframe = () => vind((n) => n.nodeName === "iframe");
const dialoog = () => vind((n) => n.nodeName === "dialog");
const eigenschap = (node: Knoop) => node[Object.keys(node).find((k) => k.startsWith("__reactProps$"))!];
const slug = videoSlug(film);
let gekozen: string | null = null;
const teken = (video: string | null, naKlik = false) => root.render(createElement(VideoGrid, {
  list: [film], cat: "filmpjes", bionic: false, bronFilter: false, enter: false, video, naKlik,
  onOpen: (s) => { gekozen = s; teken(s, true); },
  onCloseFeed: () => teken(null),
}));
await act(async () => teken(null));
assert.equal(iframe(), undefined);
const knop = vind((n) => n.getAttribute("class") === "vcard-open");
assert.equal(knop.getAttribute("aria-label"), `Speel af: ${film.titel}`);
await act(async () => eigenschap(knop).onClick({ currentTarget: knop }));
assert.equal(gekozen, slug);
assert.ok(dialoog().hasAttribute("open"));
const bron = new URL(iframe().getAttribute("src")!);
assert.equal(bron.origin, "https://www.youtube-nocookie.com");
assert.equal(bron.pathname, "/embed/Q43HA26tzlY");
assert.equal(bron.searchParams.get("autoplay"), "1");
assert.equal(doc.activeElement, iframe());

const bericht = (code: number, source: object = venster, origin = bron.origin) => act(async () => {
  window.dispatchEvent(Object.assign(new Event("message"), {
    source, origin, data: JSON.stringify({ event: "onError", info: code }),
  }));
});
await bericht(101, {});
await bericht(150, venster, "https://example.com");
assert.ok(iframe(), "berichten van een andere bron of origin worden genegeerd");
await bericht(153);
assert.equal(iframe(), undefined);
const link = vind((n) => n.textContent === "Bekijk op YouTube" && n.nodeName === "a");
assert.equal(link.getAttribute("href"), film.href);
assert.match(dialoog().textContent, /leeftijdsgrens/);
assert.equal(doc.activeElement, link);

let afgevangen = false;
await act(async () => eigenschap(dialoog()).onCancel({ preventDefault: () => { afgevangen = true; } }));
assert.equal(afgevangen, true);
assert.equal(dialoog(), undefined);
assert.equal(doc.activeElement, knop);

await act(async () => teken(slug));
assert.equal(iframe(), undefined, "een directe link wacht op een klik");
const start = vind((n) => n.getAttribute("class") === "btn filmpje-start");
assert.equal(doc.activeElement, start);
assert.match(dialoog().textContent, /Na je klik maakt de YouTube-speler verbinding/);
await act(async () => eigenschap(start).onClick());
assert.equal(doc.activeElement, iframe());
const sluit = vind((n) => n.nodeName === "button" && n.textContent === "Sluiten");
await act(async () => eigenschap(sluit).onClick());
assert.equal(dialoog(), undefined);
await act(async () => root.unmount());
console.log("✓ Filmpjes laadt na een klik, valideert YouTube-fouten en herstelt de focus (#1609)");
