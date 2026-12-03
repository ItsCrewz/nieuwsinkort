import assert from "node:assert/strict";
import { meetRubrieken } from "../src/rubriekmeting";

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
