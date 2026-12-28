// #2812: een expliciet gekozen "Nieuwste eerst" is geen standaardvolgorde: Home sorteert dan niet opnieuw op belang.
import assert from "node:assert/strict";
import { STANDAARD, aantalExtra, houdVolgorde, schoonFilters } from "../../src/filters";

const t = (naam: string, fn: () => void) => { fn(); console.log("✓", naam); };

t("standaard (geen keuze): Home sorteert op belang", () => {
  assert.equal(houdVolgorde(STANDAARD, ""), false);
  assert.equal(houdVolgorde(STANDAARD, "  "), false);
  assert.equal(aantalExtra(STANDAARD, true), 0);
});
t("expliciet Nieuwste eerst, Oudste eerst, Meeste bronnen en zoeken behouden de volgorde", () => {
  assert.equal(houdVolgorde({ ...STANDAARD, sort: "nieuw", sortGekozen: true }, ""), true);
  assert.equal(houdVolgorde({ ...STANDAARD, sort: "oud", sortGekozen: true }, ""), true);
  assert.equal(houdVolgorde({ ...STANDAARD, sort: "bronnen", sortGekozen: true }, ""), true);
  assert.equal(houdVolgorde(STANDAARD, "ajax"), true);
  assert.equal(aantalExtra({ ...STANDAARD, sortGekozen: true }, true), 1);
});
t("de expliciete keuze blijft bewaard; oude opslag zonder veld geldt als standaard", () => {
  const bewaard = schoonFilters(JSON.parse(JSON.stringify({ ...STANDAARD, sortGekozen: true })));
  assert.equal(bewaard.sortGekozen, true);
  assert.equal(schoonFilters({ sort: "nieuw" }).sortGekozen, false);
  assert.equal(JSON.stringify(schoonFilters(null)), JSON.stringify(STANDAARD));
});
