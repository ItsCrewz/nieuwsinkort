import assert from "node:assert/strict";
import { ams, midnight } from "../src/tijd";
import { readFileSync } from "node:fs";
assert.deepEqual(ams(Date.parse("2026-01-01T23:30:45Z")), { y: 2026, m: 1, d: 2, h: 0, min: 30, s: 45, iso: "2026-01-02", hhmm: "00:30" });
for (const [tijd, begin] of [["2026-01-02T12:00:00Z", "2026-01-01T23:00:00Z"], ["2026-07-02T12:00:00Z", "2026-07-01T22:00:00Z"], ["2026-03-29T12:00:00Z", "2026-03-28T23:00:00Z"], ["2026-10-25T12:00:00Z", "2026-10-24T22:00:00Z"]]) assert.equal(midnight(Date.parse(tijd)), Date.parse(begin), tijd);
assert.throws(() => ams(NaN), RangeError);
console.log("✓ tijd: UTC, zomer- en wintertijd");

// ---- samengevoegd uit tests/ams-samenvatting.test.ts (eigen scope) ----
{
// #564 punt 8: samenvatting.ts gebruikt ams() uit src/tijd.ts i.p.v. een eigen kopie; iso en h blijven gelijk (ook rond DST).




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
}

// ---- samengevoegd uit tests/tijd-randgevallen.test.ts (eigen scope) ----
{
const gevallen = [
  ["voor de zomertijdwisseldag", "2026-03-28T22:59:59.999Z", "2026-03-27T23:00:00Z"],
  ["middernacht op de zomertijdwisseldag", "2026-03-28T23:00:00.000Z", "2026-03-28T23:00:00Z"],
  ["na middernacht op de zomertijdwisseldag", "2026-03-28T23:00:00.001Z", "2026-03-28T23:00:00Z"],
  ["vlak voor de zomertijdwissel", "2026-03-29T00:59:59.999Z", "2026-03-28T23:00:00Z"],
  ["bij de zomertijdwissel", "2026-03-29T01:00:00.000Z", "2026-03-28T23:00:00Z"],
  ["voor het einde van de zomertijdwisseldag", "2026-03-29T21:59:59.999Z", "2026-03-28T23:00:00Z"],
  ["middernacht na de zomertijdwisseldag", "2026-03-29T22:00:00.000Z", "2026-03-29T22:00:00Z"],
  ["na de zomertijdwisseldag", "2026-03-29T22:00:00.001Z", "2026-03-29T22:00:00Z"],
  ["voor de wintertijdwisseldag", "2026-10-24T21:59:59.999Z", "2026-10-23T22:00:00Z"],
  ["middernacht op de wintertijdwisseldag", "2026-10-24T22:00:00.000Z", "2026-10-24T22:00:00Z"],
  ["na middernacht op de wintertijdwisseldag", "2026-10-24T22:00:00.001Z", "2026-10-24T22:00:00Z"],
  ["vlak voor de wintertijdwissel", "2026-10-25T00:59:59.999Z", "2026-10-24T22:00:00Z"],
  ["bij de wintertijdwissel", "2026-10-25T01:00:00.000Z", "2026-10-24T22:00:00Z"],
  ["voor het einde van de wintertijdwisseldag", "2026-10-25T22:59:59.999Z", "2026-10-24T22:00:00Z"],
  ["middernacht na de wintertijdwisseldag", "2026-10-25T23:00:00.000Z", "2026-10-25T23:00:00Z"],
  ["na de wintertijdwisseldag", "2026-10-25T23:00:00.001Z", "2026-10-25T23:00:00Z"],
];

for (const [naam, tijd, begin] of gevallen) {
  assert.equal(midnight(Date.parse(tijd)), Date.parse(begin), naam);
  console.log("✓", naam);
}
}
