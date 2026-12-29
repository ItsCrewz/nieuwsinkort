import assert from "node:assert/strict";
import { herindeel, isBuitenland } from "../../src/regio";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";
import { isPromotie, isPromotieItem } from "../../worker/src/puzzel";
import { sportCat } from "../../worker/src/sportcat";

// Echte kaarten uit de live-momentopname van 29-12-2026: een Nederlandse vermelding als achtergrond.
const live = [
  { kop: "Belgische banken halen apps en websites uit de lucht",
    ai: "De Belgische banken Degroof Petercam en Nagelmackers haalden dinsdag uit voorzorg hun systemen offline.",
    samenvatting: "Belgische vermogensbanken Degroof Petercam en Nagelmackers hebben hun apps en websites offline gehaald uit vrees voor cyberaanvallen. In Nederland gingen eerder de systemen van BNG Bank, NIBC en Ayvens Bank op slot door cyberincidenten.",
    bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/economie/6421235/ook-belgische-banken-offline-uit-vrees-voor-cyberaanvallen.html" }] },
  { kop: "Beleggers zijn niet overtuigd door plannen Tencent",
    ai: "Het Chinese techbedrijf Tencent wil alles met AI (Artificial Intelligence) doen.",
    samenvatting: "Tencent heeft grote plannen met AI. Beleggers zijn echter nog niet overtuigd. Dit heeft gevolgen voor het AEX-bedrijf Prosus.",
    bronnen: [{ site: "FD", href: "https://fd.nl/financiele-markten/1623544/alles-is-ai-first-bij-chinas-grootste-techbedrijf-maar-beleggers-zien-wat-anders" }] },
];
for (const item of live) {
  assert.equal(isBuitenland(item), true, item.kop);
  assert.equal(herindeel({ ...item, cat: "nl" }).cat, "buitenland", item.kop);
  assert.equal(corrigeerRubriek({ ...item, cat: "nl" }).cat, "buitenland", item.kop);
  assert.equal(corrigeerRubriek({ ...item, cat: "buitenland" }).cat, "buitenland", item.kop);
}

for (const kop of [
  "Download de nieuwe app van de brandweer voor noodmeldingen",
  "Meld je aan voor de nieuwsbrief van de burgemeester",
  "Installeer de gratis app van de veiligheidsregio",
]) {
  assert.equal(isPromotie(kop), false, kop);
  assert.equal(isPromotieItem({ kop, bronnen: [{ href: "https://www.nu.nl/binnenland/1/a.html", ft: kop }] }), false, kop);
}
for (const kop of [
  "Download onze nieuwe app voor noodmeldingen",
  "Download de nieuwe NOS app voor waarschuwingen",
  "Download de nieuwe app van NU.nl",
  "Meld je aan voor de nieuwsbrief",
]) assert.equal(isPromotie(kop), true, kop);

const href = "https://www.autoblog.nl/nieuws/bericht";
for (const kop of [
  "Politie zoekt getuigen van autodiefstal in Doetinchem",
  "Getuigen gezocht van autodiefstal in Doetinchem",
  "Politie houdt verdachte aan met gestolen Volvo in Arnhem",
]) {
  assert.equal(sportCat({ cat: "auto", kop, hrefs: [href] }), "nl", kop);
  assert.equal(corrigeerRubriek({ cat: "auto", kop, bronnen: [{ href, ft: kop }] }).cat, "nl", kop);
}
for (const kop of ["Politie test nieuwe elektrische auto's", "Dit zijn de meest gestolen auto's van Nederland", "Nieuwe Volvo krijgt vijf sterren na botsing in crashtest"]) {
  assert.equal(corrigeerRubriek({ cat: "auto", kop, bronnen: [{ href, ft: kop }] }).cat, "auto", kop);
}
