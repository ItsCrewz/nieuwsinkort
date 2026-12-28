import assert from "node:assert/strict";
import "./tabs.test";
import { aantalExtra, filterNieuws, filterVideos, samengevoegd, sites, tijdstip, STANDAARD, type Filters } from "../src/filters";
import { midnight } from "../src/tijd";
import type { Item } from "../src/types";

const originalNow = Date.now;
Date.now = () => Date.parse("2026-10-29T00:30:00+01:00");
try {
  const item = (kop: string, tijd: string, sites = ["NOS"]): Item => ({
    kop, tijd, cat: "nl", ai: "", samenvatting: "", punten: [],
    bronnen: sites.map((site) => ({ site, href: `https://example.nl/video/${kop}` })),
  });
  const items = [item("gisteren", "23:50", ["NOS", "RTL"]), item("zonder tijd", ""),
    item("nieuw", "00:20"), item("gelijk", "00:20"), item("oud", "9.05")];
  const sorteer = (sort: Filters["sort"], extra: Partial<Filters> = {}) =>
    filterNieuws(items, { ...STANDAARD, tijd: "alles", sort, ...extra }, 0, undefined, true).items.map((it) => it.kop);
  assert.deepEqual(sorteer("nieuw"), ["nieuw", "gelijk", "gisteren", "oud", "zonder tijd"]);
  assert.deepEqual(sorteer("oud"), ["oud", "gisteren", "nieuw", "gelijk", "zonder tijd"]);
  assert.deepEqual(sorteer("bronnen"), ["gisteren", "nieuw", "gelijk", "oud", "zonder tijd"]);
  assert.deepEqual(items.map((it) => it.kop), ["gisteren", "zonder tijd", "nieuw", "gelijk", "oud"]);
  assert.deepEqual(sorteer("oud", { tijd: "1u", cats: ["nl"], regio: ["nl"], video: true, samen: true }), ["gisteren"]);
  assert.deepEqual(sorteer("oud", { cats: ["tech"] }), []);
  assert.equal(aantalExtra(STANDAARD, true), 0);
  for (const sort of ["oud", "bronnen"] as const) {
    assert.equal(aantalExtra({ ...STANDAARD, sort }, true), 1);
    const f: Filters = { ...STANDAARD, sort, cats: ["nl"], regio: ["nl"], video: true, samen: true };
    assert.equal(aantalExtra(f, true), 5);
    assert.equal(aantalExtra(f, false), 4);
  }
  console.log("✓ sorteervolgorde, middernacht, gelijke/ontbrekende tijden, gecombineerde filters en filterteller");
} finally {
  Date.now = originalNow;
}

const t = (naam: string, fn: () => void) => { fn(); console.log("✓", naam); };
const metNu = (nu: string, fn: () => void) => {
  Date.now = () => Date.parse(nu);
  try { fn(); } finally { Date.now = originalNow; }
};
const bericht = (kop: string, tijd: string): Item => ({
  kop, tijd, cat: "nl", ai: "", samenvatting: "", punten: [], bronnen: [],
});

t("meerdere bronnen telt unieke niet-lege uitgevers en behoudt de sortering", () => {
  const met = (kop: string, tijd: string, namen: string[]): Item => ({ ...bericht(kop, tijd), bronnen: namen.map((site) => ({ site, href: "https://example.nl/" })) });
  const dubbel = met("dubbel", "11:00", ["NOS", "NOS"]);
  const leeg = met("leeg", "10:00", ["NOS", "", "   "]);
  const twee = met("twee", "09:00", ["NOS", "RTL"]);
  const ontbreekt = { ...bericht("ontbreekt", "08:00"), bronnen: undefined } as unknown as Item;
  const items = [dubbel, leeg, twee, ontbreekt];
  assert.deepEqual(items.map(sites), [1, 1, 2, 0]);
  assert.deepEqual(items.map(samengevoegd), [false, false, true, false]);
  const filter = (extra: Partial<Filters>) => filterNieuws(items, { ...STANDAARD, tijd: "alles", ...extra }, 0, "2026-10-30T12:00:00+01:00", true);
  assert.deepEqual(filter({ samen: true }).items, [twee]);
  assert.equal(filter({ samen: true }).per.alles, 1);
  assert.deepEqual(filter({}).items, items);
  assert.deepEqual(filter({ sort: "bronnen" }).items, [twee, dubbel, leeg, ontbreekt]);
  assert.equal(dubbel.bronnen.length, 2);
});

t("middernacht gebruikt de offset van middernacht op beide wisseldagen", () => {
  assert.equal(midnight(Date.parse("2026-10-25T10:00:00+01:00")), Date.parse("2026-10-24T22:00:00Z"));
  assert.equal(midnight(Date.parse("2026-03-29T10:00:00+02:00")), Date.parse("2026-03-28T23:00:00Z"));
});

t("lokale berichttijden volgen beide klokwisselingen en de vorige kalenderdag", () => {
  const gevallen = [
    ["2026-03-29T01:50:00+01:00", "01:30", "2026-03-29T01:30:00+01:00"],
    ["2026-03-29T04:00:00+02:00", "01:30", "2026-03-29T01:30:00+01:00"],
    ["2026-03-29T04:00:00+02:00", "03:30", "2026-03-29T03:30:00+02:00"],
    ["2026-03-30T00:10:00+02:00", "23:30", "2026-03-29T23:30:00+02:00"],
    ["2026-10-25T01:50:00+02:00", "01:30", "2026-10-25T01:30:00+02:00"],
    ["2026-10-25T04:00:00+01:00", "01:30", "2026-10-25T01:30:00+02:00"],
    ["2026-10-25T04:00:00+01:00", "03:30", "2026-10-25T03:30:00+01:00"],
    ["2026-10-26T00:10:00+01:00", "23:30", "2026-10-25T23:30:00+01:00"],
    ["2026-10-30T00:10:00+01:00", "23:30", "2026-10-29T23:30:00+01:00"],
    ["2026-10-30T10:00:00+01:00", "10:20", "2026-10-30T10:20:00+01:00"],
    ["2026-10-30T10:00:00+01:00", "10:21", "2026-10-29T10:21:00+01:00"],
    ["2026-10-25T04:00:00+01:00", "02:30", "2026-10-25T02:30:00+01:00"],
    ["2026-10-25T02:45:00+02:00", "02:40", "2026-10-25T02:40:00+02:00"],
    ["2026-10-25T02:45:00+01:00", "02:40", "2026-10-25T02:40:00+01:00"],
    ["2026-10-25T02:10:00+02:00", "02:30", "2026-10-25T02:30:00+02:00"],
    ["2026-10-25T02:10:00+01:00", "02:50", "2026-10-25T02:50:00+02:00"],
  ];
  for (const [gen, klok, verwacht] of gevallen) assert.equal(tijdstip(klok, Date.parse(gen)), Date.parse(verwacht), `${gen} ${klok}`);
  assert.equal(tijdstip("02:30", Date.parse("2026-03-29T04:00:00+02:00")), null);
});

t("tweede winteruur blijft binnen het laatste uur", () => {
  metNu("2026-10-25T02:10:00+01:00", () => {
    const items = [bericht("ouder", "01:50"), bericht("vers", "02:50")];
    assert.deepEqual(filterNieuws(items, { ...STANDAARD, tijd: "1u" }, 0, new Date(Date.now()).toISOString(), true).items.map((it) => it.kop), ["vers"]);
  });
  metNu("2026-10-25T02:45:00+01:00", () => {
    const items = [bericht("vers", "02:40")];
    assert.deepEqual(filterNieuws(items, { ...STANDAARD, tijd: "1u" }, 0, new Date(Date.now()).toISOString(), true).items.map((it) => it.kop), ["vers"]);
  });
});

t("nieuwsfilters en sortering gebruiken de offset van het bericht", () => {
  for (const [nu, oud, nieuw] of [
    ["2026-03-29T04:00:00+02:00", "01:50", "03:10"],
    ["2026-10-25T04:00:00+01:00", "02:50", "03:10"],
  ]) {
    metNu(nu, () => {
      const items = [bericht("oud", oud), bericht("nieuw", nieuw)];
      assert.deepEqual(filterNieuws(items, { ...STANDAARD, tijd: "alles" }, 0, nu, true).items.map((it) => it.kop), ["nieuw", "oud"]);
      assert.deepEqual(filterNieuws(items, { ...STANDAARD, tijd: "1u" }, 0, nu, true).items.map((it) => it.kop), ["nieuw"]);
    });
  }
});

t("vijf minuten vooruit blijft nieuwste en valt binnen Laatste uur en Vandaag", () => {
  metNu("2026-10-30T10:00:00+01:00", () => {
    const items = [bericht("ouder", "09:40"), bericht("vooruit", "10:05")];
    for (const tijd of ["alles", "1u", "vandaag"] as const) {
      const uit = filterNieuws(items, { ...STANDAARD, tijd }, 0, new Date(Date.now()).toISOString(), true);
      assert.deepEqual(uit.items.map((it) => it.kop), ["vooruit", "ouder"]);
    }
  });
});

t("ver in de toekomst gedateerde berichten tellen niet als recent en staan niet bovenaan", () => {
  const nu = "2026-10-30T10:00:00+01:00";
  metNu(nu, () => {
    const n = Date.now();
    const met = (kop: string, tijd: string, t?: number): Item => ({ ...bericht(kop, tijd), t });
    const items = [
      met("geldig", "09:40", n - 20 * 60e3),
      met("marge", "10:05", n + 5 * 60e3),
      met("ver met tijd", "08:30", n + 3 * 24 * 3600e3),
      met("ver zonder tijd", "", n + 3 * 24 * 3600e3),
      met("ontbreekt", "09:30"),
    ];
    const kopt = (tijd: Filters["tijd"], sort: Filters["sort"] = "nieuw", vorig = 0) =>
      filterNieuws(items, { ...STANDAARD, tijd, sort }, vorig, nu, true);
    assert.deepEqual(kopt("alles").items.map((it) => it.kop), ["marge", "geldig", "ontbreekt", "ver met tijd", "ver zonder tijd"]);
    assert.deepEqual(kopt("alles", "oud").items.map((it) => it.kop), ["ver met tijd", "ontbreekt", "geldig", "marge", "ver zonder tijd"]);
    const uur = kopt("1u");
    assert.deepEqual(uur.items.map((it) => it.kop), ["marge", "geldig", "ontbreekt", "ver zonder tijd"]);
    assert.equal(uur.per["1u"], 4);
    assert.equal(kopt("1u", "nieuw", Date.now() - 3600e3).per.sinds, 4);
    // Automatische keuze: toekomstige berichten maken van "Sinds je laatste bezoek" geen vals recent aanbod.
    const veel = [...Array(5)].map((_, i) => met(`ver${i}`, "08:30", n + 3 * 24 * 3600e3)).concat([...Array(2)].map((_, i) => met(`oud${i}`, "08:00")));
    const auto = filterNieuws(veel, { ...STANDAARD, tijd: "auto" }, n - 3600e3, nu, true);
    assert.equal(auto.per.sinds, 0);
    assert.notEqual(auto.tijd, "sinds");
  });
});

t("gegenereerd bepaalt gisteren; relatieve filters blijven tegen nu rekenen", () => {
  metNu("2026-10-30T07:30:00+01:00", () => {
    const gen = "2026-10-29T23:00:00+01:00";
    assert.equal(tijdstip("07:00", Date.parse(gen)), Date.parse("2026-10-29T07:00:00+01:00"));
    for (const tijd of ["vandaag", "1u", "3u"] as const) {
      assert.deepEqual(filterNieuws([bericht("gisteren", "07:00")], { ...STANDAARD, tijd }, 0, gen, true).items, []);
    }
    assert.equal(filterNieuws([bericht("gisteren", "07:00")], { ...STANDAARD, tijd: "alles" }, 0, gen, true).items.length, 1);
    for (const gen of [undefined, "ongeldig"]) {
      assert.equal(filterNieuws([bericht("vandaag", "07:00")], { ...STANDAARD, tijd: "1u" }, 0, gen, true).items.length, 1);
    }
  });
});

t("onmogelijke kloktijden zijn onbekend: zichtbaar en onderaan; grenswaarden gelden", () => {
  metNu("2026-10-30T12:00:00+01:00", () => {
    const gen = new Date(Date.now()).toISOString();
    const g = Date.parse(gen);
    for (const x of ["24:00", "25:99", "12:60", "7:75"]) assert.equal(tijdstip(x, g), null, x);
    assert.equal(tijdstip("00:00", g), Date.parse("2026-10-30T00:00:00+01:00"));
    assert.equal(tijdstip("11:59", g), Date.parse("2026-10-30T11:59:00+01:00"));
    assert.notEqual(tijdstip("23:59", g), null);
    const items = [bericht("kapot", "25:99"), bericht("oud", "08:00"), bericht("nieuw", "11:00"), bericht("min", "10:60")];
    for (const tijd of ["vandaag", "1u", "alles"] as const) {
      const uit = filterNieuws(items, { ...STANDAARD, tijd }, 0, gen, true).items.map((it) => it.kop);
      assert.equal(uit.slice(-2).sort().join(), "kapot,min", tijd);
      assert.ok(uit.includes("nieuw"));
    }
    for (const sort of ["nieuw", "oud"] as const) {
      const uit = filterNieuws(items, { ...STANDAARD, tijd: "alles", sort }, 0, gen, true).items.map((it) => it.kop);
      assert.deepEqual(uit.slice(0, 2), sort === "oud" ? ["oud", "nieuw"] : ["nieuw", "oud"]);
      assert.deepEqual(uit.slice(2), ["kapot", "min"]);
    }
    const vid = (tijd: string) => ({ tijd } as any);
    const v = filterVideos([vid("25:99"), vid("08:00"), vid("11:30"), vid("24:00")], { ...STANDAARD, tijd: "1u" }, 0, gen);
    assert.deepEqual(v.map((x: any) => x.tijd), ["25:99", "11:30", "24:00"]);
  });
});

import { schoonFilters } from "../src/filters";
t("schoonFilters: ongeldige opgeslagen waarden herstellen, geldige behouden", () => {
  assert.deepEqual(schoonFilters(null), STANDAARD);
  assert.deepEqual(schoonFilters([1]), STANDAARD);
  assert.deepEqual(schoonFilters("x"), STANDAARD);
  assert.deepEqual(schoonFilters({ cats: ["onbekend"], regio: ["onbekend"], tijd: "morgen", sort: 5, video: "ja", samen: 1 }), STANDAARD);
  assert.deepEqual(schoonFilters({ cats: "nl", regio: {} }), STANDAARD);
  const goed: Filters = { tijd: "3u", cats: ["f1", "tech"], video: true, samen: true, regio: ["wereld"], sort: "bronnen", sortGekozen: true };
  assert.deepEqual(schoonFilters(goed), goed);
  assert.deepEqual(schoonFilters({ ...goed, cats: ["f1", "onbekend"], extra: 1 }), { ...goed, cats: ["f1"] });
});

t("schoonFilters: voorbeeld uit #1204 geeft een bruikbaar overzicht", () => {
  assert.deepEqual(schoonFilters({ tijd: "onbekend", video: "false", regio: ["onbekend"] }), STANDAARD);
});
