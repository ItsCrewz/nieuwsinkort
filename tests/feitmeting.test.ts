import assert from "node:assert/strict";
import { meetFeiten } from "../src/feitmeting";

const beoordelingen = [
  { id: "a", getallen: "goed", namen: "goed", steekproef: "goed" },
  { id: "b", getallen: "fout", namen: "goed", steekproef: "fout" },
  { id: "c", getallen: null, namen: "goed", steekproef: "goed" },
];
assert.deepEqual(meetFeiten(beoordelingen), { totaal: 3, volledig: 2, onvolledig: 1, metKritiekeFout: 1, zonderKritiekeFout: 1, steekproefBeoordeeld: 3 });
assert.deepEqual(meetFeiten([]), { totaal: 0, volledig: 0, onvolledig: 0, metKritiekeFout: 0, zonderKritiekeFout: 0, steekproefBeoordeeld: 0 });
assert.throws(() => meetFeiten([beoordelingen[0], beoordelingen[0]]));
assert.throws(() => meetFeiten([{ ...beoordelingen[0], id: " " }]));
assert.throws(() => meetFeiten([{ ...beoordelingen[0], namen: "misschien" }]));
assert.throws(() => meetFeiten([null]));
assert.throws(() => meetFeiten({}));
