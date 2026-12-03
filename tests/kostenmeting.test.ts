import assert from "node:assert/strict";
import { meetKosten } from "../src/kostenmeting";

assert.deepEqual(meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 125, calls: 10, geschat: 3 } } }, 250), {
  budgetDag: "2025-11-05", berichten: 250, neuronen: 125, calls: 10, geschat: 3, neuronenPerDuizend: 500, callsPerDuizend: 40,
});
assert.equal(meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 0, calls: 0, geschat: 0 } } }, 1).neuronenPerDuizend, 0);
for (const aantal of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 1, calls: 1, geschat: 0 } } }, aantal));
for (const data of [null, {}, { meta: { dag: { neuronen: 1, calls: 1, geschat: 0 } } }, { meta: { budgetDag: "2025-11-05", dag: { neuronen: -1, calls: 1, geschat: 0 } } }, { meta: { budgetDag: "2025-11-05", dag: { neuronen: 1, calls: 0, geschat: 1 } } }]) assert.throws(() => meetKosten(data, 10));
