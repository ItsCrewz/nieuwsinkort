import assert from "node:assert/strict";
import { meetDagdekkingBestand } from "../src/dagdekking-bestand";

const nu = Date.parse("2026-12-03T10:00:00Z");
const zes = Date.parse("2026-12-03T05:00:00Z");
assert.deepEqual(meetDagdekkingBestand({ items: [{ t: zes }, { t: nu }] }, nu),
  { aantal: 2, oudste: zes, doel: zes, dektVanafZes: true });
assert.equal(meetDagdekkingBestand({ items: [{ t: zes + 1 }] }, nu).dektVanafZes, false);
assert.equal(meetDagdekkingBestand({ items: [{ t: nu + 1 }, { t: "fout" }, null] }, nu).dektVanafZes, null);
assert.throws(() => meetDagdekkingBestand({}, nu));
assert.throws(() => meetDagdekkingBestand({ items: "fout" }, nu));
assert.throws(() => meetDagdekkingBestand({ items: [] }, NaN));
