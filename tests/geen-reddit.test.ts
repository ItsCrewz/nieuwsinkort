import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const verboden = /reddit|redd\.it/i;
for (const map of ["worker/src", "src"]) {
  for (const bestand of readdirSync(map).filter((naam) => /\.(ts|tsx)$/.test(naam))) {
    const inhoud = readFileSync(join(map, bestand), "utf8");
    assert.doesNotMatch(inhoud, verboden, `${map}/${bestand}`);
  }
}
for (const bestand of ["scripts/pipeline/feeds.json", "scripts/pipeline/feeds_detail.json", "public/bronnen.json"]) {
  assert.doesNotMatch(readFileSync(bestand, "utf8"), verboden, bestand);
}
console.log("✓ bronconfiguratie en actieve code bevatten geen verwijderde bron");
