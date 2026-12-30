import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { berekenBody, dagdata, metHoofdselectie } from "../src/dagdata";
import { ams } from "../src/tijd";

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

// Een oudere vooraf opgebouwde respons kan nog opinie in de top hebben.
const opname = JSON.parse(readFileSync("tests/fixtures/1616/respons-2912-1130.json", "utf8"));
const opinie = opname.items.find((i: { id: string }) => i.id === "a9d820uk");
assert.ok(opinie?.geverifieerd);
const tijdstip = Date.parse(opname.gegenereerd);
const oud = { ...opname, hoofdselectie: { items: [opinie] } };
const oudVooraf = `${ams(tijdstip).iso}\nW/"${"a".repeat(40)}" klaar=${tijdstip + 60_000} v=4 rubriek=3\n${JSON.stringify(oud)}`;
const klok = Date.now;
Date.now = () => tijdstip;
try {
  const respons = await dagdata({
    request: new Request("https://nieuwsinkort.nl/data.json"),
    env: {
      NIEUWS: { get: async (sleutel) => sleutel === "data-vooraf" ? oudVooraf : null },
      ASSETS: { fetch: async () => { throw new Error("Onverwachte fallback"); } },
    },
  });
  assert.equal(respons.status, 200);
  const data = await respons.json();
  assert.ok(data.items.some((i: { id: string }) => i.id === opinie.id), "opinie blijft in de feed");
  assert.ok(!data.hoofdselectie.items.some((i: { id: string }) => i.id === opinie.id));
  assert.equal(data.hoofdselectie.items.length, 15);
  assert.equal(new Set(data.hoofdselectie.items.map((i: { id: string }) => i.id)).size, 15);
} finally {
  Date.now = klok;
}
