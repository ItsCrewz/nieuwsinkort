import assert from "node:assert/strict";
import { meetRubrieken } from "../src/rubriekmeting";

const beoordelingen = [
  { id: "a", rubriek: "sport", beoordelaar1: "sport", beoordelaar2: "sport" },
  { id: "b", rubriek: "nl", beoordelaar1: "sport", beoordelaar2: "sport" },
  { id: "c", rubriek: "nl", beoordelaar1: "nl", beoordelaar2: "sport" },
  { id: "d", rubriek: "nl", beoordelaar1: null, beoordelaar2: "nl" },
];
assert.deepEqual(meetRubrieken(beoordelingen), { totaal: 4, overeenstemming: 2, verschil: 1, onvolledig: 1, juist: 1, onjuist: 1, aandeelOvereenstemming: 2 / 3, aandeelJuist: 0.5, ondergrensJuist: 0.25, bovengrensJuist: 0.75 });
assert.deepEqual(meetRubrieken([]), { totaal: 0, overeenstemming: 0, verschil: 0, onvolledig: 0, juist: 0, onjuist: 0, aandeelOvereenstemming: null, aandeelJuist: null, ondergrensJuist: null, bovengrensJuist: null });
assert.throws(() => meetRubrieken([beoordelingen[0], beoordelingen[0]]));
assert.throws(() => meetRubrieken([{ ...beoordelingen[0], id: " " }]));
assert.throws(() => meetRubrieken([{ ...beoordelingen[0], beoordelaar1: "" }]));
assert.throws(() => meetRubrieken([{ ...beoordelingen[0], rubriek: null }]));
assert.throws(() => meetRubrieken([null]));
assert.throws(() => meetRubrieken({}));

// ---- samengevoegd uit tests/rubriekgrenzen.test.ts (eigen scope) ----
{
const rijen = [
  { id: "a", rubriek: "sport", beoordelaar1: "sport", beoordelaar2: "sport" },
  { id: "b", rubriek: "sport", beoordelaar1: "nieuws", beoordelaar2: "nieuws" },
  { id: "c", rubriek: "sport", beoordelaar1: "sport", beoordelaar2: "nieuws" },
  { id: "d", rubriek: "sport", beoordelaar1: null, beoordelaar2: null },
];
const gemengd = meetRubrieken(rijen);
assert.equal(gemengd.ondergrensJuist, 1 / 4);
assert.equal(gemengd.bovengrensJuist, 3 / 4);
assert.equal(meetRubrieken([]).ondergrensJuist, null);
assert.equal(meetRubrieken([]).bovengrensJuist, null);
assert.equal(meetRubrieken([rijen[0]]).ondergrensJuist, 1);
assert.equal(meetRubrieken([rijen[1]]).bovengrensJuist, 0);
assert.equal(meetRubrieken([rijen[2]]).ondergrensJuist, 0);
assert.equal(meetRubrieken([rijen[3]]).bovengrensJuist, 1);
assert.throws(() => meetRubrieken([rijen[0], rijen[0]]));
assert.throws(() => meetRubrieken([{ ...rijen[0], beoordelaar1: undefined }]));
}
