import assert from "node:assert/strict";
import { getDomain } from "tldts";
import feeds from "../scripts/pipeline/feeds.json";
import { linkId } from "../src/artikelid";
import { bewaarId } from "../src/bewaard";
import { GEWICHTEN, scoor, vergelijkDagrangorde, woordenVan, type RangKaart } from "../src/dagrangorde";
import { hoofdselectie } from "../src/hoofdselectie";
import { schoon } from "../src/schoon";
import type { Item } from "../src/types";

const nu = Date.parse("2026-12-30T12:00:00Z");
const bron = (site: string, href = `https://${site.toLowerCase()}.nl/a`) => ({ site, href });
const onderwerpen = ["Treinverkeer rond Utrecht", "Woningbouw in Almere", "Ziekenhuis in Groningen", "Brug bij Zwolle", "Bibliotheek in Delft", "Haven van Rotterdam", "School in Eindhoven", "Markt in Deventer", "Dijk bij Kampen", "Theater in Arnhem", "Station in Leiden", "Park in Breda", "Museum in Haarlem", "Sluis bij Terneuzen", "Weg bij Apeldoorn", "Bus in Maastricht", "Gemaal bij Lemmer", "Plein in Amersfoort", "Toren in Zutphen", "Kade in Dordrecht"];
let n = 0;
const kaart = (w: Partial<RangKaart> = {}): RangKaart => ({
  id: `kaart${String(++n).padStart(3, "0")}`, cat: "nl", kop: `${onderwerpen[n % onderwerpen.length]} krijgt nieuw plan`, ai: "Het kabinet neemt een besluit.",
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

// Elke actieve feed komt aan bod. De artikellinks hebben bewust geen uitgeversdomein.
const perUitgever = new Map<string, { site: string; href: string }[]>();
const actieveFeeds = feeds.filter((feed) => feed.werkt);
for (const [n, { naam, url }] of actieveFeeds.entries()) {
  const domein = getDomain(url);
  assert.ok(domein, naam);
  const uitgever = domein === "youtube.com" ? new Map([
    ["PowNews (YouTube)", "PowNed"], ["Omroep PowNed (YouTube)", "PowNed"],
    ["RTL Boulevard (YouTube)", "rtl.nl"], ["Rijksoverheid (YouTube)", "rijksoverheid.nl"],
    ["Haarlem105 (YouTube)", "haarlem105.nl"],
  ]).get(naam) ?? naam : domein;
  const bronnen = perUitgever.get(uitgever) ?? [];
  bronnen.push(bron(naam, `https://voorbeeld.nl/artikelen/${n}`));
  perUitgever.set(uitgever, bronnen);
}
for (const domein of ["nos.nl", "nu.nl", "ad.nl", "telegraaf.nl", "volkskrant.nl", "tweakers.net", "ncsc.nl", "cisa.gov"]) {
  assert.ok(perUitgever.get(domein)!.length > 1, domein);
}
for (const [uitgever, bronnen] of perUitgever) {
  const basis = kaart({ bronnen: bronnen.slice(0, 1) });
  const uitgebreid = { ...basis, bronnen: [...bronnen, { ...bronnen[0], href: "https://voorbeeld.nl/extra" }] };
  assert.equal(scoor(basis, nu).uitgevers, 1, uitgever);
  assert.deepEqual(scoor(uitgebreid, nu), scoor(basis, nu), uitgever);
  assert.equal(vergelijkDagrangorde([uitgebreid], nu).rangorde[0].delen.bevestiging, 0.3, uitgever);
}
assert.equal(scoor(kaart({ bronnen: [...perUitgever.values()].flat() }), nu).uitgevers, perUitgever.size);
for (const [oud, domein] of [["NOS", "nos.nl"], ["Tweakers", "tweakers.net"], ["NCSC", "ncsc.nl"]]) {
  assert.equal(scoor(kaart({ bronnen: [bron(oud), ...perUitgever.get(domein)!] }), nu).uitgevers, 1);
}
assert.equal(scoor(kaart({ bronnen: [bron("Archief"), bron("Archief Sport", "https://voorbeeld.nl/sport")] }), nu).uitgevers, 1);

// Lege, kapotte en onveilige links leveren geen onafhankelijke bevestiging.
const ongeldigeBronnen = [bron("AD", ""), bron("Trouw", "https:///artikel"), bron("RTL Nieuws", "javascript:void(0)")];
const metOngeldigeBronnen = kaart({ bronnen: [bron("NOS"), ...ongeldigeBronnen] });
for (const score of [scoor(metOngeldigeBronnen, nu), vergelijkDagrangorde([metOngeldigeBronnen], nu).rangorde[0]]) {
  assert.equal(score.uitgevers, 1);
  assert.equal(score.delen.bevestiging, 0.3);
}

// Belangrijk nieuws uit één officiële bron telt als bevestigd als twee uitgevers.
const officieel = scoor(kaart({ bronnen: [bron("CBS", "https://www.cbs.nl/nl-nl/nieuws/1")] }), nu);
assert.equal(officieel.officieel, true);
assert.equal(officieel.delen.bevestiging, twee.delen.bevestiging);
for (const bronvermelding of [
  bron("NCTV", "https://www.nctv.nl/actueel/nieuws/voorbeeld"),
  bron("CPB", "https://cpb.nl/publicatie/raming"),
]) {
  const item = kaart({ bronnen: [bronvermelding] });
  for (const score of [scoor(item, nu), vergelijkDagrangorde([item], nu).rangorde[0]]) {
    assert.equal(score.uitgevers, 1);
    assert.equal(score.officieel, true);
    assert.equal(score.delen.bevestiging, 0.7);
  }
}
const imitatie = scoor(kaart({ bronnen: [bron("NCTV", "https://nctv.nl.voorbeeld.nl/nieuws")] }), nu);
assert.equal(imitatie.delen.bevestiging, 0.3);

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
const gelijk = [kaart({ id: "zz000000" }), kaart({ id: "aa000000" }), kaart({ id: "mm000000" })];
const a = vergelijkDagrangorde(gelijk, nu).score.ids;
const b = vergelijkDagrangorde([...gelijk].reverse(), nu).score.ids;
assert.deepEqual(a, ["aa000000", "mm000000", "zz000000"]);
assert.deepEqual(a, b);

// Twaalf kandidaten, met per kaart 6 woorden in de kop, 5 in de kern en 300 in de samenvatting.
const lang = "woord ".repeat(300).trim();
const lange = Array.from({ length: 12 }, (_, k) => kaart({
  id: `lang00${String(k + 1).padStart(2, "0")}`, kop: `${onderwerpen[k]} krijgt nieuw plan`,
  samenvatting: lang, t: nu - (k + 1) * 600e3,
}));
const ul = vergelijkDagrangorde(lange, nu);
assert.equal(woordenVan(lange[0]), 311);
assert.equal(ul.kandidaten, 12);
for (const selectie of [ul.score, ul.tijdvolgorde]) {
  assert.deepEqual(selectie.ids, ["lang0001", "lang0002", "lang0003"]);
  assert.equal(selectie.woorden, 933);
  assert.equal(selectie.leestijdMinuten, 4.06);
  assert.equal(selectie.laatsteId, "lang0003");
  assert.equal(selectie.tekort, 7);
  assert.match(selectie.tekortUitleg ?? "", /12 geschikte kandidaten, woordbudget bereikt/);
  assert.deepEqual(selectie.overgeslagen[0], { id: "lang0004", reden: "past niet binnen 1150 woorden (933 + 311)" });
}

// Eén kaart met bijna het volle woordbudget mag het haalbare minimum niet verdringen.
const kortere = onderwerpen.slice(0, 10).map((onderwerp, k) => {
  const item = kaart({ kop: `${onderwerp} krijgt nieuw plan`, samenvatting: "" });
  return { ...item, samenvatting: Array(32 + Number(k < 3) - woordenVan(item)).fill("woord").join(" ") };
});
const langste = kaart({
  id: "langste0", kop: "Nederland voert nieuwe regels in", ai: "De regels worden morgen verplicht.", t: nu,
  bronnen: [bron("NOS"), bron("AD"), bron("Trouw")], samenvatting: Array(1136).fill("woord").join(" "),
});
const metLangste = vergelijkDagrangorde([langste, ...kortere], nu);
assert.equal(woordenVan(langste), 1146);
assert.equal(metLangste.rangorde[0].id, langste.id);
for (const selectie of [metLangste.score, metLangste.tijdvolgorde]) {
  assert.equal(selectie.ids.length, 10);
  assert.equal(selectie.woorden, 323);
  assert.equal(selectie.tekortUitleg, null);
  assert.deepEqual(selectie.overgeslagen, [{ id: langste.id, reden: "overgeslagen om 10 geschikte kaarten binnen 1150 woorden te laten passen" }]);
}
const haalbaarTekort = vergelijkDagrangorde([langste, ...kortere.slice(0, 9)], nu).score;
assert.equal(haalbaarTekort.ids.length, 9);
assert.equal(haalbaarTekort.tekort, 1);
assert.match(haalbaarTekort.tekortUitleg ?? "", /10 geschikte kandidaten, woordbudget bereikt/);

// Een kortere geschikte tekst uit dezelfde #1608-groep maakt tien unieke kaarten haalbaar.
const zin = "Het besluit geldt alleen voor de Nieuwstraat.";
const langLid = { ...langste, id: "eerste01", kop: "Evacuatiebevel afgekondigd", ai: "Bewoners moeten vertrekken.",
  samenvatting: Array(162).fill(zin).join(" ") };
const kortLid = { ...langLid, id: "kort0001", samenvatting: zin };
const zonderVoorwaarde = { ...kortLid, id: "kort0000", samenvatting: "Het besluit geldt." };
const extraWoorden = woordenVan({ samenvatting: zonderVoorwaarde.samenvatting });
const overigeKaarten = onderwerpen.slice(1, 10).map((onderwerp) => {
  const item = kaart({ kop: onderwerp, samenvatting: "" });
  return { ...item, samenvatting: Array(11 - woordenVan(item)).fill("woord").join(" ") };
});
const leden1608 = [langLid, zonderVoorwaarde, kortLid, { ...kortLid, id: "kort0002" }];
const groep1608 = leden1608.map((item) => item.id);
const metTekstwissel = vergelijkDagrangorde([...leden1608, ...overigeKaarten], nu, [groep1608]);
assert.equal(metTekstwissel.kandidaten, 10);
const omgekeerd = vergelijkDagrangorde([...overigeKaarten, ...leden1608].reverse(), nu, [[...groep1608].reverse()]);
assert.deepEqual(metTekstwissel.score, omgekeerd.score);
assert.deepEqual(metTekstwissel.tijdvolgorde, omgekeerd.tijdvolgorde);
assert.deepEqual(metTekstwissel.rangorde[0].delen, scoor(langLid, nu).delen);
for (const selectie of [metTekstwissel.score, metTekstwissel.tijdvolgorde]) {
  assert.equal(selectie.tekort, 0);
  assert.equal(selectie.woorden, woordenVan(kortLid) + extraWoorden + 99);
  assert.equal(new Set(selectie.ids).size, 10);
  assert.ok(selectie.ids.includes(langLid.id));
  assert.ok(!selectie.ids.includes(kortLid.id));
  assert.deepEqual(selectie.tekstwissels, [{
    id: langLid.id, tekstId: kortLid.id,
    reden: `kortere tekst (${woordenVan(kortLid) + extraWoorden} in plaats van ${woordenVan(langLid) + extraWoorden} woorden) om 10 geschikte kaarten te laten passen`,
  }]);
}
const onveilig = vergelijkDagrangorde([langLid, zonderVoorwaarde, ...overigeKaarten], nu, [groep1608]);
for (const selectie of [onveilig.score, onveilig.tijdvolgorde]) {
  assert.equal(selectie.tekort, 1);
  assert.deepEqual(selectie.tekstwissels, []);
  assert.ok(!selectie.ids.includes(langLid.id));
}
const ruimeTekst = { ...langLid, samenvatting: Array(1000).fill("woord").join(" ") };
const zonderTekstwissel = vergelijkDagrangorde([ruimeTekst, kortLid, ...overigeKaarten], nu, [groep1608]);
for (const selectie of [zonderTekstwissel.score, zonderTekstwissel.tijdvolgorde]) {
  assert.equal(selectie.tekort, 0);
  assert.equal(selectie.woorden, woordenVan(ruimeTekst) + woordenVan({ samenvatting: zin }) + 99);
  assert.deepEqual(selectie.tekstwissels, []);
}

// Ook met negen gebeurtenissen helpt de tekstwissel het tekort te beperken.
const achtAndere = overigeKaarten.slice(0, 8).map((item, k) =>
  k === 0 ? { ...item, samenvatting: `${item.samenvatting} drie extra woorden` } : item);
const negen = [...leden1608, ...achtAndere];
const metTekort = vergelijkDagrangorde(negen, nu, [groep1608]);
const omgekeerdMetTekort = vergelijkDagrangorde([...negen].reverse(), nu, [[...groep1608].reverse()]);
assert.equal(metTekort.kandidaten, 9);
assert.deepEqual(metTekort.score, omgekeerdMetTekort.score);
assert.deepEqual(metTekort.tijdvolgorde, omgekeerdMetTekort.tijdvolgorde);
for (const selectie of [metTekort.score, metTekort.tijdvolgorde]) {
  assert.equal(selectie.tekort, 1);
  assert.equal(selectie.woorden, woordenVan(kortLid) + extraWoorden + 91);
  assert.deepEqual(new Set(selectie.ids), new Set([langLid.id, ...achtAndere.map((item) => item.id)]));
  assert.deepEqual(selectie.tekstwissels.map(({ id, tekstId }) => [id, tekstId]), [[langLid.id, kortLid.id]]);
}

// Ruis blijft buiten de kandidaten, net als in de hoofdselectie.
const ruis = vergelijkDagrangorde([kaart(), kaart({ geverifieerd: false }), kaart({ alleenLink: true })], nu);
assert.equal(ruis.kandidaten, 1);

// Een NOS-post naast het NOS-artikel maakt de kaart in geen van beide linkvolgordes tot ruis.
const artikel = bron("NOS", "https://nos.nl/artikel/12345");
const post = bron("NOS", "https://x.com/NOS/status/12345");
for (const bronnen of [[post, artikel], [artikel, post]]) {
  const item = kaart({ bronnen });
  const uit = vergelijkDagrangorde([item], nu, [], hoofdselectie([item], nu));
  assert.equal(uit.kandidaten, 1);
  assert.equal(uit.rangorde[0].uitgevers, 1);
  assert.deepEqual(uit.score.ids, uit.huidigeHoofdselectie?.ids);
}

// De groep gebruikt ook de leden die al opgingen in een andere kaart.
const vroeg = kaart({
  id: "a0000000", kop: "Davidsbrug stort in", ai: "De brug in Groningen is ingestort.",
  samenvatting: "De weg is dicht.", bronnen: [bron("NOS")], t: nu - 8 * 3600e3,
});
const laat = kaart({
  id: "z0000000", kop: "Davidsbrug is ingestort", ai: "De brug in Groningen is ingestort.",
  samenvatting: "De weg langs het kanaal is na de instorting voorlopig dicht.",
  bronnen: [bron("AD"), bron("Trouw")], t: nu - 3600e3, bijgewerkt: "12:30",
});
const ander = kaart({ id: "m0000000", kop: "Vaarverkeer omgeleid bij Groningen", bronnen: [bron("RTL Nieuws", "https://rtl.nl/b")] });
const zelfdeLink = kaart({ id: "x0000000", kop: "Ander bericht over iets anders", bronnen: [bron("AD")], t: nu - 4 * 3600e3 });
assert.ok(vroeg.id && laat.id);
for (const groepen of [[], [[vroeg.id, laat.id]]]) {
  const uit = vergelijkDagrangorde([vroeg, laat], nu, groepen, hoofdselectie([vroeg, laat], nu));
  assert.deepEqual(uit.score.ids, [laat.id]);
  assert.deepEqual(uit.huidigeHoofdselectie?.ids, [laat.id]);
  assert.deepEqual(uit.verschil.scoreNietInHuidig, []);
  assert.deepEqual(uit.verschil.huidigNietInScore, []);
}
for (const volgorde of [[vroeg, laat, ander, zelfdeLink], [zelfdeLink, ander, laat, vroeg], [laat, vroeg, zelfdeLink, ander]]) {
  const uit = vergelijkDagrangorde(volgorde, nu, [["z0000000", "m0000000"]]);
  assert.equal(uit.kandidaten, 2);
  const gebeurtenis = uit.rangorde.find(({ id }) => id === laat.id)!;
  assert.equal(gebeurtenis.uitgevers, 4);
  assert.equal(gebeurtenis.delen.actualiteit, 1);
  assert.ok(gebeurtenis.uitleg.includes("bijgewerkt om 12:30"));
  assert.equal(uit.score.woorden, woordenVan(laat) + woordenVan(ander) + woordenVan(zelfdeLink) +
    woordenVan({ kop: vroeg.kop, samenvatting: vroeg.samenvatting }));
  assert.deepEqual(uit.tijdvolgorde.ids, [laat.id, zelfdeLink.id]);
}
const intact = vergelijkDagrangorde([ander, vroeg], nu, [["m0000000", "a0000000"]]);
assert.deepEqual(intact.score, vergelijkDagrangorde([vroeg, ander], nu, [["a0000000", "m0000000"]]).score);
assert.deepEqual(intact.score.ids, [ander.id]);
assert.equal(intact.score.woorden, woordenVan(ander) + woordenVan(vroeg));

// Extra links van dezelfde uitgever laten de vertegenwoordiger en score gelijk.
const laatOorspronkelijk = { ...laat, cat: "buitenland", bronnen: [bron("AD")] };
const normaal = vergelijkDagrangorde([vroeg, laatOorspronkelijk], nu);
assert.equal(normaal.kandidaten, 1);
assert.equal(normaal.rangorde[0].id, laat.id);
assert.equal(normaal.rangorde[0].uitgevers, 2);
const vroegExtra = { ...vroeg, bronnen: [...vroeg.bronnen!, bron("NOS Sport", "https://nos.nl/sport/extra")] };
for (const invoer of [[laatOorspronkelijk, vroeg], [vroegExtra, laatOorspronkelijk], [laatOorspronkelijk, vroegExtra]]) {
  const uit = vergelijkDagrangorde(invoer, nu);
  assert.deepEqual(uit.rangorde, normaal.rangorde);
  assert.deepEqual(uit.tijdvolgorde, normaal.tijdvolgorde);
}

// Een extra URL naar dezelfde uitspraak telt als hetzelfde officiële document.
const ecli = "ECLI:NL:GHARL:2026:7800";
const uitspraakLink = bron("Rechtspraak", `https://uitspraken.rechtspraak.nl/details?id=${ecli}`);
const uitspraak = kaart({ id: "uitsp001", officieel: true, kop: "Hof beslist over een vordering", bronnen: [uitspraakLink] });
const dubbelDocument = kaart({
  id: "uitsp002", officieel: true, kop: "Uitspraak in hoger beroep gepubliceerd",
  bronnen: [uitspraakLink, bron("Rechtspraak", `https://data.rechtspraak.nl/uitspraken/content?id=${ecli}`)],
});
const andereUitspraak = kaart({
  id: "uitsp003", officieel: true, kop: "Rechter beoordeelt een vergunning",
  bronnen: [bron("Rechtspraak", "https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:RBNNE:2026:5741")],
});
const uitspraken = vergelijkDagrangorde([dubbelDocument, andereUitspraak, uitspraak], nu);
assert.equal(uitspraken.kandidaten, 2);
for (const selectie of [uitspraken.score, uitspraken.tijdvolgorde]) {
  assert.deepEqual(selectie.ids, [uitspraak.id, andereUitspraak.id]);
}
const kapotteUitspraakLink = bron("Rechtspraak", `https://uitspraken.rechtspraak.nl:65536/details?id=${ecli}`);
const zelfdeUitspraakLink = bron("Rechtspraak Publicaties", ` HTTPS://UITSPRAKEN.RECHTSPRAAK.NL:443/details?id=${ecli} `);
const rechtbankNieuws = bron("Rechtspraak", "https://www.rechtspraak.nl/Organisatie-en-contact/Organisatie/Rechtbanken/Rechtbank-Noord-Nederland/Nieuws");
for (const bronnen of [
  [kapotteUitspraakLink, zelfdeUitspraakLink, ...dubbelDocument.bronnen!],
  [...dubbelDocument.bronnen!, zelfdeUitspraakLink, kapotteUitspraakLink],
  [rechtbankNieuws, ...dubbelDocument.bronnen!],
  [...dubbelDocument.bronnen!, rechtbankNieuws],
]) {
  const kaarten = [{ ...dubbelDocument, bronnen }, andereUitspraak, uitspraak];
  for (const invoer of [kaarten, [...kaarten].reverse()]) {
    const uit = vergelijkDagrangorde(invoer, nu);
    assert.equal(uit.kandidaten, 2);
    assert.deepEqual(uit.rangorde, uitspraken.rangorde);
    assert.deepEqual(uit.score, uitspraken.score);
    assert.deepEqual(uit.tijdvolgorde, uitspraken.tijdvolgorde);
  }
}
const tweeDocumenten = { ...dubbelDocument, bronnen: [uitspraakLink, ...andereUitspraak.bronnen!] };
assert.equal(vergelijkDagrangorde([uitspraak, andereUitspraak, tweeDocumenten], nu).kandidaten, 3);

// Home en de dagrangorde leiden het ID allebei af na het verwijderen van een ongeldige eerste link.
const oudeKaart = { ...vroeg, id: undefined, bronnen: [bron("NOS", "javascript:void(0)"), ...vroeg.bronnen!] };
const opgeschoond = schoon({ items: [oudeKaart as Item] }).items[0];
const afgeleid = bewaarId(opgeschoond);
assert.equal(afgeleid, linkId(vroeg.bronnen![0].href));
const nieuwLid = { ...ander, id: "zzzzzzzz" };
const gekoppeld = vergelijkDagrangorde([oudeKaart, nieuwLid], nu, [[nieuwLid.id, afgeleid]]);
assert.equal(vergelijkDagrangorde([oudeKaart, nieuwLid], nu).kandidaten, 2);
assert.deepEqual(gekoppeld.score.ids, [nieuwLid.id]);
assert.deepEqual(gekoppeld.tijdvolgorde.ids, [nieuwLid.id]);
assert.equal(gekoppeld.groepssleutels.get(nieuwLid.id), afgeleid);
assert.equal(gekoppeld.rangorde[0].uitgevers, 2);
assert.equal(scoor(oudeKaart, nu).id, afgeleid);

// Dubbele ID's tellen eenmaal, ook wanneer beide kaarten verschillende verhalen zijn.
const zelfdeId = { ...zelfdeLink, id: "m0000000" };
for (const volgorde of [[ander, zelfdeId], [zelfdeId, ander]]) {
  const uit = vergelijkDagrangorde(volgorde, nu);
  assert.equal(uit.kandidaten, 1);
  assert.deepEqual([uit.score.ids, uit.tijdvolgorde.ids], [["m0000000"], ["m0000000"]]);
  assert.equal(uit.score.tekort, 9);
}
assert.deepEqual(vergelijkDagrangorde([ander, zelfdeId], nu).score, vergelijkDagrangorde([zelfdeId, ander], nu).score);

// Bij hetzelfde ID mogen bronlinks niet beslissen welke tekst en tijd winnen.
const nieuweVersie = Object.assign({ bronnen: [bron("NOS")] }, kaart({
  id: "gedeeld1", kop: "In Nederland betalen huurders 30 euro meer",
  samenvatting: "De huur gaat in januari omhoog.", t: nu - 5.4 * 3600e3,
}));
const oudereVersie = { ...nieuweVersie, samenvatting: "Vanaf januari gaat de huur voor deze woningen omhoog.", t: nu - 6.4 * 3600e3 };
const basisVersies = vergelijkDagrangorde([nieuweVersie, oudereVersie], nu);
assert.equal(basisVersies.kandidaten, 1);
assert.equal(basisVersies.rangorde[0].uitgevers, 1);
assert.equal(basisVersies.rangorde[0].score, 0.745);
assert.equal(basisVersies.score.woorden, woordenVan(nieuweVersie) + woordenVan({ samenvatting: oudereVersie.samenvatting }));
const versieMetExtraLink = { ...oudereVersie, bronnen: [bron("NOS"), bron("NOS", "https://nos.nl/extra")] };
for (const invoer of [
  [oudereVersie, nieuweVersie], [nieuweVersie, versieMetExtraLink], [versieMetExtraLink, nieuweVersie],
]) {
  const uit = vergelijkDagrangorde(invoer, nu);
  assert.equal(uit.kandidaten, 1);
  assert.deepEqual(uit.rangorde, basisVersies.rangorde);
  assert.deepEqual(uit.score, basisVersies.score);
  assert.deepEqual(uit.tijdvolgorde, basisVersies.tijdvolgorde);
}

const onbekend = scoor(kaart({ cat: "constructor", kop: "Kabinet vergadert" }), nu);
assert.equal(onbekend.delen.belang, 0.5);
assert.ok(Number.isFinite(onbekend.score));
assert.deepEqual(onbekend.ontbrekend, ["rubriek constructor zonder vast belang"]);
assert.ok(onbekend.uitleg.includes("impact Nederland 0.7 (Nederlandse aanduiding zonder concreet gevolg in dezelfde zin)"));

const zonderGevolg = kaart({ kop: "Kabinet vergadert", ai: "De ministers zijn bij elkaar.", samenvatting: "De vergadering is om tien uur begonnen." });
assert.equal(scoor(zonderGevolg, nu).delen.impactNederland, 0.7);
assert.equal(scoor({ ...zonderGevolg, kop: "Wereldtop komt bijeen" }, nu).delen.impactNederland, 0.3);
assert.equal(scoor({ ...zonderGevolg, ai: "In Parijs betalen reizigers 30 euro meer." }, nu).delen.impactNederland, 0.7);
for (const kop of ["In Nederland betalen huurders 30 euro meer", "Stroomstoring in Utrecht", "KNMI geeft code oranje af", "Kabinet voert strengere regels in"]) {
  assert.equal(scoor({ ...zonderGevolg, cat: "buitenland", kop }, nu).delen.impactNederland, 1);
}

// Een update telt mee voor actualiteit, populariteit bestaat niet als signaal.
const oud = scoor(kaart({ t: nu - 10 * 3600e3 }), nu);
const update = scoor(kaart({ t: nu - 10 * 3600e3, bijgewerkt: "12:30" }), nu);
assert.ok(update.delen.actualiteit > oud.delen.actualiteit);
const populair = { ...vroeg, klikken: 1e6, weergaven: 1e7 };
assert.deepEqual(scoor(populair, nu), scoor(vroeg, nu));

assert.throws(() => vergelijkDagrangorde([], NaN));
console.log("dagrangorde: tests geslaagd");
