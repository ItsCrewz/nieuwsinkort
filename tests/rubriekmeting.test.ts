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
