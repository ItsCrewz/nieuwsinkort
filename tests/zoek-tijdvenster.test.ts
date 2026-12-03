import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { filterZoekTijd, valideerZoekTijd } from "../src/zoek-tijdvenster";
import ZoekExtra from "../src/zoek-extra";
import { zoekItems } from "../src/zoek";
import type { Cat, Item } from "../src/types";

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
