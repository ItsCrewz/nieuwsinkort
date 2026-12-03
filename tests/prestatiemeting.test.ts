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

// Nearest-rank p75, afzonderlijk per metriek; ontbrekende waarnemingen tellen niet mee.
import { berekenMobieleP75 } from "../src/prestatiemeting";
assert.deepEqual(berekenMobieleP75({ lcpMs: [4000, 1000, 3000, 2000], inpMs: [200], cls: [] }), {
  lcpMs: 3000, inpMs: 200, cls: null,
});
assert.deepEqual(berekenMobieleP75({ lcpMs: [], inpMs: [], cls: [] }), { lcpMs: null, inpMs: null, cls: null });
for (const invoer of [null, {}, { lcpMs: [1, -1], inpMs: [], cls: [] }, { lcpMs: [NaN], inpMs: [], cls: [] }, { lcpMs: [], inpMs: [null], cls: [] }, { lcpMs: [], inpMs: [], cls: "0.1" }]) {
  assert.throws(() => berekenMobieleP75(invoer));
}
const origineel = [4, 1, 3, 2];
berekenMobieleP75({ lcpMs: origineel, inpMs: [], cls: [] });
assert.deepEqual(origineel, [4, 1, 3, 2]);
