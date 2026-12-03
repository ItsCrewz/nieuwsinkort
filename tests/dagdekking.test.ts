import assert from "node:assert/strict";
import { meetDagdekking } from "../src/dagdekking";

const nu = Date.parse("2025-11-05T14:00:00Z");
const zes = Date.parse("2025-11-05T05:00:00Z");
assert.deepEqual(meetDagdekking([{ t: zes }, { t: nu }], nu), { oudste: zes, doel: zes, dektVanafZes: true });
assert.equal(meetDagdekking([{ t: zes + 1 }], nu).dektVanafZes, false);
assert.equal(meetDagdekking([{ t: NaN }, { t: nu + 1 }, { t: zes - 86400000 }], nu).oudste, null);
assert.equal(meetDagdekking([], nu).dektVanafZes, null);
const zomer = Date.parse("2025-07-05T12:00:00Z");
assert.equal(meetDagdekking([{ t: Date.parse("2025-07-05T04:00:00Z") }], zomer).dektVanafZes, true);
assert.equal(meetDagdekking([{ t: zes }], zes - 1).dektVanafZes, null);
assert.throws(() => meetDagdekking([], NaN));

// Grote feeds moeten meetbaar blijven, ook wanneer ongeldige tijden ertussen staan.
const groteFeed = Array.from({ length: 150_000 }, (_, i) => ({ t: i === 149_999 ? zes : nu }));
groteFeed.push({ t: NaN }, { t: nu + 1 });
assert.deepEqual(meetDagdekking(groteFeed, nu), { oudste: zes, doel: zes, dektVanafZes: true });
