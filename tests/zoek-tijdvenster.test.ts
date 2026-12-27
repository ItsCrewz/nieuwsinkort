import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { filterZoekTijd, valideerZoekTijd } from "../src/zoek-tijdvenster";
import ZoekExtra from "../src/zoek-extra";
import { zoekItems } from "../src/zoek";
import { filterNieuws, STANDAARD, type Filters } from "../src/filters";
import type { Cat, Item } from "../src/types";
import { markeerDelen, normaliseer } from "../src/zoek";
import { zoeksuggesties } from "../src/zoek";
import { createRef } from "react";
import { rangschikKoptreffers } from "../src/zoek";
import { ZoekFormulier } from "../src/zoekbalk";
import { zelfdeZoekselectie, type Zoekselectie } from "../src/zoek";
import { leesZoekterm, schrijfZoekterm } from "../src/zoek";

// Vaste klok: geen echte tijd, geen netwerk.
const nu = Date.parse("2026-12-03T12:00:00Z");
const maak = (kop: string, tijd: string | null, cat: Cat = "nl", extra: Partial<Item> = {}) => ({ cat, kop, tijd: "", ...(tijd ? { t: Date.parse(`2026-12-03T${tijd}:00Z`) } : {}), ...extra } as Item);
const items = [maak("verkiezing vroeg", "09:59"), maak("verkiezing begin", "10:00"), maak("verkiezing einde", "11:00", "sport"), maak("verkiezing laat", "11:01"), maak("verkiezing zonder tijd", null)];
const begin = "2026-12-03T10:00:00Z", einde = "2026-12-03T11:00:00Z";
const koppen = (l: Item[]) => l.map((i) => i.kop);

// Randen, lege uitkomst, ongeldige/omgekeerde invoer.
assert.equal(filterZoekTijd(items, "", "", nu, nu), items);
assert.deepEqual(koppen(filterZoekTijd(items, begin, einde, nu, nu)), ["verkiezing begin", "verkiezing einde"]);
assert.deepEqual(filterZoekTijd(items, "2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", nu, nu), []);
assert.equal(valideerZoekTijd("ongeldig", einde), "ongeldig");
assert.equal(valideerZoekTijd(einde, begin), "omgekeerd");
assert.equal(valideerZoekTijd(begin, einde), "");
assert.equal(valideerZoekTijd("", ""), "");
assert.equal(filterZoekTijd(items, einde, begin, nu, nu), items);
assert.equal(filterZoekTijd(items, "ongeldig", "", nu, nu), items);
// Eén grens is genoeg.
assert.deepEqual(koppen(filterZoekTijd(items, begin, "", nu, nu)), ["verkiezing begin", "verkiezing einde", "verkiezing laat"]);
assert.deepEqual(koppen(filterZoekTijd(items, "", begin, nu, nu)), ["verkiezing vroeg", "verkiezing begin"]);

// Items zonder betrouwbare tijd vallen bij een geldig venster weg; zonder venster blijven ze staan.
const zonder = items[4];
assert.ok(!filterZoekTijd(items, "2000-01-01T00:00:00Z", "2100-01-01T00:00:00Z", nu, nu).includes(zonder));
assert.ok(filterZoekTijd(items, "", "", nu, nu).includes(zonder));
const onbetrouwbaar = [maak("t nul", null, "nl", { t: 0 }), maak("t negatief", null, "nl", { t: -5 }), maak("t NaN", null, "nl", { t: NaN }), maak("t ver in de toekomst", null, "nl", { t: nu + 7 * 864e5 }), maak("onmogelijke kloktijd", null, "nl", { tijd: "25:99" })];
assert.deepEqual(filterZoekTijd(onbetrouwbaar, "2000-01-01T00:00:00Z", "2100-01-01T00:00:00Z", nu, nu), []);
// HH:MM-terugval: 11:30 Amsterdam (10:30Z) bij gegenereerd 12:00Z.
const terugval = maak("terugval", null, "nl", { tijd: "11:30" });
assert.deepEqual(koppen(filterZoekTijd([terugval, zonder], begin, einde, nu, nu)), ["terugval"]);

// Combineren met zoekterm, categorie en aantallen.
const metZoek = (l: Item[]) => zoekItems(l, "verkiezing", "alle", false, false);
assert.equal(metZoek(items).length, 5);
assert.deepEqual(koppen(metZoek(filterZoekTijd(items, begin, einde, nu, nu))), ["verkiezing begin", "verkiezing einde"]);
assert.deepEqual(koppen(metZoek(filterZoekTijd(items.filter((i) => i.cat === "sport"), begin, einde, nu, nu))), ["verkiezing einde"]);
assert.equal(metZoek(filterZoekTijd(items, begin, einde, nu, nu)).length, 2);
assert.equal(zoekItems(filterZoekTijd(items, begin, einde, nu, nu), "begin", "alle", false, false).length, 1);
assert.equal(zoekItems(filterZoekTijd(items, begin, einde, nu, nu), "vroeg", "alle", false, false).length, 0);

// Wissen herstelt de eerdere resultaten: een leeg venster geeft dezelfde lijst terug als zonder venster.
const gefilterd = filterZoekTijd(items, begin, einde, nu, nu);
assert.notEqual(gefilterd.length, items.length);
assert.deepEqual(koppen(metZoek(filterZoekTijd(items, "", "", nu, nu))), koppen(metZoek(items)));

// Bediening: native, benoemde bedieningselementen in logische volgorde; foutmelding in een statusregio.
const veld = (b: string, e: string) => renderToStaticMarkup(createElement(ZoekExtra, { query: "x", aantal: 0, reset: "", tijdvenster: { begin: b, einde: e, wijzig: () => {} } }));
const html = veld("", "");
assert.match(html, /<fieldset[^>]*><legend>Publicatietijd begrenzen<\/legend>/);
assert.match(html, /<label>Vanaf <input type="datetime-local"[^>]*aria-describedby="zoek-tijd-hulp"/);
assert.match(html, /<label>Tot en met <input type="datetime-local"/);
assert.ok(html.indexOf("Vanaf") < html.indexOf("Tot en met") && html.indexOf("Tot en met") < html.indexOf("Wis tijdvenster"));
assert.match(html, /<button type="button"[^>]*>Wis tijdvenster<\/button>/);
assert.match(html, /id="zoek-tijd-hulp"/);
assert.doesNotMatch(html, /tabindex|aria-invalid/);
assert.match(html, /<span role="status" aria-live="polite"><\/span>/);
assert.match(veld("2026-12-03T11:00", "2026-12-03T10:00"), /aria-invalid="true"[\s\S]*<span role="status" aria-live="polite">De begintijd moet vóór of gelijk aan de eindtijd zijn\.<\/span>/);
assert.match(veld("ongeldig", ""), /<span role="status" aria-live="polite">Vul een geldige begin- en eindtijd in\.<\/span>/);
assert.match(veld("2026-12-03T10:00", "2026-12-03T11:00"), /<span role="status" aria-live="polite"><\/span>/);
assert.doesNotMatch(renderToStaticMarkup(createElement(ZoekExtra, { query: "x", aantal: 0, reset: "" })), /fieldset/);

// ---- samengevoegd uit tests/regressie/1203-onzichtbare-tekens.test.ts (eigen scope) ----
{
const gewoon = { cat: "nl", kop: "Brand in Amsterdam vandaag" } as Item;
const verborgen = { cat: "nl", kop: "Brand in Amster​dam en Rot­terdam" } as Item;
// Beide richtingen: onzichtbaar teken in de term of in de tekst.
for (const term of ["Amsterdam", "Amster​dam", "Amster­dam", "Am⁠ster﻿dam", "Amster‌dam"]) {
  assert.deepEqual(zoekItems([gewoon, verborgen], term), [gewoon, verborgen], JSON.stringify(term));
}
assert.deepEqual(zoekItems([verborgen], "rotterdam"), [verborgen]);
// Echte spaties blijven woordgrenzen.
assert.deepEqual(zoekItems([gewoon, verborgen], "Amster dam"), []);
assert.deepEqual(zoekItems([gewoon, verborgen], "Amster dam"), []);
assert.deepEqual(zoekItems([gewoon, verborgen], "brand vandaag"), [gewoon]);
// Uitsluit- en aanhalingsterm.
assert.deepEqual(zoekItems([gewoon, verborgen], "brand -Amster​dam"), []);
assert.deepEqual(zoekItems([gewoon, verborgen], "\"brand in Amster​dam\""), [gewoon, verborgen]);
assert.equal(normaliseer("Amster​dam"), "amsterdam");
assert.equal(normaliseer("Amster dam"), "amster dam");
assert.deepEqual(markeerDelen("Amster​dam nu", "amsterdam"), [{ tekst: "Amster​dam", markeer: true }, { tekst: " nu", markeer: false }]);
}

// ---- samengevoegd uit tests/regressie/1221-zoeken-zonder-spaties.test.ts (eigen scope) ----
{
const item = (kop: string) => ({ kop, cat: "nl" }) as Item;
const vindt = (kop: string, q: string) => zoekItems([item(kop)], q).length === 1;

assert.ok(vindt("東京都で地震", "東京"));
assert.ok(vindt("大東京都", "東京"));
assert.ok(vindt("私は東京都へ", "東京"));
assert.ok(vindt("中国北京市发布消息", "北京"));
assert.ok(!vindt("大阪府で地震", "東京"));
assert.ok(vindt("katten in huis", "kat"));
assert.ok(!vindt("politiek nieuws", "kat"));
assert.ok(!vindt("Nederlandse politiek", "kat"));
assert.ok(!vindt("kopen 20240", "2024"));
const delen = markeerDelen("私は東京都へ", "東京");
assert.deepEqual(delen, [{ tekst: "私は", markeer: false }, { tekst: "東京", markeer: true }, { tekst: "都へ", markeer: false }]);
const t0 = Date.now();
zoekItems([item("東京都".repeat(5000))], "東".repeat(10000));
assert.ok(Date.now() - t0 < 1000);
}

// ---- samengevoegd uit tests/regressie/1230-arabische-cijfers.test.ts (eigen scope) ----
{
const west = { cat: "nl", kop: "Verkiezingen 2026" } as Item;
const arabisch = { cat: "nl", kop: "Verkiezingen ٢٠٢٦" } as Item;
const perzisch = { cat: "nl", kop: "Verkiezingen ۲۰۲۶" } as Item;
const gemengd = { cat: "nl", kop: "Verkiezingen ٢0٢٦" } as Item;
const ander = { cat: "nl", kop: "Verkiezingen 20260 en 202" } as Item;
const alle = [west, arabisch, perzisch, gemengd, ander];

for (const term of ["2026", "٢٠٢٦", "۲۰۲۶", "٢0٢٦"]) {
  assert.deepEqual(zoekItems(alle, term), [west, arabisch, perzisch, gemengd], term);
}
assert.deepEqual(zoekItems(alle, "202"), [ander]);
assert.deepEqual(zoekItems(alle, "20260"), [ander]);
assert.equal(normaliseer("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹"), "0123456789 0123456789");
assert.deepEqual(markeerDelen(arabisch.kop, "2026"), [
  { tekst: "Verkiezingen ", markeer: false }, { tekst: "٢٠٢٦", markeer: true },
]);
}

// ---- samengevoegd uit tests/regressie/1285-zoeksuggesties.test.ts (eigen scope) ----
{
const zichtbaar = [{ kop: "Verkiezingen in Nederland", cat: "nl" }, { kop: "Verkeer in Haarlem", cat: "nl" }] as Item[];
const verborgen = { kop: "Verkiezingen in Frankrijk", cat: "buitenland" } as Item;
assert.deepEqual(zoekItems(zichtbaar, "verkiezngen nederland"), []);
assert.deepEqual(zoeksuggesties(zichtbaar, "verkiezngen nederland"), ["Verkiezingen nederland"]);
assert.deepEqual(zoeksuggesties(zichtbaar, "verkiezingen frankrjik"), []);
assert.deepEqual(zoeksuggesties([...zichtbaar, verborgen], "verkiezingen frankrjik"), ["verkiezingen Frankrijk"]);
assert.deepEqual(zoeksuggesties(zichtbaar, "verk"), []);
assert.deepEqual(zoeksuggesties(zichtbaar, "verkiezngen -nederland"), []);
assert.deepEqual(zoeksuggesties(zichtbaar, "x".repeat(10000)), []);
assert.ok(zoeksuggesties(Array.from({ length: 20 }, (_, i) => ({ kop: `Verkiezinge${String.fromCharCode(97 + i)}` } as Item)), "verkiezingen").length <= 3);

// Korte termen mogen ook bij veel koppen geen koppen verwerken.
const veelItems = Array.from({ length: 1000 }, () => ({ get kop(): string { throw new Error("Kop onnodig gelezen"); } } as Item));
assert.deepEqual(zoeksuggesties(veelItems, "verk"), []);
}

// ---- samengevoegd uit tests/regressie/1289-zoeken-of.test.ts (eigen scope) ----
{
const ajax = { cat: "nl", kop: "Ajax wint", ai: "Een wedstrijd" } as Item;
const psv = { cat: "sport", kop: "PSV wint", ai: "Ajax kijkt toe" } as Item;
const items = [ajax, psv];
assert.deepEqual(zoekItems(items, "ajax psv"), [psv]);
assert.deepEqual(zoekItems(items, "ajax psv", "of"), items);
assert.deepEqual(zoekItems(items, "ajax psv -wedstrijd", "of"), [psv]);
assert.deepEqual(zoekItems(items, '"ajax wint" onbekend', "of"), [ajax]);
assert.deepEqual(zoekItems(items, "-wedstrijd", "of"), [psv]);
assert.equal(zoekItems(items, "", "of"), items);
assert.deepEqual(zoekItems(items, "!".repeat(10000), "of"), []);
assert.deepEqual(rangschikKoptreffers([ajax, psv], "psv onbekend", "of"), [psv, ajax]);
const html = renderToStaticMarkup(createElement(ZoekFormulier, { query: "ajax psv", onChange: () => {}, sluit: () => {}, invoer: createRef<HTMLInputElement>(), modus: "of", aantal: 2 }));
assert.match(html, /type="checkbox" checked=""/);
assert.match(html, /Vind één van de zoektermen \(OF\)/);
assert.match(html, /2 resultaten · één van de zoektermen \(OF\)/);
}

// ---- samengevoegd uit tests/regressie/1409-negatieve-getallen.test.ts (eigen scope) ----
{
// #1409: een minteken direct voor een getal blijft behouden, zodat -5 niet gelijk is aan 5.
const k = (kop: string) => ({ cat: "nl", kop }) as Item;
const vindt = (kop: string, q: string) => zoekItems([k(kop)], q).length === 1;

assert.equal(normaliseer("-5"), "-5");
assert.equal(normaliseer("−5"), "-5");
assert.equal(normaliseer("-2,5 en +3"), "-2.5 en 3");
assert.equal(normaliseer("corona-5 en 2024-5"), "corona 5 en 2024 5");
assert.ok(vindt("Het wordt -5 graden", "-5") && vindt("Het wordt (-5) graden", "-5"));
assert.ok(!vindt("Het wordt 5 graden", "-5") && !vindt("Het wordt +5 graden", "-5"));
assert.ok(vindt("Het wordt 5 graden", "5") && vindt("Het wordt +5 graden", "5"));
assert.ok(!vindt("Het wordt -50 graden", "-5") && !vindt("Het wordt -5 graden", "-50"));
// Unicode-minteken in tekst en zoekterm
assert.ok(vindt("Het wordt −5 graden", "-5") && vindt("Het wordt -5 graden", "−5"));
// Decimalen
assert.ok(vindt("Daling van -2,5 procent", "-2.5") && vindt("Daling van -2.5 procent", "-2,5") && !vindt("Daling van 2,5 procent", "-2,5"));
// Koppeltekens in woorden en bereiken zijn geen negatieve getallen
assert.ok(vindt("Corona-5 maatregelen", "corona-5") && !vindt("Corona-5 maatregelen", "-5"));
assert.ok(!vindt("Periode 2024-5", "-5") && !vindt("Tussen 5-10 graden", "-10"));
assert.ok(vindt("Corona-maatregelen", "coronamaatregelen") && vindt("Reis naar de V-S", "v-s"));
// Uitsluiten blijft met een woord werken
assert.ok(!vindt("Het wordt -5 graden", "-graden") && vindt("Het wordt -5 graden", "-doden"));
// Markeren
const gemarkeerd = (t: string, q: string) => markeerDelen(t, q).filter((x) => x.markeer).map((x) => x.tekst).join("|");
assert.equal(gemarkeerd("Het wordt -5 graden", "-5"), "-5");
assert.equal(gemarkeerd("Het wordt −5 graden", "-5"), "−5");
assert.equal(gemarkeerd("Het wordt -5 graden", "5"), "");
assert.equal(gemarkeerd("Het wordt 5 graden", "-5"), "");
assert.equal(gemarkeerd("Het wordt -50 graden", "-5"), "");
assert.equal(gemarkeerd("Corona-5", "5"), "5");
}

// ---- samengevoegd uit tests/regressie/788-decimale-zoekterm.test.ts (eigen scope) ----
{
// Het voorbeeld uit de melding: losse aantallen zijn geen decimaal getal.
const los = { cat: "nl", kop: "2 auto's en 5 fietsen" } as Item;
const komma = { cat: "nl", kop: "Café verkoopt 2,5 miljoen kopjes" } as Item;
const punt = { cat: "nl", kop: "Café groeit", ai: "De omzet stijgt met 2.5 procent." } as Item;
const langer = { cat: "nl", kop: "Café groeit 2,50 procent" } as Item;
const items = [los, komma, punt, langer];

assert.equal(normaliseer("Café 2,5 en 2.5"), "cafe 2.5 en 2.5");
for (const term of ["2,5", "2.5", "CAFÉ 2,5", "cafe 2.5"]) {
  assert.deepEqual(zoekItems(items, term), [komma, punt], term);
}
assert.deepEqual(zoekItems(items, "2 5"), [los]);
assert.deepEqual(zoekItems(items, "2 auto"), [los]);
assert.deepEqual(zoekItems(items, "cafe groei"), [punt, langer]);
assert.deepEqual(markeerDelen("Café: 2,5", "cafe 2.5"), [
  { tekst: "Café", markeer: true }, { tekst: ": ", markeer: false }, { tekst: "2,5", markeer: true },
]);

const duizend = { cat: "nl", kop: "Café kost 2.500 euro" } as Item;
const datum = { cat: "nl", kop: "Datum 12.11.2026" } as Item;
const versie = { cat: "nl", kop: "iOS 17.4 verschijnt" } as Item;
for (const term of ["500", "2 500"]) assert.deepEqual(zoekItems([duizend], term), [duizend]);
assert.deepEqual(zoekItems([datum], "12 11 2026"), [datum]);
for (const term of ["17", "17.4", "17,4"]) assert.deepEqual(zoekItems([versie], term), [versie]);
assert.deepEqual(markeerDelen(versie.kop!, "17"), [{ tekst: "iOS ", markeer: false }, { tekst: "17", markeer: true }, { tekst: ".4 verschijnt", markeer: false }]);
assert.deepEqual(markeerDelen(versie.kop!, "17,4"), [{ tekst: "iOS ", markeer: false }, { tekst: "17.4", markeer: true }, { tekst: " verschijnt", markeer: false }]);
// Een punt met drie cijfers wordt als duizendtalscheiding gelezen (#1215: 2.500 is het getal 2500, geen losse 2 en 500).
assert.deepEqual(zoekItems([{ cat: "nl", kop: "2 auto's en 500 fietsen" } as Item], "2.500").length, 0);
assert.deepEqual(zoekItems([duizend], "2.500").length, 1);
assert.deepEqual(markeerDelen("Café: 2,5", "5"), [{ tekst: "Café: 2,5", markeer: false }]);
}

// ---- samengevoegd uit tests/regressie/867-volledige-breedte.test.ts (eigen scope) ----
{
const gewoon = { cat: "nl", kop: "AI in café 2024" } as Item;
const breed = { cat: "nl", kop: "ＡＩ in café ２０２４" } as Item;
const midden = { cat: "nl", kop: "Trainingskamp 2024" } as Item;

for (const term of ["AI cafe 2024", "ＡＩ cafe ２０２４", "ＡＩ CAFÉ 2024"]) {
  assert.deepEqual(zoekItems([gewoon, breed, midden], term), [gewoon, breed]);
}
assert.deepEqual(zoekItems([midden], "ＡＩ"), []);
assert.equal(normaliseer("ＡＩ ２０２４ ①"), "ai 2024 ①");
assert.deepEqual(markeerDelen(breed.kop, "AI 2024"), [
  { tekst: "ＡＩ", markeer: true }, { tekst: " in café ", markeer: false }, { tekst: "２０２４", markeer: true },
]);
assert.deepEqual(markeerDelen(gewoon.kop, "ＡＩ"), [
  { tekst: "AI", markeer: true }, { tekst: " in café 2024", markeer: false },
]);
}

// ---- samengevoegd uit tests/regressie/952-griekse-sigma.test.ts (eigen scope) ----
{
const naam = { cat: "nl", kop: "Σωκράτης in Athene" } as Item;
const midden = { cat: "nl", kop: "Σωκράτησ in Athene" } as Item;
const items = [naam, midden];
for (const term of ["Σωκράτης", "σωκράτησ", "ΣΩΚΡΆΤΗΣ", "athene σωκράτησ", "ΣΩΚΡΆΤΗΣ ATHENE"]) {
  assert.deepEqual(zoekItems(items, term), items, term);
}
assert.deepEqual(zoekItems(items, "κράτης"), []);
assert.deepEqual(zoekItems(items, "σωκράτησ rotterdam"), []);
assert.deepEqual(markeerDelen("σος", "σοσ"), [{ tekst: "σος", markeer: true }]);
}

// ---- samengevoegd uit tests/regressie/ligaturen-1132.test.ts (eigen scope) ----
{
const lig = { cat: "nl", kop: "Het ﬁle en de ﬂuit in het oﬃce" } as Item;
const gewoon = { cat: "nl", kop: "Het file en de fluit in het office" } as Item;
// Beide richtingen: gewone term vindt ligatuur, ligatuurterm vindt gewone tekst.
for (const term of ["file", "fluit", "office", "ﬁle", "ﬂuit", "oﬃce", "ﬁle fluit", "FILE"]) {
  assert.deepEqual(zoekItems([lig, gewoon], term), [lig, gewoon], term);
}
// Woordbegin blijft gelden en een ander woord past niet.
for (const term of ["ile", "fire", "ﬁre", "ﬁle brand"]) assert.deepEqual(zoekItems([lig, gewoon], term), [], term);
assert.deepEqual(markeerDelen("ﬁle", "file"), [{ tekst: "ﬁle", markeer: true }]);
assert.deepEqual(markeerDelen("file", "ﬁle"), [{ tekst: "file", markeer: true }]);
assert.deepEqual(markeerDelen("De ﬁle", "fi"), [{ tekst: "De ", markeer: false }, { tekst: "ﬁ", markeer: true }, { tekst: "le", markeer: false }]);
// Ligatuur telt als twee letters voor de koppeltekenregel: "ﬁ-le" is net zo gekoppeld als "fi-le".
const kopLig = { cat: "nl", kop: "Het ﬁ-le en oﬃ-ce" } as Item;
const kopGewoon = { cat: "nl", kop: "Het fi-le en offi-ce" } as Item;
for (const term of ["file", "ﬁle", "office", "oﬃce"]) assert.deepEqual(zoekItems([kopLig, kopGewoon], term), [kopLig, kopGewoon], term);
assert.deepEqual(zoekItems([kopLig, kopGewoon], "ile"), []);
}

// ---- samengevoegd uit tests/regressie/zoek-koppen.test.ts (eigen scope) ----
{
const kop = { cat: "nl", kop: "Café opent na verbouwing", ai: "Nieuws uit de stad" } as Item;
const tekst = { cat: "nl", kop: "Nieuws uit de stad", ai: "Een café opent", bronnen: [{ site: "Cafénieuws" }] } as Item;
assert.deepEqual(zoekItems([kop, tekst], "cafe"), [kop, tekst]);
assert.deepEqual(zoekItems([kop, tekst], "cafe", true), [kop]);
assert.deepEqual(zoekItems([kop, tekst], "cafe -verbouwing", true), []);
assert.deepEqual(zoekItems([kop, tekst], "", true), [kop, tekst]);
const suggestie = { kop: "Verkiezingen", ai: "Nieuws uit Nederland" } as Item;
assert.deepEqual(zoeksuggesties([suggestie], "verkiezngen nederland"), ["Verkiezingen nederland"]);
assert.deepEqual(zoeksuggesties([suggestie], "verkiezngen nederland", true), []);

assert.deepEqual(zoekItems([kop, tekst], "cafe onbekend", "of", true), [kop]);
assert.deepEqual(zoekItems([kop, tekst], "cafe onbekend -verbouwing", "of", true), []);
assert.deepEqual(zoeksuggesties([suggestie], "verkiezngen onbekend", true, "of"), ["Verkiezingen onbekend"]);
}

// ---- samengevoegd uit tests/regressie/zoeken-alle-rubrieken-1009.test.ts (eigen scope) ----
{
const binnen = { cat: "nl", kop: "Nieuws over verkeer" } as Item;
const buiten = { cat: "sport", kop: "Sport en verkeer" } as Item;
const selectie: Zoekselectie = { term: "sport", rubriek: "nl", filters: {}, bronnen: new Set() };
const resultaten = (actie: Zoekselectie | null, huidig: Zoekselectie) =>
  zoekItems(zelfdeZoekselectie(actie, huidig) ? [binnen, buiten] : [binnen], huidig.term);

assert.deepEqual(resultaten(null, selectie), []);
assert.deepEqual(resultaten(selectie, selectie), [buiten]);
assert.deepEqual(resultaten(null, selectie), []); // herstel van de eerdere selectie
assert.deepEqual(resultaten(selectie, { ...selectie, term: "verkeer" }), [binnen]);
assert.deepEqual(resultaten(selectie, { ...selectie, filters: {} }), []);
assert.deepEqual(resultaten(selectie, { ...selectie, bronnen: new Set() }), []);
assert.deepEqual(resultaten(selectie, { ...selectie, rubriek: "sport" }), []);
}

// ---- samengevoegd uit tests/regressie/zoeken-ampersand-1209.test.ts (eigen scope) ----
{
const it = (kop: string) => ({ kop, cat: "nl" }) as unknown as Item;
const vind = (kopppen: string[], q: string) => zoekItems(kopppen.map(it), q).map((i) => i.kop);

// Met en zonder ampersand vinden elkaar.
for (const [tekst, ...zoek] of [["AT&T verhoogt prijzen", "ATT", "AT&T", "at&t", "att"], ["H&M opent winkel", "HM", "H&M"], ["R&D budget stijgt", "RD", "R&D"], ["Q&A over de begroting", "QA", "Q&A"], ["ATT bericht", "AT&T"]]) {
  for (const q of zoek) assert.deepEqual(vind([tekst], q), [tekst], `${q} → ${tekst}`);
}
// Gewone woordgrenzen blijven gelden en uitsluiten werkt.
assert.deepEqual(vind(["AT&T verhoogt prijzen"], "at t"), ["AT&T verhoogt prijzen"]);
assert.deepEqual(vind(["De at een t-shirt"], "AT&T"), []);
assert.deepEqual(vind(["Natte voeten"], "ATT"), []);
assert.deepEqual(vind(["AT&T nieuws", "Ander nieuws"], "nieuws -at&t"), ["Ander nieuws"]);
// Geen samenvoeging bij spaties of lange delen.
assert.deepEqual(vind(["Rock & Roll festival"], "RockRoll"), []);
assert.deepEqual(vind(["Tom&Jerry film"], "TomJerry"), []);
assert.deepEqual(vind(["Nieuws & Co"], "NieuwsCo"), []);
// Bestaand gedrag voor programmeertalen en woordgroepen.
assert.deepEqual(vind(["C++ en C# worden populair"], "c++"), ["C++ en C# worden populair"]);
assert.deepEqual(vind(["C# nieuws", "C nieuws"], "c#"), ["C# nieuws"]);
assert.deepEqual(vind(["De rode fiets"], "\"rode fiets\""), ["De rode fiets"]);
// Markeren.
assert.deepEqual(markeerDelen("Bel AT&T nu", "AT&T").filter((d) => d.markeer).map((d) => d.tekst), ["AT&T"]);
assert.deepEqual(markeerDelen("Bel ATT nu", "AT&T").filter((d) => d.markeer).map((d) => d.tekst), ["ATT"]);
}

// ---- samengevoegd uit tests/regressie/zoeken-ss-1439.test.ts (eigen scope) ----
{
const gemarkeerd = (tekst: string, q: string) => markeerDelen(tekst, q).filter((d) => d.markeer).map((d) => d.tekst);

assert.deepEqual(gemarkeerd("Straße in Wien", "strasse"), ["Straße"]);
assert.deepEqual(gemarkeerd("Strasse in Wien", "Straße"), ["Strasse"]);
assert.deepEqual(gemarkeerd("Strasse in Wien", "STRAẞE"), ["Strasse"]);
// Woordbegin blijft gelden: geen treffer midden in een woord.
assert.deepEqual(gemarkeerd("Hauptstraße", "strasse"), []);
assert.ok(gemarkeerd("Straße", "stras").length === 1);
// Meerdere zoekwoorden en hoofdletters.
assert.deepEqual(gemarkeerd("STRAßE en Wien", "strasse WIEN"), ["STRAßE", "Wien"]);
console.log("zoeken-ss-1439: tests geslaagd");
}

// ---- samengevoegd uit tests/zoek-url.test.ts (eigen scope) ----
{
assert.equal(leesZoekterm("?q="), "");
assert.equal(leesZoekterm("?nietmeten=1"), "");
const url = schrijfZoekterm("https://voorbeeld.nl/?nietmeten=1&ander=ja#/alles", "café & nieuws/+😀");
const parsed = new URL(url, "https://voorbeeld.nl");
assert.equal(leesZoekterm(parsed.search), "café & nieuws/+😀");
assert.equal(parsed.searchParams.get("nietmeten"), "1");
assert.equal(parsed.searchParams.get("ander"), "ja");
assert.equal(parsed.hash, "#/alles");
assert.equal(schrijfZoekterm(parsed.href, ""), "/?nietmeten=1&ander=ja#/alles");
}

// Overgenomen uit de browsertest zoek-tijd-combinaties-1461: publicatietijd (vanaf 10:00) samen met koppen, hele woorden en OF-termen.
{
  const nuC = Date.parse("2026-10-28T12:00:00Z");
  const kopC = ["Alpha nieuws", "Alphabeta nieuws", "Ander nieuws", "Alpha oud"];
  const lijstC = kopC.map((kop, i) => maak(kop, null, "nl", { t: Date.parse(`2026-10-28T${i === 3 ? "09" : "10"}:00:00Z`), tijd: i === 3 ? "09:00" : "10:00", ai: i === 2 ? "Alpha." : `${kop}.`, samenvatting: i === 2 ? "Alpha." : `${kop}.` }));
  const venster = filterZoekTijd(lijstC, "2026-10-28T10:00:00Z", "", nuC, nuC);
  assert.equal(zoekItems(venster, "Alpha", "alle", false, false).length, 3);
  assert.equal(zoekItems(venster, "Alpha", "alle", true, false).length, 2, "alleen koppen: Ander nieuws valt weg (Alpha staat alleen in de tekst)");
  assert.equal(zoekItems(venster, "Alpha", "alle", false, true).length, 2, "hele woorden: Alphabeta valt weg");
  assert.equal(zoekItems(venster, "Alpha Ander", "alle", false, false).length, 1);
  assert.equal(zoekItems(venster, "Alpha Ander", "of", false, false).length, 3, "OF: alle drie in het venster");
  console.log("✓ publicatietijd gecombineerd met koppen, hele woorden en OF");
}

// Overgenomen uit de browsertest zoek-tijd-overige-filters-1461: publicatietijd samen met rubriek, regio, video, meerdere bronnen, relatieve tijd en sortering.
{
  const nuF = Date.parse("2026-10-28T12:00:00Z");
  const orig = Date.now;
  Date.now = () => nuF;
  try {
    const tijden = ["11:30", "11:10", "10:00"];
    const lijstF = tijden.map((tijd, i) => maak(i < 2 ? `Testwoord Haarlem ${i}` : "Testwoord Nederland", null, i < 2 ? "tech" : "nl", {
      t: Date.parse(`2026-10-28T${tijd}:00Z`), tijd, ai: "Testwoord.", samenvatting: "Testwoord.",
      bronnen: i < 2 ? [{ site: "AD", href: `https://example.com/video/${i}` }, { site: "NOS", href: `https://example.org/${i}` }] : [{ site: "AD", href: "https://example.com/nieuws" }],
    }));
    const gen = new Date(nuF).toISOString();
    const gevallen: [string, Partial<Filters>][] = [["rubriek", { cats: ["tech"] }], ["regio", { regio: ["haarlem"] }], ["video", { video: true }], ["meerdere bronnen", { samen: true }], ["relatieve tijd", { tijd: "1u" }]];
    for (const [naam, f] of gevallen) {
      const basis = filterNieuws(lijstF, { ...STANDAARD, tijd: "alles", ...f }, 0, gen, true).items;
      const zoek = (b: string, e: string) => filterZoekTijd(zoekItems(basis, "Testwoord", "alle", false, false), b, e, nuF, nuF).length;
      assert.equal(zoek("", ""), 2, `${naam}: twee resultaten zonder venster`);
      assert.equal(zoek("2026-10-28T11:20:00Z", ""), 1, `${naam}: vanaf 11:20 blijft er één over`);
      assert.equal(valideerZoekTijd("2026-10-28T11:20:00Z", "2026-10-28T11:00:00Z"), "omgekeerd", `${naam}: omgekeerd venster wordt gemeld`);
      assert.equal(zoek("2026-10-28T11:20:00Z", "2026-10-28T11:00:00Z"), 2, `${naam}: omgekeerd venster laat de eerdere uitkomst staan`);
    }
    const oud = filterNieuws(lijstF, { ...STANDAARD, tijd: "alles", sort: "oud" }, 0, gen, true).items;
    assert.deepEqual(koppen(filterZoekTijd(oud, "2026-10-28T11:00:00Z", "", nuF, nuF)), ["Testwoord Haarlem 1", "Testwoord Haarlem 0"], "sortering oudste eerst blijft binnen het venster");
    console.log("✓ publicatietijd gecombineerd met rubriek, regio, video, meerdere bronnen, relatieve tijd en sortering");
  } finally { Date.now = orig; }
}
