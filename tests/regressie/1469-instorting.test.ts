import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { ontdubbelVerhalen, zelfdeVerhaal } from "../../src/verhaaldubbel";
const data = JSON.parse(readFileSync("tests/fixtures/1469/snapshots.json", "utf8"));
const items = [25, 95, 98, 100].map((n) => data[1][n]);
assert.equal(ontdubbelVerhalen(items).length, 1);
assert.ok(ontdubbelVerhalen(items)[0].bronnen.length >= 4);
const tijd = items[0].t;
const verhaal = (kop: string) => ({ kop, tijd });
assert.equal(zelfdeVerhaal(verhaal("Wilhelminatoren stortte in"), verhaal("Wilhelminatoren wordt herbouwd")), false);
assert.equal(zelfdeVerhaal(verhaal("Wilhelminatoren stortte in"), verhaal("Martinitoren stortte in")), false);
assert.equal(zelfdeVerhaal(verhaal("Wilhelminatoren stortte in"), { kop: "Wilhelminatoren stortte in", tijd: tijd + 13 * 3600e3 }), false);

const inValkenburg = (kop: string) => ({ kop, tekst: "De gebeurtenis was in Valkenburg.", tijd });
assert.equal(zelfdeVerhaal(inValkenburg("Wilhelminatoren ingestort"), inValkenburg("Parkeergarage bij Wilhelminatoren ingestort")), false);
assert.equal(zelfdeVerhaal(inValkenburg("Parkeergarage bij Wilhelminatoren ingestort"), inValkenburg("Wilhelminatoren niet ingestort")), false);
assert.equal(zelfdeVerhaal(inValkenburg("Wilhelminatoren is ingestort"), inValkenburg("Wilhelminatoren is niet ingestort")), false);
assert.equal(zelfdeVerhaal(verhaal("Wilhelminatoren stortte in"), verhaal("Instorting Wilhelminatoren")), false);
assert.equal(zelfdeVerhaal(inValkenburg("Wilhelminatoren stortte in"), inValkenburg("Instorting Wilhelminatoren")), true);
