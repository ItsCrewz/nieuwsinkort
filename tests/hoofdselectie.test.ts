import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hoofdselectie } from "../src/hoofdselectie";

const items = JSON.parse(readFileSync("tests/fixtures/hoofdselectie.json", "utf8"));
const nu = Date.parse("2025-11-05T14:00:00Z");
const resultaat = hoofdselectie(items, nu);
assert.deepEqual(resultaat.items.map((i) => i.id), ["a", "b"]);
assert.equal(resultaat.tekort, 8);
assert.ok(resultaat.leestijd <= 5);
const veel = Array.from({ length: 20 }, (_, n) => ({ ...items[n % 2], id: String(n), kop: `Bericht ${n}`, bronnen: [{ site: "NOS", href: `https://nos.nl/${n}` }] }));
assert.equal(hoofdselectie(veel, nu).items.length, 15);
assert.equal(hoofdselectie(veel, nu).tekort, 0);
const ongeschikt = [
  { ...items[0], cat: "politiek" }, { ...items[0], ruw: true },
  { ...items[0], bronnen: [] }, { ...items[0], bronnen: [{ site: "x", href: "javascript:alert(1)" }] },
  { ...items[0], ai: items[0].kop, samenvatting: items[0].kop },
  { ...items[0], t: nu - 86400000 }, { ...items[0], t: nu + 86400000 },
];
assert.equal(hoofdselectie(ongeschikt, nu).items.length, 0);
assert.equal(hoofdselectie([], nu).tekort, 10);
console.log("hoofdselectie: grenzen en uitsluitingen ok");
