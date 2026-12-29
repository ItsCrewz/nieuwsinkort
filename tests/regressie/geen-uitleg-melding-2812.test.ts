// DO-39 (28-12): de melding "Een uitgebreide uitleg is hier nog niet beschikbaar. Lees het hele artikel bij de uitgever."
// verschijnt niet meer op de artikelpagina als /meer geen uitgebreide uitleg teruggeeft; samenvatting en bronlink in Bronnen blijven.
import assert from "node:assert/strict";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import type { Item } from "../../src/types";

const MELDING = /uitgebreide uitleg is hier nog niet beschikbaar|d-meer-melding/;

const basis: Item = {
  cat: "nl",
  kop: "Gemeente opent nieuwe brug",
  ai: "De gemeente heeft vandaag een nieuwe brug geopend.",
  samenvatting: "De brug verbindt twee wijken en is na twee jaar bouwen klaar.",
  punten: [],
  tijd: "12:30",
  bronnen: [{ site: "NOS", href: "https://www.nos.nl/artikel/1" }],
};

// 1. Server-render zonder verdieping: geen melding, wel samenvatting en één bronlink onder Bronnen.
{
  const { DetailView } = await import("../../src/detail");
  const html = renderToStaticMarkup(createElement(DetailView, { item: basis, onBack: () => {}, bionic: false, dag: "2026-12-28" }));
  assert.doesNotMatch(html, MELDING);
  assert.match(html, /<p class="d-lead bn">De gemeente heeft vandaag een nieuwe brug geopend\.<\/p>/);
  assert.match(html, /<p>De brug verbindt twee wijken en is na twee jaar bouwen klaar\.<\/p>/);
  assert.doesNotMatch(html, /Lees het hele artikel bij|class="btn ghost d-more"/);
  const bronnen = html.split('id="artikel-bronnen"')[1] ?? "";
  assert.match(bronnen, /<a class="srcrow" href="https:\/\/www\.nos\.nl\/artikel\/1"[^>]*>/);
  console.log("✓ server-render zonder verdieping: geen melding, samenvatting en één bronlink onder Bronnen blijven");
}

// 2. Client-render: /meer geeft geen uitgebreide uitleg (404, of een antwoord zonder uitleg).
const g = globalThis as any;
g.MessageChannel = class {
  port1: { onmessage: ((e: { data: unknown }) => void) | null } = { onmessage: null };
  port2 = { postMessage: (data: unknown) => setImmediate(() => this.port1.onmessage?.({ data })) };
};
g.IS_REACT_ACT_ENVIRONMENT = true;

class Knoop {
  nodeType = 1; kinderen: Knoop[] = []; ouder: Knoop | null = null; attrs: Record<string, string> = {}; style: Record<string, string> = {};
  tekst = ""; ownerDocument: any = doc;
  constructor(public nodeName: string, nodeType = 1) { this.nodeType = nodeType; }
  get tagName() { return this.nodeName; }
  get namespaceURI() { return "http://www.w3.org/1999/xhtml"; }
  get firstChild() { return this.kinderen[0] ?? null; }
  get lastChild() { return this.kinderen[this.kinderen.length - 1] ?? null; }
  get nextSibling(): Knoop | null { return this.ouder?.kinderen[this.ouder.kinderen.indexOf(this) + 1] ?? null; }
  set textContent(w: string) { this.kinderen = []; if (w) this.appendChild(new Knoop("#text", 3)).tekst = w; }
  get nodeValue() { return this.tekst; } set nodeValue(w: string) { this.tekst = w; }
  get data() { return this.tekst; } set data(w: string) { this.tekst = w; }
  appendChild(k: Knoop) { return this.insertBefore(k, null); }
  insertBefore(k: Knoop, voor: Knoop | null) {
    k.ouder?.removeChild(k);
    const i = voor ? this.kinderen.indexOf(voor) : this.kinderen.length;
    this.kinderen.splice(i < 0 ? this.kinderen.length : i, 0, k); k.ouder = this; return k;
  }
  removeChild(k: Knoop) { const i = this.kinderen.indexOf(k); if (i >= 0) this.kinderen.splice(i, 1); k.ouder = null; return k; }
  setAttribute(n: string, w: string) { this.attrs[n] = String(w); }
  setAttributeNS(_ns: string | null, n: string, w: string) { this.attrs[n] = String(w); }
  removeAttribute(n: string) { delete this.attrs[n]; }
  addEventListener() {} removeEventListener() {}
  remove() { this.ouder?.removeChild(this); }
  focus() {}
  classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  inhoud(): string { return this.nodeType === 3 ? this.tekst : this.kinderen.map((k) => k.inhoud()).join(""); }
  alle(): Knoop[] { return [this, ...this.kinderen.flatMap((k) => k.alle())]; }
}
const doc: any = {
  createElement: (n: string) => new Knoop(n.toUpperCase()), createElementNS: (_ns: string, n: string) => new Knoop(n.toUpperCase()), createTextNode: (t: string) => { const k = new Knoop("#text", 3); k.tekst = t; return k; },
  querySelector: () => null, addEventListener() {}, removeEventListener() {}, body: null,
};
doc.body = new Knoop("BODY");
g.document = doc;
g.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, document: doc, history: { state: null, replaceState() {}, pushState() {} }, scrollTo() {} });
doc.defaultView = g.window;
doc.activeElement = null;
doc.documentElement = doc.body;

const { DetailView } = await import("../../src/detail");
const { createRoot } = await import("react-dom/client");

const gevallen: [string, () => Promise<any>][] = [
  ["/meer geeft 404 (geen verdieping)", async () => ({ ok: false, status: 404, json: async () => ({}) })],
  ["/meer geeft een antwoord zonder uitleg", async () => ({ ok: true, status: 200, json: async () => ({ uitleg: [], perBron: [] }) })],
];
let nr = 0;
for (const [naam, antwoord] of gevallen) {
  const aanvragen: string[] = [];
  g.fetch = async (u: string) => { aanvragen.push(String(u)); return antwoord(); };
  const wortel = new Knoop("DIV");
  const root = createRoot(wortel as unknown as Element);
  const item = { ...basis, id: `geen-uitleg-${nr}`, meer: `geen-uitleg-sleutel-${nr++}` } as Item;
  await act(async () => root.render(createElement(DetailView, { item, onBack: () => {}, bionic: false, dag: "2026-12-28" })));
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setImmediate(r)); });
  const tekst = wortel.inhoud();
  const knopen = wortel.alle();
  assert.ok(aanvragen.some((u) => u.includes("/meer?k=")), `${naam}: /meer is opgevraagd`);
  assert.ok(!knopen.some((k) => k.attrs["aria-label"] === "Meer tekst laden"), `${naam}: laden is klaar`);
  assert.doesNotMatch(tekst, MELDING, `${naam}: melding weg`);
  assert.ok(!knopen.some((k) => (k.attrs.class ?? "").split(" ").includes("d-meer-melding")), `${naam}: geen meldingselement`);
  assert.match(tekst, /De gemeente heeft vandaag een nieuwe brug geopend\./, `${naam}: samenvatting blijft`);
  const knoppen = knopen.filter((k) => k.nodeName === "A" && k.attrs.href === "https://www.nos.nl/artikel/1");
  assert.equal(knoppen.length, 1, `${naam}: één bronlink onder Bronnen blijft`);
  const knop = knoppen[0];
  assert.equal(knop!.attrs.class, "srcrow");
  assert.match(knop!.inhoud(), /NOS/);
  assert.doesNotMatch(tekst, /Lees het hele artikel bij/);
  await act(async () => root.unmount());
  console.log(`✓ client-render, ${naam}: geen melding, samenvatting en één bronlink onder Bronnen blijven`);
}
