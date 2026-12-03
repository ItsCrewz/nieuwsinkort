import { bronOpties, filterOpBron, scopeTekst } from "../src/zoek";
import { resultaatTekst } from "../src/zoek";
import assert from "node:assert/strict";
import { normaliseer, zoekItems, rangschikKoptreffers, markeerDelen, zoekFragment, begrensZoekterm, leesZoekterm, MAX_ZOEKTEKENS } from "../src/zoek";
import type { Item } from "../src/types";
import { filterNieuws, STANDAARD } from "../src/filters";

const item: Item = { cat: "buitenland", kop: "Ajax", ai: "Wedstrijd", samenvatting: "Café bij PSV", punten: ["Supporters"], bronnen: [{ site: "NOS", href: "" }], tijd: "" };
assert.equal(normaliseer("  CAFÉ,  nieuws! "), "cafe nieuws");
assert.equal(normaliseer("Straße STRAẞE"), "strasse strasse");
for (const term of ["ajax", "wedstrijd", "cafe", "supporters", "nos", "buitenland", "ajax psv", "CAFÉ"]) assert.deepEqual(zoekItems([item], term), [item], term);
assert.deepEqual(zoekItems([item], "ajax onbekend"), []);
const items = [item];
for (const term of [" ", "   ", "\t\n", "\u00a0"]) assert.equal(zoekItems(items, term), items);
assert.equal(zoekItems(items, ""), items);
for (const term of ["!!!", "😀", " ! 😀 ", "...", "?!", "-"]) assert.deepEqual(zoekItems(items, term), []);
for (const term of ["\u200b", "\u200c", "\u200d", "\ufeff", "\u2060", " \u200b\ufeff ", "\u00ad"]) {
  assert.deepEqual(zoekItems(items, term), [], term);
  assert.deepEqual(zoekItems(items, term, "of"), [], term);
}
assert.deepEqual(zoekItems(items, "!!!CAFÉ 😀"), [item]);
assert.deepEqual(zoekItems(items, "CA\u200bFÉ"), [item]);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "cafe" } as Item], "Café" ).length, 1);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "test" } as Item], "onbekend"), []);
const veranderlijk: Item = { ...item, punten: ["oud punt"], bronnen: [{ site: "Oude bron", href: "" }] };
assert.deepEqual(zoekItems([veranderlijk], "oude bron"), [veranderlijk]);
veranderlijk.bronnen![0].site = "Nieuwe bron";
assert.deepEqual(zoekItems([veranderlijk], "oude bron"), []);
assert.deepEqual(zoekItems([veranderlijk], "nieuwe bron"), [veranderlijk]);
veranderlijk.punten![0] = "nieuw punt";
assert.deepEqual(zoekItems([veranderlijk], "nieuw punt"), [veranderlijk]);
veranderlijk.kop = "Gewijzigde kop";
assert.deepEqual(zoekItems([veranderlijk], "gewijzigde kop"), [veranderlijk]);
assert.deepEqual(zoekItems([{ ...veranderlijk, kop: "Verse data" }], "verse data" ).length, 1);
const politiek = { cat: "nl", kop: "Politiek debat" } as Item;
const katten = { cat: "nl", kop: "Katten in het asiel", samenvatting: "Zeven kat-vriendelijke acties" } as Item;
assert.deepEqual(zoekItems([politiek, katten], "kat"), [katten]);
assert.deepEqual(zoekItems([politiek], "kat"), []);
assert.deepEqual(zoekItems([politiek, katten], "Pol"), [politiek]);
assert.deepEqual(zoekItems([katten], "kat asiel"), [katten]);
assert.deepEqual(zoekItems([katten], "kat debat"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Top 100 van 2026" } as Item], "20"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Top 20 van 2026" } as Item], "20"), [{ cat: "nl", kop: "Top 20 van 2026" }]);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Top 100 van 2026" } as Item], "00"), []);
// Lettervarianten werken in beide richtingen, ook met hoofdletters en zoekopties (#1459).
for (const [origineel, gewoon] of [["Solskjær", "Solskjaer"], ["Łódź", "Lodz"], ["Søren", "Soren"], ["Straße", "Strasse"], ["Đorđe", "Dorde"], ["Café", "Cafe"]]) {
  const varianten = [origineel, gewoon].map((naam) => ({ cat: "nl", kop: `${naam} wint` } as Item));
  for (const term of [origineel, gewoon, origineel.toUpperCase(), gewoon.toUpperCase()]) {
    assert.deepEqual(zoekItems(varianten, term), varianten, term);
    assert.deepEqual(zoekItems(varianten, `${term} wint`, "alle", false, true), varianten, term);
    assert.deepEqual(zoekItems(varianten, `${term} -wint`), [], term);
  }
  assert.deepEqual(zoekItems(varianten, `${gewoon} verliest`), []);
  assert.deepEqual(zoekItems(varianten, `${gewoon}x`), []);
}
// Apostroffen binnen namen vervallen zonder woordgrenzen te verliezen.
const namen = ["ONeill", "O'Neill", "O’Neill"].map((naam) => ({ cat: "nl", kop: `${naam} wint` } as Item));
for (const term of ["oneill", "O'NEILL", "o’neill", '"o’neill wint"', "wint oneill"]) assert.deepEqual(zoekItems(namen, term), namen, term);
for (const term of ["neill", "oneill oneill", "oneill verliest"]) assert.deepEqual(zoekItems(namen, term), [], term);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "MacO’Neill wint" } as Item], "oneill"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "O Neill wint" } as Item], "oneill"), []);
assert.deepEqual(markeerDelen("O’Neill wint", "oneill"), [{ tekst: "O’Neill", markeer: true }, { tekst: " wint", markeer: false }]);
// Koppeltekenvarianten (#811)
const corona = { cat: "nl", kop: "Nieuwe corona-maatregelen", samenvatting: "Het kabinet overlegt" } as Item;
const coronaSamen = { cat: "nl", kop: "Coronamaatregelen verlengd" } as Item;
const verspreid = { cat: "nl", kop: "Corona in het ziekenhuis", samenvatting: "Nieuwe maatregelen volgen" } as Item;
assert.deepEqual(zoekItems([corona, coronaSamen, verspreid], "coronamaatregelen"), [corona, coronaSamen]);
assert.deepEqual(zoekItems([corona, coronaSamen, verspreid], "corona-maatregelen"), [corona, coronaSamen]);
assert.deepEqual(zoekItems([corona, coronaSamen, verspreid], "corona maatregelen"), [corona, verspreid]);
assert.deepEqual(zoekItems([corona, coronaSamen], "coronamaatr"), [corona, coronaSamen]);
assert.deepEqual(zoekItems([corona], "corona-maatregelen kabinet"), [corona]);
assert.deepEqual(zoekItems([corona], "corona-maatregelen ajax"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Corona", ai: "maatregelen" } as Item], "corona-maatregelen"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "E-mail hack" } as Item], "email"), [{ cat: "nl", kop: "E-mail hack" }]);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Café-terras" } as Item], "cafeterras"), [{ cat: "nl", kop: "Café-terras" }]);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Zuid-Holland" } as Item], "holland"), [{ cat: "nl", kop: "Zuid-Holland" }]);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Zuid Holland" } as Item], "zuidholland"), []);
for (const schrijfwijze of ["Café-terras", "Cafe\u0301-terras"]) {
  const terras = { cat: "nl", kop: schrijfwijze } as Item;
  assert.deepEqual(zoekItems([terras], "cafeterras"), [terras]);
  assert.deepEqual(zoekItems([{ cat: "nl", kop: "cafeterras" } as Item], schrijfwijze).length, 1);
}

// De zoekrangschikking behoudt de volledige publicatietijd, ook over middernacht.
{
  const gisteren = { cat: "nl", kop: "Ajax gisteren", tijd: "23:00", t: Date.parse("2026-01-01T22:00:00Z") } as Item;
  const vandaag = { cat: "nl", kop: "Ajax vandaag", tijd: "08:00", t: Date.parse("2026-01-02T07:00:00Z") } as Item;
  const zonderKloktijd = { cat: "nl", kop: "Ajax later", t: Date.parse("2026-01-02T08:00:00Z") } as Item;
  const tekst = { cat: "nl", kop: "Ander nieuws", ai: "Ajax", t: Date.parse("2026-01-02T09:00:00Z") } as Item;
  const lijst = [gisteren, tekst, vandaag, zonderKloktijd];
  for (const [sort, verwacht] of [["nieuw", [zonderKloktijd, vandaag, gisteren, tekst]], ["oud", [gisteren, vandaag, zonderKloktijd, tekst]]] as const) {
    const gefilterd = filterNieuws(lijst, { ...STANDAARD, tijd: "alles", sort }, 0, "2026-01-02T10:00:00Z", true).items;
    assert.deepEqual(rangschikKoptreffers(zoekItems(gefilterd, "ajax"), "ajax"), verwacht);
  }
}
for (const leesteken of [",", ";", "/", "(", ")", "."]) {
  assert.deepEqual(zoekItems([corona], `corona-maatregelen${leesteken}kabinet`), [corona]);
  assert.deepEqual(zoekItems([corona], `kabinet${leesteken}corona-maatregelen`), [corona]);
  assert.deepEqual(zoekItems([verspreid], `corona-maatregelen${leesteken}ziekenhuis`), []);
}
const jaar = (kop: string) => ({ cat: "nl", kop } as Item);
const [j24, j240, j12024] = [jaar("Verkiezingen 2024"), jaar("Prijs 20240 euro"), jaar("Code 12024")];
assert.deepEqual(zoekItems([j24, j240, j12024], "2024"), [j24]);
assert.deepEqual(zoekItems([j24, j240], "20240"), [j240]);
const cafe2024 = jaar("Café 2024, groot");
assert.deepEqual(zoekItems([cafe2024, jaar("Café 20240")], "2024 CAFÉ"), [cafe2024]);
assert.deepEqual(zoekItems([jaar("Verkiezingen in 2024")], "2024 verkie").length, 1);
assert.deepEqual(zoekItems([jaar("Groei 2024.")], "2024").length, 1);
const [decimaal, langerDecimaal, nulDecimaal] = [jaar("Temperatuur 3,5 graden"), jaar("Temperatuur 3,55 graden"), jaar("Temperatuur 3,50 graden")];
assert.deepEqual(zoekItems([decimaal, langerDecimaal, nulDecimaal], "3,5"), [decimaal]);
const kop = (k: string) => ({ cat: "nl", kop: k }) as Item;
const markt = kop("Drukte op de markt"), beide = kop("Mark bezoekt de markt"), brand = kop("Brand bij brand");
assert.deepEqual(zoekItems([markt, beide], "mark markt"), [beide]);
assert.deepEqual(zoekItems([markt, beide], "markt mark"), [beide]);
assert.deepEqual(zoekItems([markt, brand, kop("Een brand")], "brand brand"), [brand]);
const brandAfkorting = kop("Brand o.a. in Gent"), marktAfkorting = kop("Markt in de V.S.");
assert.deepEqual(zoekItems([brandAfkorting], "brand brand"), []);
assert.deepEqual(zoekItems([marktAfkorting], "mark markt"), []);
assert.deepEqual(zoekItems([brandAfkorting], "brand oa"), [brandAfkorting]);
assert.deepEqual(zoekItems([marktAfkorting], "markt vs"), [marktAfkorting]);
assert.deepEqual(zoekItems([marktAfkorting], "vs v.s."), []);
// korte term die op meerdere woorden past: volgorde van termen maakt niet uit
const mar = kop("Markt en Maria");
for (const q of ["mar maria", "maria mar", "mar markt", "markt mar"]) assert.deepEqual(zoekItems([mar], q), [mar], q);
assert.deepEqual(zoekItems([mar], "mar mar mar"), []);
assert.deepEqual(zoekItems([{ cat: "nl", kop: "Café", ai: "café-eigenaar" } as Item], "cafe cafe"), [{ cat: "nl", kop: "Café", ai: "café-eigenaar" }]);
const talen = ["C++", "C#", "C", "Cursus café"].map((kop) => ({ cat: "tech", kop }) as Item);
for (const [term, verwacht] of [["C++", 0], ["c#", 1], ["C", 2]] as const) {
  assert.deepEqual(zoekItems(talen.slice(0, 3), term), [talen[verwacht]], term);
}
assert.deepEqual(zoekItems(talen, "curs cafe"), [talen[3]]);
assert.deepEqual(zoekItems([{ cat: "tech", kop: "Nieuws over C++, en C#." } as Item], "C++ C#").length, 1);
assert.equal(normaliseer("C++/C#; café-nieuws"), "c++ c# cafe nieuws");
assert.equal(normaliseer("+++ ###"), "");
assert.deepEqual(zoekItems([talen[0]], "C++ C++"), []);
assert.deepEqual(zoekItems([{ cat: "tech", kop: "C++ en C++" } as Item], "C++ C++").length, 1);
// Samenspel #811 met #809
assert.deepEqual(zoekItems([kop("Brand-preventie")], "brand brand"), []);
assert.deepEqual(zoekItems([kop("corona-maatregelen")], "corona coronamaatregelen"), []);
assert.deepEqual(zoekItems([kop("Zuid-Holland en corona-maatregelen")], "holland coronamaatr").length, 1);
// Lettervarianten (#735): zoekterm en tekst, ongeacht hoofdletters.
const soren = { cat: "nl", kop: "Søren Kierkegaard herdacht", samenvatting: "Lech Wałęsa en Łukasz bij Æbleskiver-feest" } as Item;
for (const term of ["Soren", "SØREN", "søren", "lukasz", "ŁUKASZ", "walesa", "Wałęsa", "aebleskiver", "Æbleskiver", "soren kierkegaard"]) assert.deepEqual(zoekItems([soren], term), [soren], term);
for (const term of ["sren", "oren", "ukasz", "bleskiver", "soren jansen"]) assert.deepEqual(zoekItems([soren], term), [], term);
assert.equal(normaliseer("Ørsted ŁÓDŹ Æon"), "orsted lodz aeon");
// De klinkertekens onderscheiden woorden en blijven bij canonieke normalisatie behouden.
for (const [eerste, tweede] of [["कल", "काल"], ["عَلَم", "عِلْم"]]) {
  const artikelen = [eerste, tweede].map((kop) => ({ cat: "nl", kop } as Item));
  assert.notEqual(normaliseer(eerste), normaliseer(tweede));
  assert.deepEqual(zoekItems(artikelen, eerste), [artikelen[0]]);
  assert.deepEqual(zoekItems(artikelen, tweede), [artikelen[1]]);
}
assert.equal(normaliseer("José"), normaliseer("Jose\u0301"));
// Minder normalisatiewerk (#663): alleen de zoekterm en gewijzigde berichten worden opnieuw verwerkt.
{
  const N = 50;
  const lijst: Item[] = Array.from({ length: N }, (_, i) => ({ cat: "nl", kop: `Kop ${i} café`, ai: `Uitleg ${i}`, bronnen: [{ site: "NOS", href: "" }] }) as Item);
  const orig = String.prototype.normalize;
  let n = 0;
  String.prototype.normalize = function (this: string, ...a: []) { n++; return orig.apply(this, a); };
  try {
    zoekItems(lijst, "k"); const eerste = n;
    n = 0; zoekItems(lijst, "ko"); const term = n;
    n = 0; zoekItems(lijst, "kop"); assert.equal(n, term);
    lijst[3].kop = "Nieuwe kop";
    n = 0; zoekItems(lijst, "kop");
    assert.ok(n > term);
    assert.equal(eerste - term, N * (n - term));
  } finally { String.prototype.normalize = orig; }
}
assert.deepEqual(markeerDelen("Café en cafe\u0301", "cafe"), [{ tekst: "Café", markeer: true }, { tekst: " en ", markeer: false }, { tekst: "cafe\u0301", markeer: true }]);
assert.deepEqual(markeerDelen("Ajax tegen PSV en ajax", "psv AJAX"), [{ tekst: "Ajax", markeer: true }, { tekst: " tegen ", markeer: false }, { tekst: "PSV", markeer: true }, { tekst: " en ", markeer: false }, { tekst: "ajax", markeer: true }]);
assert.deepEqual(markeerDelen("(test)*", "(test)*"), [{ tekst: "(", markeer: false }, { tekst: "test", markeer: true }, { tekst: ")*", markeer: false }]);
assert.deepEqual(markeerDelen("veilig", "(*"), [{ tekst: "veilig", markeer: false }]);
assert.deepEqual(markeerDelen("Debat over Onderwijs in Nederland, de toekomst", "de"), [{ tekst: "De", markeer: true }, { tekst: "bat over Onderwijs in Nederland, ", markeer: false }, { tekst: "de", markeer: true }, { tekst: " toekomst", markeer: false }]);
console.log("zoek: tests geslaagd");

for (const [aantal, tekst] of [[0, "0 resultaten"], [1, "1 resultaat"], [2, "2 resultaten"]] as const) {
  assert.equal(resultaatTekst(aantal), tekst);
}

// Woordgroepen tussen aanhalingstekens (#634)
{
  const naast = { cat: "nl", kop: "Max Verstappen wint opnieuw" } as Item;
  const ver = { cat: "nl", kop: "Max wint, Verstappen kijkt toe" } as Item;
  const velden = { cat: "nl", kop: "Max", ai: "Verstappen wint" } as Item;
  const café = { cat: "nl", kop: "Het Café Zoë opent" } as Item;
  assert.deepEqual(zoekItems([naast, ver, velden], "max verstappen"), [naast, ver, velden]);
  assert.deepEqual(zoekItems([naast, ver, velden], '"max verstappen"'), [naast]);
  assert.deepEqual(zoekItems([naast, ver, velden], '"MAX Verstappen"'), [naast]);
  assert.deepEqual(zoekItems([café], '"cafe zoe"'), [café]);
  assert.deepEqual(zoekItems([café], "“café zoë”"), [café]);
  assert.deepEqual(zoekItems([naast, ver], '"max verstappen" wint'), [naast]);
  assert.deepEqual(zoekItems([naast, ver], '"max verstappen" kijkt'), []);
  assert.deepEqual(zoekItems([naast], '"max verstappen" "wint opnieuw"'), [naast]);
  assert.deepEqual(zoekItems([naast], '"max verstappen" "opnieuw wint"'), []);
  assert.deepEqual(zoekItems([naast, ver], 'max "verstappen'), [naast, ver]);
  assert.deepEqual(zoekItems([naast], 'max verstappen"'), [naast]);
  assert.deepEqual(zoekItems([naast], '""'), []);
  assert.deepEqual(zoekItems([naast], '"" max'), [naast]);
}

// Koptreffers voor teksttreffers (#1010); binnen een groep blijft de invoervolgorde.
{
  const tekst1 = { cat: "nl", kop: "Iets anders", samenvatting: "Over Ajax" } as Item;
  const kop1 = { cat: "nl", kop: "Ajax wint" } as Item;
  const tekst2 = { cat: "nl", kop: "Nog iets", ai: "ajax weer" } as Item;
  const kop2 = { cat: "nl", kop: "Ajax verliest" } as Item;
  const lijst = [tekst1, kop1, tekst2, kop2];
  assert.deepEqual(rangschikKoptreffers(zoekItems(lijst, "ajax"), "ajax"), [kop1, kop2, tekst1, tekst2]);
  assert.equal(rangschikKoptreffers(lijst, ""), lijst);
  assert.equal(rangschikKoptreffers(lijst, "  "), lijst);
  assert.deepEqual(rangschikKoptreffers([tekst1, tekst2], "ajax"), [tekst1, tekst2]);
  assert.deepEqual(rangschikKoptreffers([tekst1, kop1], "ajax"), [kop1, tekst1]);
}

// Lengtegrens (#1051): grote plakinvoer blijft snel en splitst geen surrogaatparen.
{
  assert.equal(MAX_ZOEKTEKENS, 200);
  assert.equal(begrensZoekterm("ajax"), "ajax");
  assert.equal(begrensZoekterm("a".repeat(500)).length, 200);
  const paar = "a".repeat(199) + "😀😀";
  assert.equal(begrensZoekterm(paar), "a".repeat(199));
  assert.equal(begrensZoekterm("a".repeat(198) + "😀😀"), "a".repeat(198) + "😀");
  assert.equal(leesZoekterm("?q=" + "b".repeat(1000)).length, 200);
  const start = Date.now();
  const enorm = "ajax" + " ".repeat(1_000_000) + "onbekend";
  assert.deepEqual(zoekItems([item], enorm), [item]);
  assert.ok(markeerDelen("Ajax wint", enorm).length > 0);
  assert.ok(rangschikKoptreffers([item, item], enorm).length === 2);
  assert.ok(Date.now() - start < 2000);
  assert.deepEqual(zoekItems([item], "café ajax"), [item]);
  assert.deepEqual(zoekItems([item], '"ajax" nos'), [item]);
}

// Uitsluitterm (#1166)
{
  const a = { cat: "nl", kop: "Verkiezing in Nederland" } as Item;
  const b = { cat: "nl", kop: "Verkiezing in Amerika" } as Item;
  const c = { cat: "nl", kop: "Verkiezingen in Ámerikaanse staat" } as Item;
  const d = { cat: "nl", kop: "Zomer in Amerika" } as Item;
  const e = { cat: "nl", kop: "Verkiezing Noord-Amerika" } as Item;
  assert.deepEqual(zoekItems([a, b, c, d, e], "verkiezing -amerika"), [a]);
  assert.deepEqual(zoekItems([a, b, c, d], "VERKIEZING -ÁMERIKA"), [a]);
  assert.deepEqual(zoekItems([a, b], "verkiezing -merika"), [a, b]);
  assert.deepEqual(zoekItems([a, b], "verkiezing -"), [a, b]);
  assert.deepEqual(zoekItems([a, b], "- verkiezing"), [a, b]);
  assert.deepEqual(zoekItems([a, b, d], "-amerika"), [a]);
  assert.deepEqual(zoekItems([a, b], "-"), []);
  assert.deepEqual(zoekItems([a, b], "-!!!"), []);
  const vs = { cat: "nl", kop: "Reis naar de V-S" } as Item;
  assert.deepEqual(zoekItems([vs, a], "v-s"), [vs]);
  assert.deepEqual(zoekItems([{ cat: "nl", kop: "Corona-maatregelen" } as Item], "corona-maatregelen").length, 1);
  assert.equal(markeerDelen("Verkiezing in Amerika", "verkiezing -amerika").filter((x) => x.markeer).map((x) => x.tekst).join(), "Verkiezing");
}

// Duizendtallen (#1215)
{
  const k = (kop: string) => ({ cat: "nl", kop }) as Item;
  const vindt = (kop: string, q: string) => zoekItems([k(kop)], q).length === 1;
  for (const v of ["1.000", "1 000", "1 000", "1 000", "1000"]) for (const q of ["1000", "1.000", "1 000", "1 000"]) assert.ok(vindt(`Prijs ${v} euro`, q), `${v} ~ ${q}`);
  assert.equal(normaliseer("1.000.000"), "1000000");
  assert.ok(vindt("Bedrag 1.000,50", "1000,50") && vindt("Bedrag 1000,50", "1.000,50"));
  assert.ok(vindt("Aantal 1.000.000", "1000000"));
  for (const q of ["1000", "1.000"]) for (const kop of ["10000", "1.0000", "1.5", "1.500", "1 000 000"]) assert.ok(!vindt(`Aantal ${kop}`, q), `${q} !~ ${kop}`);
  assert.ok(!vindt("Aantal 1.500", "1.5") && !vindt("Aantal 1.5", "1.500") && vindt("Aantal 1.500", "1500"));
  assert.ok(vindt("Router 192.168.1.1", "192.168.1.1") && vindt("Versie 1.2.3", "1.2.3") && vindt("iOS 17.2", "ios 17.2"));
  assert.ok(vindt("Maar 3,5 procent", "3,5") && vindt("Er waren 1.000.", "1000"));
  assert.ok(!vindt("Aantal 1.000 doden", "-doden") && vindt("Aantal 1.000 en meer", "-doden") && vindt("Er waren 1.000 doden", '"1000 doden"'));
  assert.equal(markeerDelen("Prijs 1.000 euro", "1000").filter((x) => x.markeer).map((x) => x.tekst).join(), "1.000");
  assert.equal(markeerDelen("Prijs 1 000 euro", "1.000").filter((x) => x.markeer).map((x) => x.tekst).join(), "1 000");
  assert.equal(markeerDelen("Prijs 10000 euro", "1000").filter((x) => x.markeer).length, 0);
}

// Zoekfragment (#1313)
{
  const it = { cat: "nl", kop: "Kabinet valt", ai: "Korte kern", samenvatting: "Lange uitleg over de formatie en het kabinet", punten: ["Eerste punt", "De begroting <b>wijzigt</b> sterk"], bronnen: [{ site: "NOS", href: "https://nos.nl/x" }] } as unknown as Item;
  const tekst = (f: ReturnType<typeof zoekFragment>) => f!.delen.map((d) => d.tekst).join("");
  const f = zoekFragment(it, "begroting")!;
  assert.equal(f.label, "Punt");
  assert.deepEqual(f.delen.filter((d) => d.markeer).map((d) => d.tekst), ["begroting"]);
  assert.equal(zoekFragment(it, "formatie")!.label, "Samenvatting");
  assert.equal(zoekFragment(it, "kabinet"), null); // koptreffer: geen dubbel fragment
  assert.equal(zoekFragment(it, "  "), null);
  assert.equal(zoekFragment(it, "bestaatniet"), null);
  assert.equal(zoekFragment(it, "nos")!.label, "Bron");
  assert.ok(tekst(zoekFragment(it, "wijzigt")!).includes("<b>wijzigt</b>")); // letterlijke tekst
  assert.equal(zoekFragment(it, "begroting sterk")!.delen.filter((d) => d.markeer).length, 2);
  assert.equal(zoekFragment({ cat: "nl", kop: "Kop" } as Item, "iets"), null); // ontbrekende velden
  const lang = { cat: "nl", kop: "Kop", samenvatting: "woord ".repeat(300) + "zeldzaam " + "woord ".repeat(300) } as Item;
  const l = zoekFragment(lang, "zeldzaam", [lang.kop])!;
  assert.ok(tekst(l).length <= 130 && tekst(l).startsWith("…") && tekst(l).endsWith("…") && l.delen.some((d) => d.markeer));
}

// Rubriek Formule 1 is ook op de afkorting F1 vindbaar (#1304).
{
  const f1 = { cat: "f1", kop: "Verstappen wint in Monza" } as Item;
  const sport = { cat: "sport", kop: "Ajax wint thuis" } as Item;
  const nl = { cat: "nl", kop: "Kabinet overlegt" } as Item;
  const alle = [f1, sport, nl];
  assert.deepEqual(zoekItems(alle, "F1"), [f1]);
  assert.deepEqual(zoekItems(alle, "f1"), [f1]);
  assert.deepEqual(zoekItems(alle, "Formule 1"), [f1]);
  assert.deepEqual(zoekItems(alle, "F1 verstappen"), [f1]);
  assert.deepEqual(zoekItems(alle, "F1 onbekend"), []);
  assert.deepEqual(zoekItems(alle, "formule"), [f1]);
  assert.deepEqual(zoekItems(alle, "form"), [f1]);
}

// Bronkeuze (#1364): alleen bronvelden tellen; samengevoegde berichten blijven vindbaar.
{
  const sl = (_: Item, b: { site: string }) => "nl|" + b.site.toLowerCase().replace(/\s+/g, "");
  const a = { cat: "nl", kop: "Nieuws van NU.nl", bronnen: [{ site: "NOS", href: "" }], tijd: "" } as Item;
  const b = { cat: "nl", kop: "Storm", bronnen: [{ site: "NU.nl", href: "" }, { site: "NOS", href: "" }], tijd: "" } as Item;
  const c = { cat: "nl", kop: "Anders", bronnen: [{ site: "nos", href: "" }], tijd: "" } as Item;
  const opties = bronOpties([a, b, c], sl);
  assert.deepEqual(opties.map((o) => [o.sleutel, o.aantal]), [["nl|nos", 3], ["nl|nu.nl", 1]]);
  assert.deepEqual(filterOpBron([a, b, c], "nl|nu.nl", sl), [b]);
  assert.deepEqual(zoekItems(filterOpBron([a, b, c], "nl|nu.nl", sl), "nu.nl"), [b]);
  assert.deepEqual(zoekItems(filterOpBron([a, b, c], "nl|nos", sl), "nu.nl"), [a, b]);
  assert.deepEqual(filterOpBron([a, b], "", sl), [a, b]);
  assert.deepEqual(zoekItems(filterOpBron([a, b, c], "nl|weg", sl), "storm"), []);
  assert.match(scopeTekst({ rubriek: "Home", zonderPolitiek: false, tijd: "Vandaag", bronnenUit: 0, bron: "NOS" }), /alleen bron NOS$/);
}

// Hele woorden (#1362): standaard woordbegin, aan = exact woord.
{
  const kop = (k: string) => ({ cat: "nl", kop: k } as Item);
  const kat = kop("De kat slaapt"), katten = kop("Katten in Amsterdam"), leesteken = kop("Kat, hond en muis"), accent = kop("Kát op dak"), samen = kop("Kat-en-muisspel");
  const alle = [kat, katten, leesteken, accent];
  assert.deepEqual(zoekItems(alle, "kat"), alle);
  assert.deepEqual(zoekItems(alle, "kat", "alle", false, false), alle);
  assert.deepEqual(zoekItems(alle, "kat", "alle", false, true), [kat, leesteken, accent]);
  assert.deepEqual(zoekItems(alle, "KAT slaapt", "alle", false, true), [kat]);
  assert.deepEqual(zoekItems(alle, "kat muis", "of", false, true), [kat, leesteken, accent]);
  assert.deepEqual(zoekItems(alle, "kat -hond", "alle", false, true), [kat, accent]);
  assert.deepEqual(zoekItems(alle, "kat -hond"), [kat, katten, accent]);
  assert.deepEqual(zoekItems([kop("Katten")], "kat", "alle", true, true), []);
  assert.deepEqual(zoekItems([kop("De kat")], "kat", "alle", true, true).length, 1);
  assert.deepEqual(zoekItems([samen], "kat", "alle", false, true).length, 1);
  assert.deepEqual(zoekItems([kop("Corona-maatregelen"), kop("Coronamaatregelen versoepeld")], "coronamaatregelen", "alle", false, true).length, 2);
  assert.deepEqual(zoekItems([kop("Coronamaatregelen")], "corona", "alle", false, true), []);
  assert.deepEqual(zoekItems([kop("Katten"), kop("De kat")], "kat", "alle", false, true).length, 1);
  assert.deepEqual(rangschikKoptreffers([{ ...katten, kop: "Iets", samenvatting: "kat" } as Item, kat], "kat", "alle", true), [kat, { ...katten, kop: "Iets", samenvatting: "kat" }]);
  assert.deepEqual(zoekItems([kop("Rust 2024"), kop("Rust 20240")], "2024", "alle", false, true).length, 1);
  // Markering en fragment volgen de keuze ook (#1362).
  const gem = (d: { tekst: string; markeer: boolean }[]) => d.filter((x) => x.markeer).map((x) => x.tekst);
  assert.deepEqual(gem(markeerDelen("Katten en kat", "kat", true)), ["kat"]);
  assert.deepEqual(gem(markeerDelen("Katten en kat", "kat")), ["Kat", "kat"]);
  assert.deepEqual(gem(markeerDelen("東京都", "東京", true)), ["東京"]);
  const kfr = { cat: "nl", kop: "Katten in Amsterdam", samenvatting: "Rustig", punten: ["de kat slaapt"] } as unknown as Item;
  const fr = zoekFragment(kfr, "kat", [kfr.kop], 120, true)!;
  assert.equal(fr.label, "Punt");
  assert.deepEqual(gem(fr.delen), ["kat"]);
  assert.equal(zoekFragment(kfr, "kat", [kfr.kop], 120), null);
}
