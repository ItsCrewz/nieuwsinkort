import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { BEWAARD_SLEUTEL, bewaarId, leesBewaard, wisselBewaard } from "../src/bewaard";
import Redactie from "../src/redactie";
import type { Data, Item } from "../src/types";

const item: Item = { id: "abc12345", cat: "nl", kop: "Treinen rijden weer na de storing", ai: "Het treinverkeer komt weer op gang.", samenvatting: "De storing is verholpen.", punten: [], tijd: "12:30", bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1" }] };
const dag = "2026-12-25";
const aan = wisselBewaard([], item, dag);
assert.equal(aan.length, 1);
assert.equal(bewaarId(aan[0].item), item.id);
assert.deepEqual(wisselBewaard(aan, { ...item, kop: "Bijgewerkte kop" }, dag), [], "verwijderen volgt het artikel-id, ook na een kopwijziging");
assert.deepEqual(leesBewaard({ getItem: (sleutel) => { assert.equal(sleutel, BEWAARD_SLEUTEL); return JSON.stringify(aan); } }), aan);
for (const waarde of ["null", "{}", "geen JSON", '[{"dag":"2026-12-25","item":{"kop":"kapot","cat":"nl","bronnen":[]}}]', '[{"dag":"geen datum","item":{}}]']) {
  assert.deepEqual(leesBewaard({ getItem: () => waarde }), [], waarde);
}
assert.deepEqual(leesBewaard({ getItem() { throw new Error("opslag geblokkeerd"); } }), []);
const veel = Array.from({ length: 110 }, (_, i) => ({ item: { ...item, id: i.toString(16).padStart(8, "0") }, dag }));
assert.equal(leesBewaard({ getItem: () => JSON.stringify(veel) }).length, 100);
assert.equal(wisselBewaard(veel, item, dag).length, 100);
console.log("✓ v3: bladwijzers bewaren de inhoud en dag, begrenzen opslag en verdragen ongeldige of geblokkeerde opslag");

const items = Array.from({ length: 10 }, (_, i) => ({ ...item, id: i.toString(16).padStart(8, "0"), kop: `${item.kop} ${i}` }));
const data: Data = { datum: dag, gegenereerd: `${dag}T12:00:00Z`, dag_samenvatting: "De dag in het kort.", items, filmpjes: [], dumpert: [], weer: { plaats: "Nederland", bijgewerkt: "", verwachting: "", waarschuwing: "", dagen: [], bronnen: [] } };
const html = renderToStaticMarkup(createElement(Redactie, { data, items, view: "alles", bionic: false, onOpen() {}, keepOrder: true, zoekterm: "", children: "Kaartfeed", footer: "Voettekst" }));
for (const tekst of ["bento", "held", "Meest besproken", "Verder vandaag", "Eén voor één lezen", "Bewaar bericht"]) assert.ok(html.includes(tekst), tekst);
assert.ok(!html.includes("redactie-keuze") && !html.includes("Lees kaart voor kaart"), "de oude rij onderaan is weg");
assert.ok(!html.includes("Snel bijgepraat") && !html.includes("class=\"snel"), "Snel bijgepraat is weg");
assert.match(html, /href="#\/bericht\/00000000"/);
assert.doesNotMatch(html, />Kaartfeed</, "de optionele kaartfeed mount pas na een bewuste keuze");
assert.doesNotMatch(html, /60 seconden/i, "geen 'In 60 seconden bij' meer in de UI");
assert.doesNotMatch(html, /Kort overzicht van de belangrijkste berichten|class="minuut|id="ochtendbriefing"/, "Minuut-banner is weg");
assert.doesNotMatch(html, /dagbrief|De dag in het kort/, "'De dag in het kort' is weg (#2812)");
console.log("✓ v3: redactionele voorpagina gebruikt echte items, artikel-id’s, bronvermelding, briefing en bladwijzerknoppen");

const css = readFileSync("src/index.css", "utf8");
assert.match(css, /font-family:"Inter";font-style:normal;font-weight:400 600;font-display:swap/);
assert.match(css, /--sn:"Inter",-apple-system/);
assert.match(css, /\.kop,\.d-title,\.nc-title,\.lead-title,\.row-title\{font-family:var\(--sn\);font-weight:600/);
assert.doesNotMatch(css, /jakarta|instrument[ -]?serif/i);
for (const kleur of ["#F8F9FB", "#0F172A", "#E11D48", "#0B0C0F", "#15171C", "#FB7185", "#08090B"]) assert.ok(css.includes(kleur), kleur);
assert.match(css, /backdrop-filter:blur\(20px\) saturate\(1\.6\)/);
assert.match(css, /\.kaart\{[^}]*border-radius:20px/);
assert.match(css, /scrollbar-width:none/);
console.log("✓ v3: lokale fonts, lichte en donkere tokens, glas en afgeronde kaarten");
