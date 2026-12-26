import { act, createElement } from "react";
import assert from "node:assert/strict";
import { zetNepDom } from "./hulp/nepdom";
import type { Data } from "../src/types";

const data: Data = { datum: "vandaag", dag_samenvatting: "Test.", weer: { plaats: "Nederland", bijgewerkt: "12:00", verwachting: "Droog", waarschuwing: "", dagen: [], bronnen: [] }, items: [], filmpjes: [], dumpert: [], gegenereerd: "2026-11-05T12:00:00Z" };
const dom = zetNepDom({ "/data.json": data, "/bronnen.json": { gegenereerd: "2026-11-05", groepen: [] } });
const win = window as any;
const { createRoot } = await import("react-dom/client");
const { huidigeRoute } = await import("../src/app-route");
const { useAppZoeken } = await import("../src/app-zoeken");
const { useTheme } = await import("../src/app-thema");
const { useData } = await import("../src/app-data");
const { useAppBronnen } = await import("../src/app-bronnen");

{
  const calls: unknown[][] = [];
  const vervangen = (...args: unknown[]) => { calls.push(args); };
  win.history.replaceState = vervangen;
  win.location.hash = "#/alles";
  huidigeRoute();
  assert.deepEqual(calls[0], [null, "", "/#/"]);
  win.location.hash = "#/bericht/abc";
  win.history.state = { gedeeld: { id: "abc", dag: "2026-11-05" } };
  assert.equal(huidigeRoute().gedeeldeDag, "2026-11-05");
  win.history.state.gedeeld.id = "ander";
  assert.equal(huidigeRoute().gedeeldeDag, undefined);
}

{
  const echtSet = globalThis.setTimeout, echtClear = globalThis.clearTimeout;
  let taak: (() => void) | undefined;
  globalThis.setTimeout = ((fn: () => void) => { taak = fn; return 1; }) as typeof setTimeout;
  globalThis.clearTimeout = (() => { taak = undefined; }) as typeof clearTimeout;
  const calls: unknown[][] = [];
  const vervangen = (...args: unknown[]) => { calls.push(args); };
  win.history.replaceState = vervangen;
  (globalThis as any).history = win.history;
  win.location.search = "?q=begin";
  win.location.href = "http://localhost/?q=begin";
  dom.doc.documentElement.dataset = {};
  let zoeken!: ReturnType<typeof useAppZoeken>;
  let thema!: ReturnType<typeof useTheme>;
  function C() { zoeken = useAppZoeken(); thema = useTheme(); return null; }
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => root.render(createElement(C)));
  assert.equal(zoeken.zoekterm, "begin");
  act(() => { zoeken.wijzigZoekterm("eerste"); zoeken.wijzigZoekterm("tweede"); });
  assert.equal(calls.length, 0);
  act(() => taak?.());
  assert.equal(calls.length, 1);
  assert.match(String(calls[0][2]), /tweede/);
  act(() => zoeken.wijzigZoekterm(""));
  assert.equal(calls.length, 2);
  act(() => thema.toggle());
  assert.equal(thema.theme, "dark");
  assert.equal(localStorage.getItem("nieuwsinkort-thema"), "dark");
  assert.equal(dom.doc.documentElement.dataset.theme, "dark");
  await act(async () => root.unmount());
  globalThis.setTimeout = echtSet; globalThis.clearTimeout = echtClear;
}

{
  const echtNu = Date.now;
  Date.now = () => Date.parse("2026-11-05T12:00:00Z");
  win.setInterval = () => 1;
  win.clearInterval = () => {};
  let geladen!: ReturnType<typeof useData>;
  let bronnen!: ReturnType<typeof useAppBronnen>;
  function C() { geladen = useData(); bronnen = useAppBronnen(geladen.data); return null; }
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => { root.render(createElement(C)); });
  assert.equal(geladen.error, false);
  assert.equal(geladen.data?.dag_samenvatting, "Test.");
  assert.deepEqual(bronnen.data?.items, []);
  assert.ok(dom.calls.includes("/data.json"));
  assert.ok(dom.calls.includes("/bronnen.json"));
  await act(async () => root.unmount());
  Date.now = echtNu;
}
