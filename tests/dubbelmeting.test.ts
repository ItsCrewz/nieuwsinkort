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
// De opgeslagen respons gebruikt dezelfde dagfilter als de productiefeed.
const gen = "2026-12-03T10:00:00Z";
const zonderT = (kop: string, tijd: string) => ({ kop, tijd });
const tijdItems = [zonderT(a.kop, "10:45"), zonderT(a.kop, "10:46")];
assert.deepEqual(meetDubbelsBestand({ gegenereerd: gen, items: tijdItems }, nu), {
  totaal: 2, groepen: 1, overbodig: 1, aandeel: 0.5,
  selectie: { totaal: 0, groepen: 0, overbodig: 0, aandeel: null },
});
assert.equal(meetDubbelsBestand({ gegenereerd: "2026-12-02T10:00:00Z", items: tijdItems }, nu).totaal, 0);
assert.equal(meetDubbelsBestand({ gegenereerd: gen, items: [zonderT(a.kop, "12:00"), zonderT(a.kop, "9:00"), { ...a, t: null }] }, nu).totaal, 0);
assert.throws(() => meetDubbelsBestand({}, nu));
assert.throws(() => meetDubbelsBestand({ items: "fout" }, nu));
assert.throws(() => meetDubbelsBestand({ gegenereerd: gen, items: [] }, NaN));

// Geldige selectieberichten: meet de opgeslagen selectie, ook als die afwijkt van de feed.
const geschikt = (item: typeof a) => ({ ...item, ai: "Een eigen samenvattende kop", samenvatting: "Een afzonderlijke toelichting op dit nieuws.", cat: "nl" });
const opgeslagen = [geschikt(a), geschikt(b), geschikt(c)];
const respons = { gegenereerd: gen, items: [geschikt(d)], hoofdselectie: { items: opgeslagen } };
assert.deepEqual(meetDubbelsBestand(respons, nu).selectie, { totaal: 3, groepen: 1, overbodig: 1, aandeel: 1 / 3 });
assert.deepEqual(meetDubbelsBestand({ ...respons, hoofdselectie: { items: [geschikt(c), geschikt(d)] } }, nu).selectie,
  { totaal: 2, groepen: 0, overbodig: 0, aandeel: 0 });
assert.equal(meetDubbelsBestand({ gegenereerd: gen, items: [] }, nu).selectie.aandeel, null);
