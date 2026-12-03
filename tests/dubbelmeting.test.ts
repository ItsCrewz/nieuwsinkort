import assert from "node:assert/strict";
import { meetDubbels, meetDubbelsBestand } from "../src/dubbelmeting";

const nu = Date.parse("2026-12-03T10:00:00Z");
const it = (kop: string, min: number, extra = {}) => ({ kop, t: nu - min * 60e3, bronnen: [{ site: "NOS", href: "https://nos.nl/" + min }], ...extra });
const a = it("Wilhelminatoren in Haarlem wordt gesloopt na constructiefout", 5);
const b = it("Wilhelminatoren in Haarlem wordt gesloopt na constructiefout bij onderzoek", 9);
const c = it("Hackers leggen reserveringssystemen restaurants plat", 20);
const d = it("Kabinet presenteert nieuwe begroting voor volgend jaar", 30);
assert.deepEqual(meetDubbels([a, b, c, d], nu), { totaal: 4, groepen: 1, overbodig: 1, aandeel: 0.25 });
// Drie kopieën van één gebeurtenis: twee overbodig, één groep.
const e = it("Wilhelminatoren Haarlem wordt gesloopt na constructiefout, meldt NOS", 12);
assert.deepEqual(meetDubbels([a, b, e], nu), { totaal: 3, groepen: 1, overbodig: 2, aandeel: 2 / 3 });
// Negatief: verschillende berichten, gelijke losse woorden, kort en leeg.
assert.equal(meetDubbels([c, d], nu).overbodig, 0);
assert.equal(meetDubbels([it("Ajax wint", 1), it("Ajax verliest", 2)], nu).overbodig, 0);
assert.equal(meetDubbels([], nu).aandeel, null);
assert.equal(meetDubbels([null, 5, { kop: 1 }] as any, nu).totaal, 0);
// Gisteren en toekomst tellen niet mee, ook niet als de kop gelijk is.
assert.equal(meetDubbels([a, it(a.kop, 30 * 60)], nu).overbodig, 0);
assert.equal(meetDubbels([a, { ...a, t: nu + 5 * 3600e3 }], nu).totaal, 1);
// Ongeldig meettijdstip.
assert.throws(() => meetDubbels([a], NaN));
// Bestand: items-lijst verplicht; selectie wordt apart geteld.
assert.equal(meetDubbelsBestand({ items: [a, b, c] }, nu).overbodig, 1);
assert.throws(() => meetDubbelsBestand({}, nu));
assert.throws(() => meetDubbelsBestand({ items: "fout" }, nu));
const sel = meetDubbelsBestand({ items: [a, b, c, d] }, nu).selectie;
assert.ok(sel.totaal <= 4 && sel.overbodig === 0);
assert.equal(meetDubbelsBestand({ items: [] }, nu).selectie.aandeel, null);
