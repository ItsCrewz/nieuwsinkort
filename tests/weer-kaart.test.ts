import assert from "node:assert/strict";
import { act, createElement, type ComponentType } from "react";
import { WeerStrook } from "../src/app-weer";
import type { Weer } from "../src/types";
import { maakWeerKaart } from "../src/weer-kaart";
import { ams } from "../src/tijd";
import { NodeMock, doc, tekstVan } from "./dom-mock";

// Lazy weer in de header: tijdens laden en bij een laadfout geen zichtbare lege plek.
(window as any).setTimeout = setTimeout;
(window as any).clearTimeout = clearTimeout;
const { createRoot } = await import("react-dom/client");
type Props = { W?: Weer; gegenereerd?: string };
type Laad = { default: ComponentType<Props> };
const nu = Date.now();
const gegenereerd = new Date(nu).toISOString();
const weer: Weer = { plaats: "Nederland", bijgewerkt: ams(nu).hhmm, verwachting: "Droog", waarschuwing: "", nu: { temp: 15, omschrijving: "Bewolkt" }, vandaag: {}, dagen: [], bronnen: [] };
const uitgesteld = () => {
  let ok!: (m: Laad) => void;
  let fout!: (e: Error) => void;
  const belofte = new Promise<Laad>((res, rej) => { ok = res; fout = rej; });
  return { belofte, ok, fout };
};
const oud = console.error;
const logs: unknown[][] = [];
console.error = (...args: unknown[]) => { logs.push(args); };
try {
  const d1 = uitgesteld();
  let aanvragen = 0;
  const Kaart = maakWeerKaart(() => { aanvragen++; return d1.belofte; });
  const c1 = new NodeMock("div", doc);
  const r1 = createRoot(c1 as unknown as Element);
  await act(async () => r1.render(createElement(Kaart, { W: weer, gegenereerd })));
  assert.equal(c1.children.length, 0, "geen lege plek tijdens het laden");
  assert.equal(aanvragen, 1);
  await act(async () => { d1.ok({ default: WeerStrook }); await d1.belofte; });
  assert.equal(c1.children.length, 1);
  assert.equal(c1.children[0].attrs.class, "wx");
  assert.match(tekstVan(c1.children[0]), /Weer nu in Nederland/);
  assert.equal(logs.length, 0);
  await act(async () => r1.unmount());

  const d2 = uitgesteld();
  const Kaart2 = maakWeerKaart(() => d2.belofte);
  const c2 = new NodeMock("div", doc);
  const r2 = createRoot(c2 as unknown as Element);
  await act(async () => r2.render(createElement(Kaart2, { W: weer, gegenereerd })));
  await act(async () => { d2.fout(new Error("chunk")); await d2.belofte.catch(() => {}); });
  assert.equal(c2.children.length, 0, "laadfout verbergt het weer");
  assert.ok(logs.some((a) => a[0] === "CLIENT_WEER"));
  await act(async () => r2.unmount());
} finally { console.error = oud; }
