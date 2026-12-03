import assert from "node:assert/strict";
import { herindeel } from "../src/regio";
import { showCat } from "../worker/src/showcat";

for (const kop of ["Rode panda ontsnapt uit dierentuin in Ljubljana", "Estland stimuleert AI-gebruik om waarde van werk te verdubbelen", "Minimumloon kledingarbeiders in Bangladesh stijgt met 36 procent"]) {
  assert.equal(herindeel({ cat: "nl", kop }).cat, "buitenland", kop);
}
for (const kop of ["AEX houdt kleine winst vast terwijl Nasdaq fors daalt", "Dirigent Lahav Shani voert Mahler uit in Amsterdam"]) {
  assert.equal(herindeel({ cat: "buitenland", kop }).cat, "nl", kop);
}
for (const kop of ["Fans vermoeden Deadpool in nieuwe Avengers trailer", "Nieuwe Harry Potter-serie verschijnt op Eerste Kerstdag", "Nieuw seizoen The Masked Singer begint op 15 januari", "Total Touch geeft extra reünieconcert in Afas Live", "Gordon vindt nieuwe leden van de Toppers te jong", "Dolly Dots en Rob Trip zijn nu in hun prime", "Frida Boeke: serie Love Is Blind Habibi gebruikt clichés", "Muziekliefhebbers kunnen stemmen voor de Top 2000", "Reedijk bespreekt laatste trends bij RTL Boulevard"]) {
  assert.equal(showCat({ cat: "nl", items: [], kop }), "showbizz", kop);
}
for (const kop of ["Acteur waarschuwt voor hongersnood in Gaza", "Actrice vraagt aandacht voor vluchtelingen"]) {
  assert.equal(showCat({ cat: "buitenland", items: [{ cat: "nl", href: "" }], kop }), null, kop);
  assert.equal(showCat({ cat: "buitenland", items: [{ cat: "showbizz", href: "" }, { cat: "nl", href: "" }, { cat: "nl", href: "" }], kop }), "showbizz", kop);
}
assert.equal(showCat({ cat: "tech", items: [], kop: "Fans vermoeden Deadpool in nieuwe Avengers trailer" }), "showbizz");
assert.equal(showCat({ cat: "tech", items: [], kop: "Nieuwe AI-chip voor filmstudio's" }), null);
assert.equal(showCat({ cat: "nl", items: [], kop: "Acteur aangehouden na moord" }), null);
assert.equal(herindeel({ cat: "buitenland", kop: "Amsterdamse minister bezoekt rampgebied in Israël" }).cat, "buitenland");
assert.equal(herindeel({ cat: "nl", kop: "Nederland en Estland sluiten akkoord" }).cat, "nl");
console.log("✓ rubriekcorrecties #1469");
