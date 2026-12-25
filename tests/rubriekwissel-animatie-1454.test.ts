// #1454: interactietest op de echte App (nep-DOM, geen echte klok, geen extern netwerk).
// Er wordt echt een rubriek gekozen via de onClick van de tab; daarna moeten tab en paneel/inhoud zichtbaar blijven.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { act, createElement } from "react";
import { zetNepDom } from "./hulp/nepdom";
import type { Data, Item } from "../src/types";

mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.parse("2026-11-05T12:00:00Z") });
const iso = "2026-11-05T12:00:00.000Z";
const item = (n: number, cat: Item["cat"]): Item => ({
  cat,
  kop: `Wisseltest ${cat} kop ${n} over een gemeenteraad`,
  ai: `Kern ${n}`,
  samenvatting: `Samenvatting ${n} met genoeg woorden voor de test.`,
  punten: [`Punt ${n} een`, `Punt ${n} twee`],
  tijd: iso,
  bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${cat}${n}` }],
});
const data: Data = {
  datum: "donderdag 5 november",
  dag_samenvatting: "Dagsamenvatting van de wisseltest.",
  weer: { plaats: "Nederland", bijgewerkt: iso, verwachting: "Droog.", waarschuwing: "", dagen: [], bronnen: [] },
  filmpjes: [],
  dumpert: [],
  items: [item(1, "nl"), item(2, "nl"), item(3, "sport"), item(4, "sport")],
  gegenereerd: iso,
};

const dom = zetNepDom({ "/data.json": data, "/bronnen.json": { gegenereerd: "2026-11-05", groepen: [] } });
const doc = dom.doc;
const vind = (f: (n: any) => boolean): any[] => doc.body.vind(f);
doc.getElementById = (id: string) => vind((n) => n.nodeType === 1 && n.attrs.get("id") === id)[0] ?? null;
// De app navigeert via location.hash + hashchange; de nep-location doet dat niet zelf, dus synchroon nabootsen (geen klok).
{
  const loc = (globalThis as any).window.location;
  let hash = "";
  Object.defineProperty(loc, "hash", { configurable: true, get: () => hash, set: (v: string) => { hash = v; (globalThis as any).window.dispatchEvent(new Event("hashchange")); } });
}
const fouten: unknown[][] = [];
const origError = console.error;
console.error = (...a: unknown[]) => void fouten.push(a);
const { createRoot } = await import("react-dom/client");
const verstrijk = (ms: number) => { mock.timers.tick(ms); };
const { default: App } = await import("../src/App");
const root = createRoot(dom.container as unknown as Element);
await act(async () => root.render(createElement(App)));
await act(async () => { verstrijk(50); });

const tabs = () => vind((n) => n.attrs.get("role") === "tab");
const tabMet = (naam: RegExp) => tabs().find((t) => naam.test(t.textContent));
const props = (n: any) => n[Object.keys(n).find((k) => k.startsWith("__reactProps$"))!];
const klik = async (t: any) => act(async () => { props(t).onClick({ currentTarget: t, preventDefault() {}, stopPropagation() {} }); verstrijk(20); });
const geselecteerd = () => tabs().filter((t) => t.attrs.get("aria-selected") === "true").map((t) => t.textContent);
const paneel = () => doc.getElementById("rubriek-paneel");

assert.ok(tabs().length >= 2, "tabs staan in de DOM");
const sport = tabMet(/Sport/);
assert.ok(sport, "tab Sport bestaat");

let pogingen = 0; // aantal echte animate-aanroepen door de app
type Anim = { cancel: () => void; addEventListener: (...a: unknown[]) => void; finish?: () => void };
const werkend = (): Anim => ({ cancel() {}, addEventListener() {} });
const gevallen: Record<string, (el: any) => void> = {
  "ontbrekende animatie-API": (el) => { el.animate = undefined; },
  "geweigerde animatie": (el) => { el.animate = () => { pogingen++; throw new DOMException("geweigerd", "NotAllowedError"); }; },
  "afgebroken animatie (cancel en addEventListener weigeren)": (el) => {
    el.animate = () => (pogingen++, { cancel() { throw new Error("cancel geweigerd"); }, addEventListener() { throw new Error("listener geweigerd"); } });
  },
  "afgebroken animatie (cancel-event na start)": (el) => {
    el.animate = () => {
      pogingen++;
      const luisteraars: Array<() => void> = [];
      const a = { cancel() {}, addEventListener(t: string, f: () => void) { if (t === "cancel") luisteraars.push(f); } };
      queueMicrotask(() => luisteraars.forEach((f) => f())); // de browser breekt af zodra de app luistert
      return a;
    };
  },
  "gewone wissel (animatie werkt)": (el) => { el.animate = () => (pogingen++, werkend()); },
};

let eerste = true;
for (const [naam, zet] of Object.entries(gevallen)) {
  // Terug naar de beginrubriek (Voor jou), daarna met het te testen gedrag naar Sport.
  const home = tabMet(/Voor jou/);
  if (!eerste) { assert.ok(home, "tab Voor jou bestaat"); await klik(home); }
  eerste = false;
  const p0 = paneel();
  assert.ok(p0, `${naam}: paneel bestaat voor de wissel`);
  zet(p0);
  const voor = geselecteerd();
  const voorPogingen = pogingen;
  await klik(tabMet(/Sport/));
  const p1 = paneel();
  const verwacht = naam.startsWith("ontbrekende") ? 0 : 1;
  assert.equal(pogingen - voorPogingen >= verwacht, true, `${naam}: de app probeerde te animeren`);
  assert.ok(p1, `${naam}: paneel bestaat na de wissel`);
  zet(p1); // het paneel kan opnieuw gemount zijn
  assert.deepEqual(geselecteerd(), ["Sport"], `${naam}: Sport is de gekozen rubriek (was ${voor.join(",")})`);
  const html = p1.html;
  assert.ok(html.includes("Wisseltest sport kop 3"), `${naam}: sportinhoud zichtbaar in het paneel`);
  assert.ok(!html.includes("Wisseltest nl kop 1"), `${naam}: oude rubrieksinhoud is weg`);
  assert.equal(p1.attrs.get("aria-labelledby"), tabMet(/Sport/).attrs.get("id"), `${naam}: paneel hoort bij de gekozen tab`);
}

console.error = origError;
await act(async () => root.unmount());
mock.timers.reset();
assert.deepEqual(fouten, [], "geen console.error (ook geen onbehandelde animatiefout)");
console.log("rubriekwissel-animatie (#1454) geslaagd");
