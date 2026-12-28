import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { berekenBody, metHoofdselectie } from "../src/dagdata";

const items = JSON.parse(readFileSync("tests/fixtures/hoofdselectie.json", "utf8"));
// Deze test gaat over gecontroleerde, gepubliceerde berichten.
for (const i of items) if (i && typeof i === "object") i.geverifieerd = true;
const nu = Date.parse("2025-11-05T14:00:00Z");
const data = { items, datum: "2025-11-05" };
const uit = metHoofdselectie(data, nu);
assert.deepEqual(uit.hoofdselectie.items.map((i: { id: string }) => i.id), ["a", "b"]);
assert.equal(uit.hoofdselectie.tekort, 8);
assert.equal(uit.items, items);
assert.equal(metHoofdselectie({ items: [] }, nu).hoofdselectie.tekort, 10);
assert.equal(metHoofdselectie({ items: null }, nu).hoofdselectie.tekort, 10);
assert.equal(metHoofdselectie({ items: [null, { kop: "ongeldig" }] }, nu).hoofdselectie.tekort, 10);
console.log("dagdata-hoofdselectie: aansluiting en ongeldige invoer ok");

const body = JSON.parse(await berekenBody({ ...data, gegenereerd: new Date(nu).toISOString() }, null, null, nu));
assert.deepEqual(body.hoofdselectie.items.map((i: { id: string }) => i.id), ["a", "b"]);
assert.equal(body.hoofdselectie.tekort, 8);
