import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const verboden = /reddit|redd\.it/i;
for (const map of ["worker/src", "src"]) {
  for (const bestand of readdirSync(map).filter((naam) => /\.(ts|tsx)$/.test(naam))) {
    const inhoud = readFileSync(join(map, bestand), "utf8");
    // De worker mag oude routine-items herkennen om ze weg te filteren.
    const uitzondering = '      try { return /(^|\\.)(reddit\\.com|redd\\.it)$/i.test(new URL(b.href).hostname); } catch { return false; }';
    const gecontroleerd = map === "worker/src" && bestand === "index.ts" ? inhoud.replace(uitzondering, "") : inhoud;
    assert.doesNotMatch(gecontroleerd, verboden, `${map}/${bestand}`);
  }
}
for (const bestand of ["scripts/pipeline/feeds.json", "scripts/pipeline/feeds_detail.json", "public/bronnen.json"]) {
  assert.doesNotMatch(readFileSync(bestand, "utf8"), verboden, bestand);
}
console.log("✓ bronconfiguratie en actieve code bevatten geen verwijderde bron");
