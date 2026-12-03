import { niveauVan } from "../src/buffer";
import { strict as assert } from "node:assert";
import { bronIndexen, gebruiktNativeHls, heeftSpeelbareBron, slotVan, videopool } from "../src/videopool";

assert.deepEqual(videopool(2, 5), [
  { slot: 0, index: 3, bron: true }, { slot: 1, index: 1, bron: false }, { slot: 2, index: 2, bron: true },
]);
assert.deepEqual(videopool(2, 5).filter((s) => s.bron).map((s) => s.index).sort(), [2, 3]);
assert.deepEqual(videopool(2, 5).filter((s) => s.bron).map((s) => s.index).sort(), [2, 3]);
assert.deepEqual(videopool(0, 1).map((s) => s.index), [0, null, null]);
assert.deepEqual(videopool(4, 5).filter((s) => s.index !== null).map((s) => s.index).sort(), [3, 4]);
const voor = videopool(2, 10);
const na = videopool(3, 10);
assert.equal(voor.filter((s, i) => s.index !== na[i].index).length, 1);
assert.deepEqual([...bronIndexen(2, 5)].sort(), [2, 3]);
assert.deepEqual([...bronIndexen(2, 5)].sort(), [2, 3]);
assert.deepEqual([...bronIndexen(4, 5)], [4]);
assert.deepEqual([slotVan(0), slotVan(1), slotVan(2), slotVan(3), slotVan(7)], [0, 1, 2, 0, 1]);
for (let a = 0; a < 20; a++) assert.equal(new Set([a - 1, a, a + 1].map(slotVan)).size, 3);
assert.equal(gebruiktNativeHls(true, "Apple Computer, Inc.", "", true), true);
assert.equal(gebruiktNativeHls(true, "Google Inc.", "Mozilla/5.0 (Linux)", true), false);
assert.equal(gebruiktNativeHls(true, "", "", false), true);
assert.equal(gebruiktNativeHls(false, "Apple", "iPhone", true), false);
console.log("videopool: tests geslaagd");

assert.equal(heeftSpeelbareBron({ getAttribute: () => null, dataset: { mse: "1" } }), true);
assert.equal(heeftSpeelbareBron({ getAttribute: () => "film.mp4", dataset: {} }), true);
assert.equal(heeftSpeelbareBron({ getAttribute: () => null, dataset: {} }), false);

// Op Save-Data en (slow-)2G krijgt alleen de actieve slide een bron.
for (const verbinding of [{ saveData: true }, { effectiveType: "2g" }, { effectiveType: "slow-2g" }]) {
  assert.deepEqual([...bronIndexen(2, 5, niveauVan(verbinding) === "minimaal")], [2]);
}
