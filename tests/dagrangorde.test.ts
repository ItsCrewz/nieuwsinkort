import assert from "node:assert/strict";
import { GEWICHTEN, scoor, vergelijkDagrangorde, woordenVan, type RangKaart } from "../src/dagrangorde";

const nu = Date.parse("2026-12-30T12:00:00Z");
const bron = (site: string, href = `https://${site.toLowerCase()}.nl/a`) => ({ site, href });
const onderwerpen = ["Treinverkeer rond Utrecht", "Woningbouw in Almere", "Ziekenhuis in Groningen", "Brug bij Zwolle", "Bibliotheek in Delft", "Haven van Rotterdam", "School in Eindhoven", "Markt in Deventer", "Dijk bij Kampen", "Theater in Arnhem", "Station in Leiden", "Park in Breda", "Museum in Haarlem", "Sluis bij Terneuzen", "Weg bij Apeldoorn", "Bus in Maastricht", "Gemaal bij Lemmer", "Plein in Amersfoort", "Toren in Zutphen", "Kade in Dordrecht"];
let n = 0;
const kaart = (w: Partial<RangKaart> = {}): RangKaart => ({
  id: `k${String(++n).padStart(2, "0")}`, cat: "nl", kop: `${onderwerpen[n % onderwerpen.length]} krijgt nieuw plan`, ai: "De gemeente neemt een besluit.",
  samenvatting: "Het besluit geldt vanaf januari voor alle inwoners.", geverifieerd: true, t: nu - 3600e3, bronnen: [bron("NOS")], ...w,
});

// Gewichten liggen vast en tellen op tot 1.
assert.equal(Object.values(GEWICHTEN).reduce((a, b) => a + b, 0), 1);

// Extra links van dezelfde uitgever geven geen extra bevestiging.
const een = scoor(kaart({ bronnen: [bron("AD"), bron("AD Sport", "https://ad.nl/sport/b")] }), nu);
const twee = scoor(kaart({ bronnen: [bron("AD"), bron("NOS")] }), nu);
assert.equal(een.uitgevers, 1);
assert.equal(twee.uitgevers, 2);
assert.ok(twee.delen.bevestiging > een.delen.bevestiging);

// Belangrijk nieuws uit één officiële bron telt als bevestigd als twee uitgevers.
const officieel = scoor(kaart({ bronnen: [bron("CBS", "https://www.cbs.nl/nl-nl/nieuws/1")] }), nu);
assert.equal(officieel.officieel, true);
assert.equal(officieel.delen.bevestiging, twee.delen.bevestiging);

// Ontbrekende signalen worden gemeld.
const zonder = scoor(kaart({ cat: undefined, t: undefined }), nu);
assert.deepEqual(zonder.ontbrekend, ["rubriek", "tijd"]);

// 0, 9, 10, 15 en meer dan 15 kandidaten; geen opvulling.
for (const aantal of [0, 9, 10, 15, 18]) {
  const items = Array.from({ length: aantal }, (_, k) => kaart({ t: nu - (k + 1) * 600e3 }));
  const u = vergelijkDagrangorde(items, nu);
  assert.equal(u.kandidaten, aantal);
  assert.equal(u.score.ids.length, Math.min(aantal, 15));
  assert.equal(u.score.tekort, Math.max(0, 10 - aantal));
  assert.equal(new Set(u.score.ids).size, u.score.ids.length);
  assert.equal(u.score.laatsteId, u.score.ids.at(-1) ?? null);
  if (aantal < 10) assert.match(u.score.tekortUitleg ?? "", /geen opvulling/);
  else assert.equal(u.score.tekortUitleg, null);
}

// Gelijke scores: vaste volgorde oplopend op id, ongeacht invoervolgorde.
const gelijk = [kaart({ id: "zz" }), kaart({ id: "aa" }), kaart({ id: "mm" })];
const a = vergelijkDagrangorde(gelijk, nu).score.ids;
const b = vergelijkDagrangorde([...gelijk].reverse(), nu).score.ids;
assert.deepEqual(a, ["aa", "mm", "zz"]);
assert.deepEqual(a, b);

// Twaalf kandidaten, met per kaart 6 woorden in de kop, 5 in de kern en 300 in de samenvatting.
const lang = "woord ".repeat(300).trim();
const lange = Array.from({ length: 12 }, (_, k) => kaart({
  id: `lang-${String(k + 1).padStart(2, "0")}`, kop: `${onderwerpen[k]} krijgt nieuw plan`,
  samenvatting: lang, t: nu - (k + 1) * 600e3,
}));
const ul = vergelijkDagrangorde(lange, nu);
assert.equal(woordenVan(lange[0]), 311);
assert.equal(ul.kandidaten, 12);
for (const selectie of [ul.score, ul.tijdvolgorde]) {
  assert.deepEqual(selectie.ids, ["lang-01", "lang-02", "lang-03"]);
  assert.equal(selectie.woorden, 933);
  assert.equal(selectie.leestijdMinuten, 4.06);
  assert.equal(selectie.laatsteId, "lang-03");
  assert.equal(selectie.tekort, 7);
  assert.match(selectie.tekortUitleg ?? "", /12 geschikte kandidaten, woordbudget bereikt/);
  assert.deepEqual(selectie.overgeslagen[0], { id: "lang-04", reden: "past niet binnen 1150 woorden (933 + 311)" });
}

// Ruis blijft buiten de kandidaten, net als in de hoofdselectie.
const ruis = vergelijkDagrangorde([kaart(), kaart({ geverifieerd: false }), kaart({ alleenLink: true })], nu);
assert.equal(ruis.kandidaten, 1);

// De groep gebruikt ook de leden die al opgingen in een andere kaart.
const vroeg = kaart({
  id: "a", kop: "Davidsbrug stort in", ai: "De brug in Groningen is ingestort.",
  samenvatting: "De weg is dicht.", bronnen: [bron("NOS")], t: nu - 8 * 3600e3,
});
const laat = kaart({
  id: "z", kop: "Davidsbrug is ingestort", ai: "De brug in Groningen is ingestort.",
  samenvatting: "De weg langs het kanaal is na de instorting voorlopig dicht.",
  bronnen: [bron("AD"), bron("Trouw")], t: nu - 3600e3,
});
const ander = kaart({ id: "m", kop: "Vaarverkeer omgeleid bij Groningen", bronnen: [bron("RTL Nieuws", "https://rtl.nl/b")] });
const zelfdeLink = kaart({ id: "x", kop: "Ander bericht over iets anders", bronnen: [bron("AD")] });
assert.deepEqual(vergelijkDagrangorde([vroeg, laat], nu).score.ids, ["z"]);
for (const volgorde of [[vroeg, laat, ander, zelfdeLink], [zelfdeLink, ander, laat, vroeg], [laat, vroeg, zelfdeLink, ander]]) {
  const uit = vergelijkDagrangorde(volgorde, nu, [["z", "m"]]);
  assert.equal(uit.kandidaten, 2);
  assert.equal(uit.rangorde[0].id, "a");
  assert.equal(uit.rangorde[0].uitgevers, 4);
  assert.equal(uit.rangorde[0].delen.actualiteit, 1 - 8 / 24);
  assert.equal(uit.score.woorden, 31);
  assert.deepEqual(uit.tijdvolgorde.ids, ["x", "a"]);
}
const intact = vergelijkDagrangorde([ander, vroeg], nu, [["m", "a"]]);
assert.deepEqual(intact.score, vergelijkDagrangorde([vroeg, ander], nu, [["a", "m"]]).score);
assert.deepEqual(intact.score.ids, ["a"]);
assert.equal(intact.score.woorden, 13);

// Dubbele ID's tellen eenmaal, ook wanneer beide kaarten verschillende verhalen zijn.
const zelfdeId = { ...zelfdeLink, id: "m" };
for (const volgorde of [[ander, zelfdeId], [zelfdeId, ander]]) {
  const uit = vergelijkDagrangorde(volgorde, nu);
  assert.equal(uit.kandidaten, 1);
  assert.deepEqual([uit.score.ids, uit.tijdvolgorde.ids], [["m"], ["m"]]);
  assert.equal(uit.score.tekort, 9);
}
assert.deepEqual(vergelijkDagrangorde([ander, zelfdeId], nu).score, vergelijkDagrangorde([zelfdeId, ander], nu).score);

const onbekend = scoor(kaart({ cat: "constructor", kop: "Kabinet vergadert" }), nu);
assert.equal(onbekend.delen.belang, 0.5);
assert.ok(Number.isFinite(onbekend.score));
assert.deepEqual(onbekend.ontbrekend, ["rubriek constructor zonder vast belang"]);
assert.ok(onbekend.uitleg.includes("impact Nederland 0.7 (bevat een Nederlandse aanduiding)"));

// Een update telt mee voor actualiteit, populariteit bestaat niet als signaal.
const oud = scoor(kaart({ t: nu - 10 * 3600e3 }), nu);
const update = scoor(kaart({ t: nu - 10 * 3600e3, bijgewerkt: "12:30" }), nu);
assert.ok(update.delen.actualiteit > oud.delen.actualiteit);
const populair = { ...vroeg, klikken: 1e6, weergaven: 1e7 };
assert.deepEqual(scoor(populair, nu), scoor(vroeg, nu));

assert.throws(() => vergelijkDagrangorde([], NaN));
console.log("dagrangorde: tests geslaagd");
