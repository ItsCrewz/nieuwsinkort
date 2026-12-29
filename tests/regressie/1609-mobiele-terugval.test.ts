import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { zetNepDom, type Knoop } from "../hulp/nepdom";
import { videoSlug } from "../../src/slug";
import type { Video } from "../../src/types";

const film: Video = JSON.parse(readFileSync("tests/regressie/fixtures/video-miniatuur-790.json", "utf8"));
const ander: Video = { ...film, titel: "Ander filmpje", href: "https://www.youtube.com/watch?v=abcdefghijk", embed: "https://www.youtube-nocookie.com/embed/abcdefghijk", soort: "short" };
const eerste: Video = { ...film, soort: "short" };
const dom = zetNepDom({});
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
Object.assign(globalThis, { location: window.location, history: window.history });
const maak = dom.doc.createElement.bind(dom.doc);
dom.doc.createElement = (tag: string) => {
  const node: Knoop = maak(tag);
  if (tag === "iframe") node.contentWindow = { postMessage() {} };
  if (tag === "dialog") {
    node.showModal = () => node.setAttribute("open", "");
    node.close = () => node.removeAttribute("open");
    node.querySelector = () => null;
  }
  if (tag === "dialog" || tag === "iframe") node.focus = () => { dom.doc.activeElement = node; };
  return node;
};
const { createRoot } = await import("react-dom/client");
const { VideoGrid } = await import("../../src/video");
const wacht = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });

// Een gedeelde video die het filter verbergt, opent ook op mobiel het gevraagde filmpje.
{
  const root = createRoot(dom.container as unknown as Element);
  const props = { list: [ander], cat: "filmpjes" as const, bionic: false, bronFilter: false, enter: false,
    video: videoSlug(eerste), gedeeldeFilm: eerste, onOpen: () => {}, onCloseFeed: () => assert.fail("de gedeelde video bestaat nog") };
  await act(async () => root.render(createElement(VideoGrid, props)));
  await wacht();
  const dialoog = dom.doc.body.vind((n: Knoop) => n.nodeName === "dialog")[0];
  assert.ok(dialoog, "de gedeelde video wordt getoond");
  assert.ok(dialoog.textContent.includes(eerste.titel));
  assert.equal(dom.doc.body.vind((n: Knoop) => n.nodeName === "iframe").length, 0);
  await act(async () => root.render(createElement(VideoGrid, { ...props, video: null })));
  await act(async () => root.render(createElement(VideoGrid, { ...props, naKlik: true })));
  await wacht();
  const frames = dom.doc.body.vind((n: Knoop) => n.nodeName === "iframe");
  assert.equal(frames.length, 1);
  assert.match(frames[0].getAttribute("src") ?? "", /Q43HA26tzlY/);
  await act(async () => root.unmount());
}

// Ook een vooraf geladen volgende slide toont de terugval en blijft staan.
{
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => root.render(createElement(VideoGrid, {
    list: [eerste, ander], cat: "filmpjes", bionic: false, bronFilter: false, enter: false,
    video: videoSlug(eerste), naKlik: true, onOpen: () => {}, onCloseFeed: () => {},
  })));
  await wacht();
  const slides = () => dom.doc.body.vind((n: Knoop) => (n.attrs.get("class") ?? "").split(" ").includes("fslide"));
  assert.equal(slides().length, 2);
  const frames = dom.doc.body.vind((n: Knoop) => n.nodeName === "iframe");
  const volgende = frames.find((f: Knoop) => (f.getAttribute("src") ?? "").includes("abcdefghijk"));
  assert.ok(volgende, "volgende slide is vooraf geladen");
  await act(async () => {
    window.dispatchEvent(Object.assign(new Event("message"), {
      origin: "https://www.youtube-nocookie.com", source: volgende.contentWindow,
      data: JSON.stringify({ event: "onError", info: 150 }),
    }));
  });
  assert.equal(slides().length, 2, "de slide blijft bestaan");
  assert.match(slides()[1].textContent, /leeftijdsgrens/);
  const link = slides()[1].vind((n: Knoop) => n.nodeName === "a" && n.textContent === "Bekijk op YouTube")[0];
  assert.ok(link);
  assert.equal(link.getAttribute("href"), ander.href);
  assert.equal(link.getAttribute("class"), "f-btn");
  await act(async () => root.unmount());
}
console.log("✓ mobiele gedeelde video en terugval van vooraf geladen slides (#1609)");
