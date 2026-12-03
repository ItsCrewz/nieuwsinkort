// #564 punt 8: samenvatting.ts gebruikt ams() uit src/tijd.ts i.p.v. een eigen kopie; iso en h blijven gelijk (ook rond DST).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ams } from "../src/tijd";

// Bevroren kopie van de oude lokale implementatie uit functions/samenvatting.ts.
function oudAms(t: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}`, h: +p.hour };
}
const momenten = [
  "2026-01-15T11:59:59Z", "2026-03-28T22:59:59Z", "2026-03-28T23:00:00Z", "2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", // voorjaar: 02:00 -> 03:00
  "2026-10-24T21:59:59Z", "2026-10-24T22:00:00Z", "2026-10-25T00:30:00Z", "2026-10-25T01:00:00Z", "2026-10-25T01:30:00Z", "2026-10-25T02:00:00Z", // najaar: 03:00 -> 02:00
  "2026-12-31T23:30:00Z", "2027-01-01T00:00:00Z", "2026-07-01T22:00:00Z",
].map((s) => Date.parse(s));
for (const t of momenten) {
  const nieuw = ams(t);
  assert.deepEqual({ iso: nieuw.iso, h: nieuw.h }, oudAms(t), new Date(t).toISOString());
}
console.log(`✓ ams: iso en h gelijk aan de oude lokale versie op ${momenten.length} momenten (incl. DST-wisselingen)`);
const voorjaar = ams(Date.parse("2026-03-28T23:30:00Z")); // 00:30 CET op de wisseldag
assert.equal(voorjaar.iso, "2026-03-29");
assert.equal(voorjaar.h, 0);
assert.equal(ams(Date.parse("2026-03-29T01:00:00Z")).h, 3); // 02:00 bestaat niet: direct 03:00
assert.equal(ams(Date.parse("2026-10-25T01:30:00Z")).h, 2); // tweede 02:xx-uur van de najaarswissel
assert.equal(ams(Date.parse("2026-12-31T23:30:00Z")).iso, "2027-01-01"); // nieuwjaar in Amsterdam
console.log("✓ ams: bekende grensgevallen");

const bron = readFileSync("functions/samenvatting.ts", "utf8");
assert.ok(!/function ams\b/.test(bron), "samenvatting.ts heeft geen eigen ams()");
assert.match(bron, /import \{[^}]*\bams\b[^}]*\} from "\.\.\/src\/tijd"/, "samenvatting.ts importeert ams uit src/tijd");
console.log("✓ ams: samenvatting.ts gebruikt src/tijd.ts");
