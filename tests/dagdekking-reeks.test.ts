import assert from "node:assert/strict";
import { meetDagdekkingReeks } from "../src/dagdekking-reeks";

const nu = Date.parse("2026-12-03T10:00:00Z");
const zes = Date.parse("2026-12-03T05:00:00Z");
const reeks = meetDagdekkingReeks([
  { tijd: nu, data: { items: [{ t: zes }] } },
  { tijd: nu + 1000, data: { items: [{ t: zes + 1 }] } },
  { tijd: nu + 2000, data: { items: [] } },
]);
assert.deepEqual(reeks.telling, { gehaald: 1, nietGehaald: 1, onbekend: 1 });
assert.equal(reeks.metingen.length, 3);
assert.equal(reeks.metingen[0].tijd, nu);
assert.throws(() => meetDagdekkingReeks([]));
assert.throws(() => meetDagdekkingReeks([{ tijd: NaN, data: { items: [] } }]));
assert.throws(() => meetDagdekkingReeks([{ tijd: nu, data: {} }]));
assert.throws(() => meetDagdekkingReeks([{ tijd: nu, data: { items: [] } }, { tijd: nu, data: { items: [] } }]));
