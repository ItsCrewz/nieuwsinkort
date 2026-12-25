// Tegenvoorbeeld uit reviewronde 4: Engelse bron zonder eigennamen (#2512).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { controleerSom, onderwerpWijktAf } from "../../worker/src/somcheck";

const { bron, vertaling, hallucinatie } = JSON.parse(readFileSync("tests/fixtures/2512-regen-r4.json", "utf8"));
assert.equal(onderwerpWijktAf(hallucinatie, bron), true, "voetbalentiteiten horen niet bij de regenbron");
assert.equal(controleerSom(hallucinatie, bron).ok, false);
assert.equal(onderwerpWijktAf(vertaling, bron), false, "zinsbegin is geen eigennaam");
assert.equal(controleerSom(vertaling, bron).ok, true, "vertaling van dezelfde bron blijft geldig");
console.log("✓ 2512 generieke Engelse regenbron: onderwerp en vertaling");
