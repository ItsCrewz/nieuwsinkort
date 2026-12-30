import assert from "node:assert/strict";
import { meetRuis, meetRuisBestand } from "../src/ruis";

const nu = Date.parse("2026-12-03T10:00:00Z");
const ok = { geverifieerd: true, kop: "Kop", ai: "Kern", samenvatting: "Uitleg", t: nu - 1000, bronnen: [{ site: "NOS", href: "https://nos.nl/a" }] };
const items = [
  ok,
  { ...ok, kop: "Column: Mening", t: nu - 2000 },
  { ...ok, kop: "Gelijk", ai: " gelijk", samenvatting: "GELIJK", t: nu - 3000 },
  { ...ok, ruw: true, t: nu - 4000 },
  { ...ok, kop: "Partijpost: Stem woensdag", cat: "politiek", t: nu - 5000 },
  { ...ok, kop: "Column: Gisteren", t: nu - 30 * 3600e3 },
];
assert.deepEqual(meetRuis(items, nu), { totaal: 5, alleenLink: 0, ruw: 1, ongeverifieerd: 0, legeTekst: 0, politiek: 1, social: 0, column: 1, opinie: 0, promotie: 0, puzzel: 0, gelijkeTekst: 1, zonderBron: 0, ruis: 4, aandeel: 0.8 });
// Een bericht met meerdere kenmerken telt één keer in 'ruis'.
assert.equal(meetRuis([{ ...ok, ruw: true, cat: "politiek", kop: "Column: x" }], nu).ruis, 1);
// Negatieve gevallen: leeg, geen geldige items, onbekende aandeel.
assert.equal(meetRuis([], nu).aandeel, null);
assert.equal(meetRuis([null, 5, { kop: 1 }], nu).totaal, 0);
assert.equal(meetRuis([{ ...ok, kop: null }], nu).legeTekst, 1);
assert.equal(meetRuis([{ ...ok, t: nu + 5 * 3600e3 }], nu).totaal, 0);
assert.throws(() => meetRuis(items, NaN));
// Bestand: items-lijst is verplicht.
assert.equal(meetRuisBestand({ gegenereerd: "2026-12-03T10:00:00Z", items }, nu).ruis, 4);
assert.throws(() => meetRuisBestand({}, nu));
assert.throws(() => meetRuisBestand({ items: "fout" }, nu));
// Hoofdselectie bevat geen ruis, ook niet wanneer de feed die wel bevat.
assert.equal(meetRuisBestand({ items, hoofdselectie: { items: [ok] } }, nu).selectie.ruis, 0);
assert.equal(meetRuisBestand({ items, hoofdselectie: { items: [ok] } }, nu).selectie.totaal, 1);
assert.equal(meetRuisBestand({ items: [] }, nu).selectie.aandeel, null);

// Een opgeslagen respons volgt de productie-dagfilter en meet de opgeslagen selectie.
const gen = "2026-12-03T10:00:00Z";
const zonderT = { ...ok, t: undefined, tijd: "10:45", kop: "Column: zichtbaar" };
const { t: _t, ...zonderNumeriekeT } = zonderT;
const opgeslagen = [{ ...ok, kop: "Column: opgeslagen" }];
const respons = { gegenereerd: gen, items: [zonderNumeriekeT], hoofdselectie: { items: opgeslagen } };
assert.equal(meetRuisBestand(respons, nu).column, 1);
assert.equal(meetRuisBestand(respons, nu).selectie.column, 1);
assert.equal(meetRuisBestand({ ...respons, gegenereerd: "2026-12-02T10:00:00Z" }, nu).totaal, 0);
assert.equal(meetRuisBestand({ ...respons, items: [{ ...zonderNumeriekeT, tijd: "12:00" }, { ...zonderNumeriekeT, t: null }] }, nu).totaal, 0);
assert.equal(meetRuisBestand({ ...respons, hoofdselectie: undefined }, nu).selectie.aandeel, null);
assert.throws(() => meetRuisBestand(respons, NaN));
