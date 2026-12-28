import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { KIND_CLASS, WarnBanner, WeerStrook, weatherKind } from "../src/app-weer";
import type { Weer } from "../src/types";

for (const [tekst, verwacht] of [
  ["HALF bewolkt met regen", "partly"], ["wisselend", "partly"], ["af en toe zon", "partly"],
  ["onweer en zon", "rain"], ["sneeuw", "rain"], ["helder", "sun"], ["onbewolkt", "sun"],
  ["bewolkt", "cloud"], ["", "cloud"],
] as const) assert.equal(weatherKind(tekst), verwacht);
assert.equal(weatherKind(), "cloud");
assert.deepEqual(KIND_CLASS, { sun: "ic-sun", rain: "ic-rain", partly: "ic-partly", cloud: "" });

const waarschuwing = (text: string) => renderToStaticMarkup(createElement(WarnBanner, { text }));
assert.match(waarschuwing("Code ROOD. Blijf binnen"), /class="alert lvl-rood" role="status"/);
assert.match(waarschuwing("Code ROOD. Blijf binnen"), /<strong>Code ROOD\.<\/strong> Blijf binnen/);
assert.match(waarschuwing("Code oranje: Pas op"), /class="alert lvl-oranje"/);
assert.match(waarschuwing("Code oranje en rood"), /lvl-rood/);
assert.match(waarschuwing("Let op"), /<strong>Let op<\/strong>/);
assert.match(waarschuwing(`${"a".repeat(81)}. Verder`), /<strong>a{81}\. Verder<\/strong>/);

const toon = (W?: Weer) => renderToStaticMarkup(createElement(WeerStrook, { W }));
// Zonder bruikbare data: niets renderen, de footer blijft gewoon staan.
assert.equal(toon(), "");
assert.equal(toon({ plaats: "Nederland", bijgewerkt: "", verwachting: "", waarschuwing: "", dagen: [], bronnen: [] }), "");
assert.equal(toon({ plaats: "x", bijgewerkt: "", verwachting: "", waarschuwing: "", nu: { van: 3, tot: 3 }, dagen: [null as any, { dag: "ma" } as any], bronnen: [null as any] }), "");

const weer: Weer = {
  plaats: "Nederland", bijgewerkt: "09:45", verwachting: "Lange tekst die niet in de footer hoort", waarschuwing: "",
  nu: { temp: 10, gevoel: 7, omschrijving: "Bewolkt", van: 9, tot: 11 },
  vandaag: { min: 6, max: 11, neerslagkans: 90, wind: "W 5 Bft" },
  dagen: [{ dag: "di", min: 3, max: 9, omschrijving: "Regen" }, { dag: "wo", min: 5, max: 9 }, { dag: "donderdag", min: 2, max: 6 }, { dag: "vr", min: 1, max: 5 }],
  bronnen: [{ site: "Buienradar", href: "https://www.buienradar.nl/" }, { site: "Ongeldig", href: "javascript:alert(1)" }],
};
const html = toon(weer);
assert.match(html, /aria-label="Weer in heel Nederland"/);
assert.match(html, /<b class="tnum">10°<\/b> Bewolkt/);
assert.match(html, /6°\/11°.*90%.*W 5 Bft/);
assert.match(html, /Di 9°\/3°.*Wo 9°\/5°.*Do 6°\/2°/);
assert.doesNotMatch(html, /Vr 5°/, "maximaal drie dagen");
assert.doesNotMatch(html, /Lange tekst|voelt als|<h2|wx-text|wx-stats/, "geen weerparagraaf, kop of statistiekblok");
assert.match(html, /href="https:\/\/www\.buienradar\.nl\/" target="_blank" rel="noreferrer"/);
assert.doesNotMatch(html, /href="javascript:/);
assert.match(html, /wx-icon/);
assert.doesNotMatch(html, /class="alert/);

// Gedeeltelijke data: alleen wat er is, zonder lege plekken of NaN.
const deels = toon({ ...weer, nu: {}, vandaag: { max: 8 }, dagen: [{ dag: "di", min: 3 } as any], bronnen: [] });
assert.match(deels, /–\/8°/);
assert.match(deels, /Di –\/3°/);
assert.doesNotMatch(deels, /undefined|NaN|<b class/);
const alleenWaarschuwing = toon({ ...weer, nu: {}, vandaag: {}, dagen: [], bronnen: [], waarschuwing: "Code oranje: Pas op" });
assert.match(alleenWaarschuwing, /class="alert lvl-oranje"/);
assert.match(toon({ ...weer, waarschuwing: "Code oranje: zware windstoten" }), /<strong>Code oranje:<\/strong> zware windstoten/);
