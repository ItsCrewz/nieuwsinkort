import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meetRuisBestand } from "../src/ruis";
import { alleenVandaag } from "../src/vandaag";
import { isPuzzelLink } from "../worker/src/puzzel";

// Momentopname 4 december 2026 08:23:33 UTC; geen netwerk of systeemklok.
const data = JSON.parse(readFileSync("tests/fixtures/1469-meting/data.json", "utf8"));
const nu = Date.parse("2026-12-04T08:23:33Z");
type Bericht = { bronnen?: { href?: string }[] };
const puzzel = (i: Bericht) => (i.bronnen ?? []).some((b) => isPuzzelLink(b.href ?? ""));
const verwijderd = alleenVandaag(data, nu).items.filter(puzzel);
const voor = meetRuisBestand(data, nu);
const na = meetRuisBestand({ ...data, items: data.items.filter((i: Bericht) => !puzzel(i)) }, nu);
assert.equal(verwijderd.length, 9);
let ruisPuzzels = 0;
// Bepaal per verwijderd item of het tot de gemeten ruis op die dag behoort.
for (const item of verwijderd) {
  const meting = meetRuisBestand({ ...data, items: [item] }, nu);
  assert.equal(meting.totaal, 1);
  ruisPuzzels += meting.ruis;
  assert.equal(item.bronnen.length, 1);
}
assert.equal(ruisPuzzels, 8);
assert.deepEqual([voor.ruis, voor.totaal, na.ruis, na.totaal], [22, 182, 14, 173]);
console.log(`Ruis voor: ${voor.ruis}/${voor.totaal}; na: ${na.ruis}/${na.totaal}; verwijderde puzzels in ruis: ${ruisPuzzels} van ${verwijderd.length}`);
