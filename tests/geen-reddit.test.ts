import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const verboden = /redd/i;
const bestanden = (map: string): string[] => readdirSync(map, { withFileTypes: true }).flatMap((entry) => {
  const pad = join(map, entry.name);
  return entry.isDirectory() ? bestanden(pad) : [pad];
});
for (const bestand of [...["worker/src", "src", "scripts"].flatMap(bestanden), "public/bronnen.json", "wrangler.toml", "worker/wrangler.toml"]) {
  assert.doesNotMatch(readFileSync(bestand, "utf8"), verboden, bestand);
}
console.log("✓ bronconfiguratie en actieve code bevatten geen verwijderde bron");
assert.ok(!/reddit/i.test(readFileSync("public/data.json", "utf8")), "public/data.json bevat Reddit");
console.log("✓ statische fallback bevat geen Reddit");
