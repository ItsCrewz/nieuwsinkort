import assert from "node:assert/strict";
import { GEWICHTEN, scoor, vergelijkDagrangorde, woordenVan } from "../src/dagrangorde";

const nu = Date.parse("2026-12-30T12:00:00Z");
const bron = (site: string, href = `https://${site.toLowerCase()}.nl/a`) => ({ site, href });
const onderwerpen = ["Treinverkeer rond Utrecht", "Woningbouw in Almere", "Ziekenhuis in Groningen", "Brug bij Zwolle", "Bibliotheek in Delft", "Haven van Rotterdam", "School in Eindhoven", "Markt in Deventer", "Dijk bij Kampen", "Theater in Arnhem", "Station in Leiden", "Park in Breda", "Museum in Haarlem", "Sluis bij Terneuzen", "Weg bij Apeldoorn", "Bus in Maastricht", "Gemaal bij Lemmer", "Plein in Amersfoort", "Toren in Zutphen", "Kade in Dordrecht"];
let n = 0;
const kaart = (w: Record<string, unknown> = {}) => ({
  id: `k${String(++n).padStart(2, "0")}`, cat: "nl", kop: `${onderwerpen[n % onderwerpen.length]} krijgt nieuw plan`, ai: "De gemeente neemt een besluit.",
  samenvatting: "Het besluit geldt vanaf januari voor alle inwoners.", geverifieerd: true, t: nu - 3600e3, bronnen: [bron("NOS")], ...w,
});

// Gewichten liggen vast en tellen op tot 1.
assert.equal(Object.values(GEWICHTEN).reduce((a, b) => a + b, 0), 1);

// Extra links van dezelfde uitgever geven geen extra bevestiging.
const een = scoor(kaart({ bronnen: [bron("AD"), bron("AD Sport", "https://ad.nl/sport/b")] }) as never, nu);
const twee = scoor(kaart({ bronnen: [bron("AD"), bron("NOS")] }) as never, nu);
assert.equal(een.uitgevers, 1);
assert.equal(twee.uitgevers, 2);
assert.ok(twee.delen.bevestiging > een.delen.bevestiging);

// Belangrijk nieuws uit één officiële bron telt als bevestigd als twee uitgevers.
const officieel = scoor(kaart({ bronnen: [bron("CBS", "https://www.cbs.nl/nl-nl/nieuws/1")] }) as never, nu);
assert.equal(officieel.officieel, true);
assert.equal(officieel.delen.bevestiging, twee.delen.bevestiging);

// Ontbrekende signalen worden gemeld.
const zonder = scoor(kaart({ cat: undefined, t: undefined }) as never, nu);
assert.deepEqual(zonder.ontbrekend, ["rubriek", "tijd"]);

// 0, 9, 10, 15 en meer dan 15 kandidaten; geen opvulling.
for (const aantal of [0, 9, 10, 15, 18]) {
  const items = Array.from({ length: aantal }, (_, k) => kaart({ t: nu - (k + 1) * 600e3 }));
  const u = vergelijkDagrangorde(items as never[], nu);
  assert.equal(u.kandidaten, aantal);
  assert.equal(u.score.ids.length, Math.min(aantal, 15));
  assert.equal(u.score.tekort, Math.max(0, 10 - aantal));
  assert.equal(new Set(u.score.ids).size, u.score.ids.length);
  if (aantal < 10) assert.match(u.score.tekortUitleg ?? "", /geen opvulling/);
  else assert.equal(u.score.tekortUitleg, null);
}

// Gelijke scores: vaste volgorde oplopend op id, ongeacht invoervolgorde.
const gelijk = [kaart({ id: "zz" }), kaart({ id: "aa" }), kaart({ id: "mm" })];
const a = vergelijkDagrangorde(gelijk as never[], nu).score.ids;
const b = vergelijkDagrangorde([...gelijk].reverse() as never[], nu).score.ids;
assert.deepEqual(a, ["aa", "mm", "zz"]);
assert.deepEqual(a, b);

// Lange teksten: kop + kern + samenvatting samen hoogstens 1.150 woorden, overgeslagen kaarten verklaard.
const lang = "woord ".repeat(300).trim();
const lange = Array.from({ length: 6 }, (_, k) => kaart({ samenvatting: lang, t: nu - (k + 1) * 600e3 }));
const ul = vergelijkDagrangorde(lange as never[], nu);
assert.ok(ul.score.woorden <= 1150);
assert.ok(ul.score.ids.length < 6);
assert.ok(ul.score.overgeslagen.some((o) => /1\.150 woorden|1150 woorden/.test(o.reden)));
assert.equal(woordenVan(lange[0]), woordenVan({ kop: lange[0].kop, ai: lange[0].ai, samenvatting: lang }));
assert.ok(ul.score.leestijdMinuten <= 5);

// Ruis blijft buiten de kandidaten, net als in de hoofdselectie.
const ruis = vergelijkDagrangorde([kaart(), kaart({ geverifieerd: false }), kaart({ alleenLink: true })] as never[], nu);
assert.equal(ruis.kandidaten, 1);

// Gebeurtenissen uit #1608: leden van één groep worden één kandidaat met de bronnen van alle leden.
const g1 = kaart({ id: "g1", bronnen: [bron("NOS")] });
const g2 = kaart({ id: "g2", kop: "Ander bericht over iets anders", bronnen: [bron("RTL Nieuws", "https://rtl.nl/b")] });
const ug = vergelijkDagrangorde([g1, g2] as never[], nu, [["g1", "g2"]]);
assert.equal(ug.kandidaten, 1);
assert.equal(ug.rangorde[0].uitgevers, 2);

// Een update telt mee voor actualiteit, populariteit bestaat niet als signaal.
const oud = scoor(kaart({ t: nu - 10 * 3600e3 }) as never, nu);
const update = scoor(kaart({ t: nu - 10 * 3600e3, bijgewerkt: "12:30" }) as never, nu);
assert.ok(update.delen.actualiteit > oud.delen.actualiteit);

assert.throws(() => vergelijkDagrangorde([], NaN));
console.log("dagrangorde: tests geslaagd");
