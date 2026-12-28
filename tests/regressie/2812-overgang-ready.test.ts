// Een ingehaalde browserovergang mag geen onbehandelde ready-rejection veroorzaken.
import assert from "node:assert/strict";
import { metOvergang } from "../../src/beweging";

const g = globalThis as unknown as Record<string, unknown>;
g.window = { matchMedia: () => ({ matches: false }) };
let updates = 0;
let meldingen = 0;
const origineel = console.error;
console.error = () => { meldingen++; };
try {
  for (const naam of ["AbortError", "InvalidStateError"]) {
    g.document = {
      hidden: false,
      documentElement: { dataset: {} },
      startViewTransition(cb: () => void) {
        cb();
        return { ready: Promise.reject(new DOMException("Overgang geweigerd", naam)), finished: Promise.resolve() };
      },
    };
    await metOvergang(() => { updates++; });
  }
  await new Promise((klaar) => setTimeout(klaar, 0));
  assert.equal(updates, 2);
  assert.equal(meldingen, 1, "Alleen AbortError mag zonder foutmelding worden afgehandeld");
} finally {
  console.error = origineel;
  delete g.document;
  delete g.window;
}
