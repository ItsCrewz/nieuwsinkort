import { act, createElement } from "react";
import { expect, test, vi } from "vitest";
import { zetNepDom } from "./hulp/nepdom";
import type { Data } from "../src/types";

const data: Data = { datum: "vandaag", dag_samenvatting: "Test", items: [], filmpjes: [], dumpert: [], gegenereerd: "2026-11-05T12:00:00Z" };
const dom = zetNepDom({ "/data.json": data, "/bronnen.json": { gegenereerd: "2026-11-05", groepen: [] } });
const win = window as any;
const { createRoot } = await import("react-dom/client");
const { huidigeRoute } = await import("../src/app-route");
const { useAppZoeken } = await import("../src/app-zoeken");
const { useTheme } = await import("../src/app-thema");
const { useData } = await import("../src/app-data");
const { useAppBronnen } = await import("../src/app-bronnen");

test("oude route wordt vervangen en gedeelde dag hoort bij geselecteerd bericht", () => {
  const vervangen = vi.fn();
  win.history.replaceState = vervangen;
  win.location.hash = "#/alles";
  huidigeRoute();
  expect(vervangen).toHaveBeenCalledWith(null, "", "/#/");
  win.location.hash = "#/bericht/abc";
  win.history.state = { gedeeld: { id: "abc", dag: "2026-11-05" } };
  expect(huidigeRoute().gedeeldeDag).toBe("2026-11-05");
  win.history.state.gedeeld.id = "ander";
  expect(huidigeRoute().gedeeldeDag).toBeUndefined();
});

test("zoeken debounced URL en wist direct; thema bewaart keuze", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-05T12:00:00Z"));
  const vervangen = vi.fn();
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
  expect(zoeken.zoekterm).toBe("begin");
  act(() => { zoeken.wijzigZoekterm("eerste"); zoeken.wijzigZoekterm("tweede"); });
  expect(vervangen).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(300));
  expect(vervangen).toHaveBeenCalledTimes(1);
  expect(vervangen.mock.calls[0][2]).toContain("tweede");
  act(() => zoeken.wijzigZoekterm(""));
  expect(vervangen).toHaveBeenCalledTimes(2);
  act(() => thema.toggle());
  expect(thema.theme).toBe("dark");
  expect(localStorage.getItem("nieuwsinkort-thema")).toBe("dark");
  expect(dom.doc.documentElement.dataset.theme).toBe("dark");
  await act(async () => root.unmount());
  vi.useRealTimers();
});

test("data en bronnen laden via lokale doubles en geven gefilterde data door", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-11-05T12:00:00Z"));
  let geladen!: ReturnType<typeof useData>;
  let bronnen!: ReturnType<typeof useAppBronnen>;
  function C() { geladen = useData(); bronnen = useAppBronnen(geladen.data); return null; }
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => { root.render(createElement(C)); });
  expect(geladen.error).toBe(false);
  expect(geladen.data?.dag_samenvatting).toBe("Test");
  expect(bronnen.data?.items).toEqual([]);
  expect(dom.calls).toContain("/data.json");
  expect(dom.calls).toContain("/bronnen.json");
  await act(async () => root.unmount());
  vi.useRealTimers();
});
