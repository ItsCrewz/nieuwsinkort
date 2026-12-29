import assert from "node:assert/strict";
import { bronSignaal, herindeel, isBuitenland } from "../src/regio";
import { showCat } from "../worker/src/showcat";

let n = 0;
const t = (naam: string, fn: () => void) => { fn(); n++; console.log("✓", naam); };
const bron = (href: string) => ({ href });

t("ongeldige en relatieve bron-URL's geven geen signaal", () => {
  for (const href of ["", "geen url", "/buitenland/bericht", "https://"]) {
    assert.equal(bronSignaal(bron(href)), null, href);
  }
});

t("alleen hele padsegmenten geven een bronsignaal", () => {
  for (const pad of ["nieuws/buitenlandbericht", "nieuws/wereldwijd", "nieuws/binnenlandse-zaken", "nieuws/sportief", "nieuws/wereld-politiek"]) {
    assert.equal(bronSignaal(bron(`https://voorbeeld.nl/${pad}`)), null, pad);
  }
  assert.equal(bronSignaal(bron("https://voorbeeld.nl/nieuws/WORLD/bericht")), "buiten");
  assert.equal(bronSignaal(bron("https://voorbeeld.nl/nieuws/politiek/bericht")), "binnen");
  assert.equal(bronSignaal(bron("https://voorbeeld.nl/nieuws/sport/bericht")), "neutraal");
  assert.equal(bronSignaal(bron("https://voorbeeld.nl/nieuws/bericht?sectie=buitenland#world")), null);
});

t("Nederlands anker in kop of samenvatting wint van buitenlandse signalen", () => {
  const bronnen = [bron("https://voorbeeld.nl/buitenland/1"), bron("https://voorbeeld.nl/world/2")];
  assert.equal(isBuitenland({ kop: "Nederland reageert op Trump", bronnen }), false);
  assert.equal(isBuitenland({ kop: "Trump reageert", ai: "Het kabinet spreekt hierover.", bronnen }), false);
});

t("bij evenveel buiten- en binnensignalen beslist het onderwerp", () => {
  const bronnen = [bron("https://voorbeeld.nl/world/1"), bron("https://voorbeeld.nl/binnenland/2")];
  assert.equal(isBuitenland({ kop: "Trump reageert", bronnen }), true);
  assert.equal(isBuitenland({ kop: "Trump reageert op het kabinet", bronnen }), false);
  assert.equal(isBuitenland({ kop: "Nieuwsbericht", bronnen: [...bronnen].reverse() }), false);
});

t("Wall Street en Binance vereisen een economiewoord zonder bronsignaal", () => {
  for (const naam of ["Wall Street", "Binance"]) {
    assert.equal(isBuitenland({ kop: `${naam} organiseert een filmavond` }), false, naam);
    assert.equal(isBuitenland({ kop: `${naam} meldt winst` }), true, naam);
    assert.equal(isBuitenland({ kop: `${naam} doet een melding`, ai: "De koers stijgt." }), true, naam);
  }
  assert.equal(isBuitenland({ kop: "De beurs meldt winst" }), false);
});

t("bronsignalen en Nederlands anker gaan voor de economieregel", () => {
  assert.equal(isBuitenland({ kop: "Binance meldt winst", bronnen: [bron("https://voorbeeld.nl/binnenland/1")] }), false);
  assert.equal(isBuitenland({ kop: "Wall Street meldt winst", bronnen: [bron("https://voorbeeld.nl/sport/1")] }), false);
  assert.equal(isBuitenland({ kop: "Nederland onderzoekt Binance en de koers" }), false);
  assert.equal(isBuitenland({ kop: "Binance organiseert filmavond", bronnen: [bron("https://voorbeeld.nl/world/1")] }), true);
});

t("België en Servië herkennen voor leestekens maar niet binnen een woord", () => {
  for (const land of ["België", "Servië"]) {
    for (const leesteken of [".", ",", ":", "!", "?", ")"]) {
      assert.equal(isBuitenland({ kop: `Nieuws uit ${land}${leesteken}` }), true, `${land}${leesteken}`);
    }
    assert.equal(isBuitenland({ kop: `Nieuws uit ${land}achtig` }), false, land);
  }
});

t("herindeel laat andere rubrieken en hun object ongemoeid", () => {
  for (const cat of ["tech", "haarlem", "sport", "buitenland"]) {
    const item = { cat, kop: "Trump meldt nieuws", bronnen: [bron("https://voorbeeld.nl/world/1")] };
    assert.equal(herindeel(item), item, cat);
    assert.equal(item.cat, cat);
  }
  const item = { cat: "nl", kop: "Trump meldt nieuws" };
  assert.equal(herindeel(item).cat, "buitenland");
  assert.equal(item.cat, "nl");
});

console.log(`\n${n} tests geslaagd`);

// ---- samengevoegd uit tests/rubriek-1469.test.ts (eigen scope) ----
{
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
}
