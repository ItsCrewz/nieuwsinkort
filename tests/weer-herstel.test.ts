// Opgeslagen AI-weertekst (#2612): afgebroken tekst wordt hersteld; onherstelbaar laat de KNMI-verwachting staan (geen lege tekst). Draai: npm test
import assert from "node:assert/strict";
import { opgeslagenWeer } from "../worker/src/run-uitleg";

const knmi = "Vandaag wisselend bewolkt met af en toe een bui. De wind is matig uit het zuidwesten.";
let n = 0;
const t = (naam: string, fn: () => void) => { fn(); n++; console.log("✓", naam); };

t("hele tekst blijft ongewijzigd", () => {
  const hele = "Het wordt vandaag wisselend bewolkt. Later volgen enkele buien in het noorden.";
  assert.equal(opgeslagenWeer(hele, knmi), hele);
});
t("afgebroken tekst valt terug op de laatste hele zin", () => {
  assert.equal(opgeslagenWeer("Het wordt vandaag wisselend bewolkt. Later volgen enkele buien in het no", knmi), "Het wordt vandaag wisselend bewolkt.");
});
t("onherstelbaar (geen hele zin) laat de KNMI-verwachting staan in plaats van lege tekst", () => {
  assert.equal(opgeslagenWeer("Het wordt vandaag wisselend bewolkt met later enkele bu", knmi), knmi);
  assert.equal(opgeslagenWeer("Het wordt vandaag wisselend", knmi), knmi);
});
t("lege of ontbrekende opgeslagen tekst laat de KNMI-verwachting staan", () => {
  assert.equal(opgeslagenWeer("", knmi), knmi);
  assert.equal(opgeslagenWeer(undefined, knmi), knmi);
  assert.equal(opgeslagenWeer("   ", knmi), knmi);
});
console.log(`${n} weer-herstel-tests ok`);
