import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { KIND_CLASS, WarnBanner, WeerStrook, weatherKind } from "../src/app-weer";
import type { Weer } from "../src/types";
import { ams } from "../src/tijd";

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

const nu = Date.now();
const gegenereerd = new Date(nu).toISOString();
const a = ams(nu);
const wd = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const dag = (i: number) => wd[new Date(Date.UTC(a.y, a.m - 1, a.d + i)).getUTCDay()];
const toon = (W?: Weer) => renderToStaticMarkup(createElement(WeerStrook, { W, gegenereerd }));
// Zonder bruikbare data: niets renderen.
assert.equal(toon(), "");
assert.equal(toon({ plaats: "Nederland", bijgewerkt: "", verwachting: "", waarschuwing: "", dagen: [], bronnen: [] }), "");
assert.equal(toon({ plaats: "x", bijgewerkt: a.hhmm, verwachting: "", waarschuwing: "", nu: { van: 3, tot: 3 }, dagen: [null as any, { dag: "ma" } as any], bronnen: [null as any] }), "");

const weer: Weer = {
  plaats: "Nederland", bijgewerkt: a.hhmm, verwachting: "Lange tekst die niet in het paneel hoort", waarschuwing: "",
  nu: { temp: 10, gevoel: 7, omschrijving: "Bewolkt", van: 9, tot: 11 },
  vandaag: { min: 6, max: 11, neerslagkans: 90, wind: "W 5 Bft" },
  dagen: [{ dag: dag(1), min: 3, max: 9, omschrijving: "Regen" }, { dag: dag(2), min: 5, max: 9 }, { dag: dag(3), min: 2, max: 6 }, { dag: dag(4), min: 1, max: 5 }],
  bronnen: [{ site: "Buienradar", href: "https://www.buienradar.nl/" }, { site: "Ongeldig", href: "javascript:alert(1)" }],
};
const html = toon(weer);
assert.match(html, /aria-label="Weer in Nederland"/);
assert.match(html, /aria-expanded="false"/);
assert.match(html, /aria-controls="[^"]+"/);
assert.match(html, /<b class="tnum">10°<\/b> Bewolkt/);
assert.ok(html.includes("11° / 6°"));
assert.match(html, /Regenkans vandaag<\/dt><dd class="tnum">90%/);
assert.match(html, /west 5 Bft/);
assert.match(html, /9° \/ 3°.*9° \/ 5°.*6° \/ 2°/);
assert.equal((html.match(/<li>/g) || []).length, 4, "vandaag plus drie dagen");
assert.ok(!html.includes("5° / 1°"), "maximaal vier dagen");
assert.doesNotMatch(html, /Lange tekst|voelt als|<h1|<h2|wx-text|wx-stats/);
assert.ok(html.includes('href="https://www.buienradar.nl/" target="_blank" rel="noreferrer"'));
assert.doesNotMatch(html, /href="javascript:/);
assert.match(html, /wx-icon/);
assert.doesNotMatch(html, /class="alert/);

// Gedeeltelijke data: alleen wat er is, zonder lege plekken of NaN.
const deels = toon({ ...weer, nu: {}, vandaag: { max: 8 }, dagen: [{ dag: dag(1), min: 3 } as any], bronnen: [] });
assert.equal(deels, "", "zonder actuele temperatuur geen weerknop");
const deels2 = toon({ ...weer, vandaag: { max: 8 }, dagen: [{ dag: dag(1), min: 3 } as any], bronnen: [] });
assert.ok(deels2.includes("8° / –"));
assert.ok(deels2.includes("– / 3°"));
assert.doesNotMatch(deels2, /undefined|NaN/);
assert.equal(toon({ ...weer, nu: {}, vandaag: {}, dagen: [], bronnen: [], waarschuwing: "Code oranje: Pas op" }), "");
assert.ok(toon({ ...weer, waarschuwing: "Code oranje: zware windstoten" }).includes("<strong>Code oranje:</strong> zware windstoten"));
