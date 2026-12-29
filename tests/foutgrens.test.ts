import assert from "node:assert/strict";
import { Suspense, act, createElement } from "react";
import { Foutgrens, lazyHerstel, registreerClientfouten } from "../src/foutgrens";
import { NodeMock, doc } from "./dom-mock";

const g = globalThis as any;

const { createRoot } = await import("react-dom/client");
const container = new NodeMock("div", doc);
const root = createRoot(container as unknown as Element);
let gooi = true;
function Kapot() { if (gooi) throw new Error("test"); return createElement("span", null, "hersteld"); }
const oud = console.error;
const logs: unknown[][] = [];
console.error = (...args: unknown[]) => { logs.push(args); };
try {
  await act(async () => root.render(createElement("div", null,
    createElement("span", null, "overige inhoud"),
    createElement(Foutgrens, { code: "CLIENT_TEST", children: createElement(Kapot) })
  )));
  const inhoud = container.children[0];
  assert.equal(inhoud.children[0].textContent, "overige inhoud");
  const fallback = inhoud.children[1];
  assert.equal(fallback.children[0].textContent, "Dit onderdeel kon niet worden weergegeven.");
  assert.equal(fallback.children[1].textContent, "Opnieuw proberen");
  assert.ok(logs.some((args) => args[0] === "CLIENT_TEST"));
  gooi = false;
  // De knop roept de herstelactie van de grens aan.
  const knop = fallback.children[1] as any;
  const propsKey = Object.keys(knop).find((k) => k.startsWith("__reactProps$"))!;
  await act(async () => knop[propsKey].onClick());
  assert.equal(inhoud.children[1].textContent, "hersteld");
  const win = new EventTarget();
  registreerClientfouten(win as Window);
  win.dispatchEvent(new Event("error"));
  win.dispatchEvent(new Event("unhandledrejection"));
  assert.ok(logs.some((args) => args[0] === "CLIENT_ONERROR"));
  assert.ok(logs.some((args) => args[0] === "CLIENT_UNHANDLED_REJECTION"));

  // Eenmalig mislukte chunkimport: de herstelactie laadt het onderdeel alsnog.
  let netwerk = false;
  const Lui = lazyHerstel(() => netwerk ? Promise.resolve({ default: () => createElement("b", null, "geladen") }) : Promise.reject(new Error("chunk")));
  const c2 = new NodeMock("div", doc);
  const root3 = createRoot(c2 as unknown as Element);
  const klik = (n: any) => n[Object.keys(n).find((k) => k.startsWith("__reactProps$"))!].onClick();
  const toon = () => createElement(Foutgrens, { code: "CLIENT_LUI", herstel: Lui.herstel, children: createElement(Lui, {}) });
  await act(async () => root3.render(toon()));
  assert.equal(c2.children[0].children.length, 2, "alleen Opnieuw proberen na eerste fout");
  // Aanhoudende fout: Pagina herladen verschijnt, geen automatische reload.
  let herladen = 0;
  g.window.location = { reload: () => { herladen++; } };
  await act(async () => klik(c2.children[0].children[1]));
  assert.equal(c2.children[0].children[2].textContent, "Pagina herladen");
  assert.equal(herladen, 0);
  await act(async () => klik(c2.children[0].children[2]));
  assert.equal(herladen, 1);
  netwerk = true;
  await act(async () => klik(c2.children[0].children[1]));
  assert.equal(c2.children[0].textContent, "geladen");
  await act(async () => root3.unmount());

  // Detailpad (#1326): loader onthoudt zijn belofte en reset die bij een fout, zoals laadDetail.
  let net = false;
  let belofte: Promise<{ default: () => any }> | undefined;
  const laadD = () => belofte ??= (net ? Promise.resolve({ default: () => createElement("i", null, "artikel") }) : Promise.reject(new Error("chunk"))).catch((e) => { belofte = undefined; throw e; });
  const Det = lazyHerstel(laadD);
  const c3 = new NodeMock("div", doc);
  const root4 = createRoot(c3 as unknown as Element);
  const toonD = () => createElement(Foutgrens, { code: "CLIENT_DETAIL", herstel: Det.herstel, children: createElement(Suspense, { fallback: null }, createElement(Det, {})) });
  await act(async () => root4.render(toonD()));
  assert.equal(c3.children[0].children.length, 2, "Opnieuw proberen na mislukte detailchunk");
  net = true;
  await act(async () => klik(c3.children[0].children[1]));
  assert.equal(c3.children[0].textContent, "artikel");
  await act(async () => root4.unmount());

  // Automatisch herladen na een mislukte chunk (#1613).
  const opslag = new Map<string, string>();
  const sessie = { getItem: (k: string) => opslag.get(k) ?? null, setItem: (k: string, v: string) => { opslag.set(k, v); } };
  const locatie = { href: "https://voorbeeld.test/?q=wolf#/rubrieken", reload: () => { herladen++; } };
  g.window.location = locatie;
  const stuk = async (...fouten: Error[]) => {
    const c = new NodeMock("div", doc);
    const r = createRoot(c as unknown as Element);
    await act(async () => r.render(createElement("div", null, ...fouten.map((fout, i) =>
      createElement(Foutgrens, { key: i, code: "CLIENT_CHUNK", children: createElement(() => { throw fout; }) })))));
    for (const grens of c.children[0].children) assert.equal(grens.children[1].textContent, "Opnieuw proberen");
    await act(async () => r.unmount());
  };
  const chrome = new TypeError("Failed to fetch dynamically imported module: https://voorbeeld.test/assets/detail-x.js");
  const chunkFouten = [
    chrome,
    new TypeError("error loading dynamically imported module: https://voorbeeld.test/assets/detail-x.js"),
    new TypeError("Importing a module script failed."),
    new Error("Unable to preload CSS for /assets/index-x.css"),
    Object.assign(new Error("Loading chunk 1 failed."), { name: "ChunkLoadError" }),
  ];
  for (const fout of chunkFouten) {
    opslag.clear(); herladen = 0; g.window.sessionStorage = sessie;
    await stuk(fout);
    assert.equal(herladen, 1, fout.message);
    await stuk(fout);
    assert.equal(herladen, 1, "tweede poging herlaadt niet");
  }
  assert.equal(locatie.href, "https://voorbeeld.test/?q=wolf#/rubrieken");

  opslag.clear(); herladen = 0;
  await stuk(chrome, chrome, chrome);
  assert.equal(herladen, 1, "meerdere gelijktijdige fouten");

  opslag.clear(); herladen = 0;
  await stuk(new Error("test"), new TypeError("Failed to fetch"));
  assert.equal(herladen, 0, "andere fouten");
  assert.equal(opslag.size, 0);

  const geblokkeerd = () => { throw new Error("SecurityError"); };
  for (const kapot of [undefined, { getItem: geblokkeerd, setItem: geblokkeerd }, { getItem: () => null, setItem: geblokkeerd }, { getItem: () => null, setItem: () => {} }]) {
    g.window.sessionStorage = kapot;
    await stuk(chrome);
    assert.equal(herladen, 0, "zonder werkende sessionStorage");
  }
  Object.defineProperty(g.window, "sessionStorage", { configurable: true, get: geblokkeerd });
  await stuk(chrome);
  assert.equal(herladen, 0, "sessionStorage-getter gooit");
  Object.defineProperty(g.window, "sessionStorage", { configurable: true, writable: true, value: sessie });

  Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: false });
  await stuk(chrome);
  assert.equal(herladen, 0, "offline");
  assert.equal(opslag.size, 0);
  delete (globalThis.navigator as any).onLine;
  await act(async () => root.unmount());
} finally { console.error = oud; }
