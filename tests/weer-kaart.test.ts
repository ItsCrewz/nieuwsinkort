import assert from "node:assert/strict";
import { act, createElement, type ComponentType } from "react";
import { WeatherBox } from "../src/app-weer";
import type { Weer } from "../src/types";
import { maakWeerKaart } from "../src/weer-kaart";
import { NodeMock, doc, tekstVan } from "./dom-mock";

// Lazy weerkaart (#302): fallback houdt ruimte vrij, de kaart verschijnt, een mislukte import gaat naar de foutgrens met herstel.
// Deterministisch: handmatig opgeloste beloftes, geen timers, geen netwerk.
const { createRoot } = await import("react-dom/client");
type Laad = { default: ComponentType<{ W?: Weer; bionic: boolean }> };
const weer: Weer = { plaats: "Haarlem", bijgewerkt: "12:00", verwachting: "Droog", waarschuwing: "", nu: { temp: 15, omschrijving: "Bewolkt" }, vandaag: {}, dagen: [], bronnen: [] };
const uitgesteld = () => {
  let ok!: (m: Laad) => void;
  let fout!: (e: Error) => void;
  const belofte = new Promise<Laad>((res, rej) => { ok = res; fout = rej; });
  return { belofte, ok, fout };
};
const klik = (n: any) => n[Object.keys(n).find((k) => k.startsWith("__reactProps$"))!].onClick();
const oud = console.error;
const logs: unknown[][] = [];
console.error = (...args: unknown[]) => { logs.push(args); };
try {
  // 1. Pending: placeholder met vaste-hoogteklasse; daarna de echte kaart op dezelfde plek.
  const d1 = uitgesteld();
  let aanvragen = 0;
  const Kaart = maakWeerKaart(() => { aanvragen++; return d1.belofte; });
  const c1 = new NodeMock("div", doc);
  const r1 = createRoot(c1 as unknown as Element);
  await act(async () => r1.render(createElement(Kaart, { W: weer, bionic: false })));
  const ruimte = c1.children[0];
  assert.equal(c1.children.length, 1);
  assert.equal(ruimte.attrs.class, "wx wx-ph", "fallback houdt een minimumhoogte");
  assert.equal(ruimte.attrs["aria-busy"], "true");
  assert.equal(ruimte.children.length, 0, "geen inhoud tijdens het laden");
  assert.equal(aanvragen, 1);
  await act(async () => { d1.ok({ default: WeatherBox }); await d1.belofte; });
  assert.equal(c1.children.length, 1);
  assert.equal(c1.children[0].attrs.class, "wx", "echte kaart vervangt de placeholder");
  assert.match(tekstVan(c1.children[0]), /Weer · Haarlem/);
  assert.equal(c1.children[0].attrs["aria-busy"], undefined);
  assert.equal(logs.length, 0);
  await act(async () => r1.unmount());

  // 2. Mislukte import: foutgrens behoudt dezelfde ruimte en CLIENT_WEER; herstel laadt de kaart opnieuw.
  const pogingen = [uitgesteld(), uitgesteld()];
  let n = 0;
  const Kaart2 = maakWeerKaart(() => pogingen[n++].belofte);
  const c2 = new NodeMock("div", doc);
  const r2 = createRoot(c2 as unknown as Element);
  await act(async () => r2.render(createElement(Kaart2, { W: weer, bionic: false })));
  assert.equal(c2.children[0].attrs.class, "wx wx-ph");
  await act(async () => { pogingen[0].fout(new Error("chunk")); await pogingen[0].belofte.catch(() => {}); });
  const foutvak = c2.children[0];
  assert.equal(foutvak.attrs.role, "alert");
  assert.equal(foutvak.attrs.class, "wx wx-ph", "foutuitkomst houdt dezelfde minimumhoogte");
  assert.match(tekstVan(foutvak), /Dit onderdeel kon niet worden weergegeven/);
  assert.ok(logs.some((a) => a[0] === "CLIENT_WEER"));
  assert.equal(n, 1);
  await act(async () => klik(foutvak.children[1]));
  assert.equal(n, 2, "herstel start een verse import");
  assert.equal(c2.children[0].attrs.class, "wx wx-ph", "tijdens herstel weer de placeholder");
  assert.equal(c2.children[0].attrs["aria-busy"], "true");
  await act(async () => { pogingen[1].ok({ default: WeatherBox }); await pogingen[1].belofte; });
  assert.equal(c2.children[0].attrs.class, "wx");
  assert.match(tekstVan(c2.children[0]), /Weer · Haarlem/);
  await act(async () => r2.unmount());
} finally { console.error = oud; }
