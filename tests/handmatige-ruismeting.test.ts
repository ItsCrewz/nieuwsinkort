import assert from "node:assert/strict";
import { meetAutomatischeSelectieruis, meetHandmatigeRuis } from "../src/handmatige-ruismeting";

const rijen = [
  { id: "a", column: true, social: false },
  { id: "b", column: true, social: true },
  { id: "c", column: false, social: false },
  { id: "d", column: null, social: false },
  { id: "e", column: false, social: null },
  { id: "f", column: true, social: null },
];
assert.deepEqual(meetHandmatigeRuis(rijen), { totaal: 6, volledig: 3, onvolledig: 3, column: 3, social: 1, metRuis: 3, zonderRuis: 1, aandeel: null, aandeelBereik: { minimum: 0.5, maximum: 5 / 6 } });
assert.deepEqual(meetHandmatigeRuis([{ id: "x", column: false, social: false }, { id: "y", column: true, social: true }]), { totaal: 2, volledig: 2, onvolledig: 0, column: 1, social: 1, metRuis: 1, zonderRuis: 1, aandeel: 0.5, aandeelBereik: { minimum: 0.5, maximum: 0.5 } });
assert.equal(meetHandmatigeRuis([]).aandeel, null);
assert.throws(() => meetHandmatigeRuis([rijen[0], { ...rijen[0], id: " a " }]));
assert.throws(() => meetHandmatigeRuis([{ id: " ", column: false, social: false }]));
assert.throws(() => meetHandmatigeRuis([{ id: "a", column: "nee", social: false }]));
assert.throws(() => meetHandmatigeRuis([{ id: "a", column: false }]));
assert.throws(() => meetHandmatigeRuis([null]));
assert.throws(() => meetHandmatigeRuis({}));
// Onvolledige beoordelingen geven eerlijke grenzen voor het aandeel.
assert.deepEqual(meetHandmatigeRuis(rijen).aandeelBereik, { minimum: 0.5, maximum: 5 / 6 });
assert.deepEqual(meetHandmatigeRuis([{ id: "x", column: true, social: null }]).aandeelBereik, { minimum: 1, maximum: 1 });
assert.deepEqual(meetHandmatigeRuis([{ id: "x", column: false, social: false }]).aandeelBereik, { minimum: 0, maximum: 0 });
assert.equal(meetHandmatigeRuis([]).aandeelBereik, null);

const kaart = { id: "x", kop: "Raad vergadert", ai: "De raad stemt vandaag.", samenvatting: "Het voorstel staat deze week op de agenda.", geverifieerd: true, bronnen: [{ site: "NOS", href: "https://nos.nl/a" }] };
const automatisch = meetAutomatischeSelectieruis({ hoofdselectie: { items: [
  kaart, { ...kaart, id: "y", kop: "Column: Mijn mening", ruw: true }, { ...kaart, id: "y", geverifieerd: false },
] } });
assert.deepEqual(automatisch, {
  methode: "automatisch", totaal: 2, dubbeleIds: 1, metRuis: 1, onbekend: 1, aandeelHerkend: 0.5,
  oordelen: [{ id: "x", redenen: [], ruis: null }, { id: "y", redenen: ["ruw", "column", "ongeverifieerd"], ruis: true }],
});
assert.equal(meetAutomatischeSelectieruis({ hoofdselectie: { items: [] } }).aandeelHerkend, null);
assert.throws(() => meetAutomatischeSelectieruis({}));
assert.throws(() => meetAutomatischeSelectieruis({ hoofdselectie: { items: [{ kop: "Kop" }] } }));
