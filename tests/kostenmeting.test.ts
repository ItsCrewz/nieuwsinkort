import assert from "node:assert/strict";
import { meetKosten } from "../src/kostenmeting";

assert.deepEqual(meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 125, calls: 10, geschat: 3 } } }, 250), {
  budgetDag: "2025-11-05", berichten: 250, neuronen: 125, calls: 10, geschat: 3, neuronenPerDuizend: 500, callsPerDuizend: 40,
});
assert.equal(meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 0, calls: 0, geschat: 0 } } }, 1).neuronenPerDuizend, 0);
for (const aantal of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => meetKosten({ meta: { budgetDag: "2025-11-05", dag: { neuronen: 1, calls: 1, geschat: 0 } } }, aantal));
for (const data of [null, {}, { meta: { dag: { neuronen: 1, calls: 1, geschat: 0 } } }, { meta: { budgetDag: "2025-11-05", dag: { neuronen: -1, calls: 1, geschat: 0 } } }, { meta: { budgetDag: "2025-11-05", dag: { neuronen: 1, calls: 0, geschat: 1 } } }]) assert.throws(() => meetKosten(data, 10));

const dagteller = (budgetDag: string, neuronen = 1) => ({ meta: { budgetDag, dag: { neuronen, calls: 1, geschat: 0 } } });
assert.equal(meetKosten(dagteller("2024-02-29"), 1).budgetDag, "2024-02-29");
for (const datum of ["2025-02-29", "2024-02-30", "2024-04-31", "2024-00-01", "2024-13-01", "2024-01-00"]) {
  assert.throws(() => meetKosten(dagteller(datum), 1), `ongeldige datum ${datum}`);
}
assert.throws(() => meetKosten(dagteller("2024-02-29", Number.MAX_VALUE), 1));
