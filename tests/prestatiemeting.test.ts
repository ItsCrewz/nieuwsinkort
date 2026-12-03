import assert from "node:assert/strict";
import { beoordeelMobielePrestaties } from "../src/prestatiemeting";

assert.deepEqual(beoordeelMobielePrestaties({ lcpMs: 2500, inpMs: 200, cls: 0.1 }), {
  lcp: "gehaald", inp: "gehaald", cls: "gehaald", totaal: "gehaald",
});
assert.deepEqual(beoordeelMobielePrestaties({ lcpMs: 2501, inpMs: null, cls: 0.11 }), {
  lcp: "niet gehaald", inp: "onbekend", cls: "niet gehaald", totaal: "niet gehaald",
});
assert.equal(beoordeelMobielePrestaties({ lcpMs: 0, inpMs: 0, cls: null }).totaal, "onbekend");
for (const invoer of [null, {}, { lcpMs: -1, inpMs: 0, cls: 0 }, { lcpMs: NaN, inpMs: 0, cls: 0 }, { lcpMs: Infinity, inpMs: 0, cls: 0 }, { lcpMs: "1", inpMs: 0, cls: 0 }]) {
  assert.throws(() => beoordeelMobielePrestaties(invoer));
}
