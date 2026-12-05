// Voortgangsbalk (#535): statisch bij prefers-reduced-motion, anders lineair via WAAPI. Draai: npm test
import { act, createElement } from "react";
import assert from "node:assert/strict";
import { zetNepDom } from "./hulp/nepdom";

const dom = zetNepDom({});
const win = window as any;
const { createRoot } = await import("react-dom/client");
const { useBar } = await import("../src/feed-bar");
type Bar = ReturnType<typeof useBar>;

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", name); };

const maak = async (reduce: boolean) => {
  win.matchMedia = (q: string) => ({ matches: reduce && q.includes("prefers-reduced-motion") });
  const calls: { frames: unknown; opt: any }[] = [];
  let geannuleerd = 0;
  const el = {
    style: { transform: "" } as { transform: string },
    animate(frames: unknown, opt: any) { calls.push({ frames, opt }); return { cancel() { geannuleerd++; }, pause() {} }; },
  };
  let bar!: Bar;
  const C = () => { bar = useBar({ current: el } as any); return null; };
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => root.render(createElement(C)));
  return { el, calls, bar, geannuleerd: () => geannuleerd, weg: () => act(async () => root.unmount()) };
};

await t("reduced motion: spelend zet de balk statisch op de stand, zonder el.animate", async () => {
  const h = await maak(true);
  h.bar.set(30, 120, true);
  assert.equal(h.calls.length, 0, "geen WAAPI-animatie bij reduced motion");
  assert.equal(h.el.style.transform, "scaleX(0.25)");
  h.bar.set(60, 120, true);
  assert.equal(h.calls.length, 0);
  assert.equal(h.el.style.transform, "scaleX(0.5)");
  await h.weg();
});

await t("reduced motion: een eerder gestarte animatie wordt geannuleerd als de voorkeur aan gaat", async () => {
  const h = await maak(false);
  h.bar.set(0, 100, true);
  assert.equal(h.calls.length, 1);
  win.matchMedia = (q: string) => ({ matches: q.includes("prefers-reduced-motion") });
  h.bar.set(50, 100, true);
  assert.equal(h.calls.length, 1, "geen nieuwe animatie");
  assert.equal(h.geannuleerd(), 1);
  assert.equal(h.el.style.transform, "scaleX(0.5)");
  await h.weg();
});

await t("zonder reduced motion: spelend loopt de balk lineair, alleen transform, tot het einde", async () => {
  const h = await maak(false);
  h.bar.set(30, 120, true);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].frames, [{ transform: "scaleX(0.25)" }, { transform: "scaleX(1)" }]);
  assert.equal(h.calls[0].opt.easing, "linear");
  assert.equal(h.calls[0].opt.duration, 90000);
  assert.equal(h.el.style.transform, "");
  await h.weg();
});

await t("gepauzeerd blijft de balk statisch, ook zonder reduced motion", async () => {
  const h = await maak(false);
  h.bar.set(60, 120, false);
  assert.equal(h.calls.length, 0);
  assert.equal(h.el.style.transform, "scaleX(0.5)");
  await h.weg();
});

console.log(`${n} tests ok`);
