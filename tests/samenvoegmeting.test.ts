import assert from "node:assert/strict";
import { meetSamenvoegingen } from "../src/samenvoegmeting";

const rijen = [
  { id: "a", bronnen: 2, onterecht: true },
  { id: "b", bronnen: 3, onterecht: false },
  { id: "c", bronnen: 2, onterecht: null },
];
assert.deepEqual(meetSamenvoegingen(rijen), { totaal: 3, onterecht: 1, terecht: 1, onbekend: 1, aandeelOnterecht: 0.5, ondergrens: 1 / 3, bovengrens: 2 / 3 });
assert.deepEqual(meetSamenvoegingen([]), { totaal: 0, onterecht: 0, terecht: 0, onbekend: 0, aandeelOnterecht: null, ondergrens: null, bovengrens: null });
assert.equal(meetSamenvoegingen([rijen[2]]).aandeelOnterecht, null);
assert.throws(() => meetSamenvoegingen([rijen[0], rijen[0]]));
for (const rij of [null, {}, { ...rijen[0], id: " " }, { ...rijen[0], id: " a" }, { ...rijen[0], bronnen: 1 }, { ...rijen[0], bronnen: 2.5 }, { ...rijen[0], bronnen: Infinity }, { ...rijen[0], onterecht: "false" }, { ...rijen[0], onterecht: undefined }]) {
  assert.throws(() => meetSamenvoegingen([rij]));
}
assert.throws(() => meetSamenvoegingen({}));

// Onbekende oordelen kunnen de werkelijke uitkomst in beide richtingen veranderen.
assert.equal(meetSamenvoegingen(rijen).ondergrens, 1 / 3);
assert.equal(meetSamenvoegingen(rijen).bovengrens, 2 / 3);
assert.equal(meetSamenvoegingen([rijen[2]]).ondergrens, 0);
assert.equal(meetSamenvoegingen([rijen[2]]).bovengrens, 1);
assert.equal(meetSamenvoegingen([]).ondergrens, null);
assert.equal(meetSamenvoegingen([]).bovengrens, null);
assert.equal(meetSamenvoegingen([rijen[1]]).bovengrens, 0);
