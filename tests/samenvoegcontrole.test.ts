// Controle op foutieve samenvoegingen (#1618): automatische regels, doelen en de twee scripts; geen netwerk.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { controleerBehoud, controleerKaarten, doelFout, doelOverbodig, doelTop, oorspronkelijk, woorden } from "../src/samenvoegcontrole";
import { meetSamenvoegingen } from "../src/samenvoegmeting";

const t = (naam: string, f: () => void) => { f(); console.log(`ok ${naam}`); };
const F = "tests/fixtures/1616";
const draai = (...args: string[]) => execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 64e6 });
const respons = JSON.parse(readFileSync(`${F}/respons-2912-1745.json`, "utf8"));
const echt = controleerKaarten(respons.items);
const cluster = (id: string) => echt.clusters.find((c) => c.id === id)!;
const kaart = (kop: string, ...links: [string, string][]) => controleerKaarten([{ id: "k", kop, bronnen: links.map(([site, href]) => ({ site, href })) }]);

t("Ayvens-link op de BNG-kaart en DNB-link op de Nieuw-Zeeland-kaart zijn onterecht", () => {
  assert.equal(cluster("dfnpeny5").onterecht, true);
  assert.match(cluster("dfnpeny5").conflicten.join(), /ayvens-bank-inloggen-uitgezet/);
  assert.equal(cluster("3vi9ygfp").onterecht, true);
  assert.match(cluster("3vi9ygfp").conflicten.join(), /dnb-volgt-storingen/);
});

t("Verstappen en Hazes zijn terecht", () => {
  assert.equal(cluster("dubplipj").onterecht, false);
  assert.equal(cluster("51tfz25t").onterecht, false);
});

t("gedeeld onderwerp zonder gedeeld gebeurteniswoord blijft onbekend", () => {
  assert.equal(cluster("drnagg10").onterecht, null);
  assert.equal(kaart("Harry Potter breekt record", ["A", "https://a.nl/harry-potter-serie-breekt-kijkcijferrecord"], ["B", "https://b.nl/eric-de-munck-verkiest-nieuwe-harry-potter"]).clusters[0].onterecht, null);
});

t("zonder oorspronkelijke inhoud onbekend", () => {
  for (const href of ["https://nos.nl/l/2645693", "https://advisories.ncsc.nl/advisory?id=NCSC-2026-0601", "https://a.nl/liveblog-hybride-oorlog-rusland-eu-navo", "https://a.nl/live-raul-castro-geeft-familie-opdracht", "https://a.nl/kort-betaalverkeer-gemeenten-plat-na-cyberaanval", "geen link"]) {
    assert.ok("reden" in oorspronkelijk(href), href);
  }
  assert.ok("woorden" in oorspronkelijk("https://nos.nl/l/1", "Gemeenten kunnen geen uitkeringen betalen"));
  const c = kaart("Brand in Assen verwoest woningen", ["A", "https://a.nl/brand-assen-woningen-verwoest"], ["NOS", "https://nos.nl/l/2645693"]).clusters[0];
  assert.equal(c.onterecht, null);
  assert.equal(c.leden[1].titel, null);
});

t("verschillende landen zijn geen tegenspraak", () => {
  for (const [kop, x, y] of [
    ["VS voert aanval uit op Cuba", "vs-voert-aanval-uit-op-doelen", "cuba-getroffen-door-zware-aanval"],
    ["Gevangenenruil uitgevoerd", "rusland-voert-grote-gevangenenruil-uit", "oekraine-meldt-nieuwe-gevangenenruil"],
    ["Finland haalt object neer", "finland-haalt-onbekend-object-neer", "russische-raket-mogelijk-neergehaald"],
    ["VS legt boete op", "vs-legt-bank-miljoenenboete-op", "ing-krijgt-hoge-boete"],
  ]) assert.equal(kaart(kop, ["A", `https://a.nl/${x}`], ["B", `https://b.nl/${y}`]).clusters[0].onterecht, null, kop);
});

t("vs als versus is geen land", () => {
  for (const vs of ["vs", "vs."]) assert.ok(!woorden(`Ajax ${vs} PSV live op tv`).includes("vs"), vs);
  for (const tekst of ["VS voert aanval uit", "vs voert aanval uit", "aanval van de vs op Cuba", "Cuba meldt aanval door VS", "Amerikaanse aanval"]) assert.ok(woorden(tekst).includes("vs"), tekst);
  const c = kaart("Ajax vs PSV uitgesteld", ["A", "https://a.nl/ajax-vs-psv-uitgesteld-door-storm"], ["B", "https://b.nl/duitsland-storm-zorgt-voor-uitgesteld-duel"]).clusters[0];
  assert.deepEqual([c.onterecht === true, c.conflicten], [false, []]);
});

t("gedeelde woorden die niet bij de kaart passen bewijzen niets", () => {
  assert.equal(cluster("dubplipj").onterecht, false);
  const c = kaart("Dochter zwaargewond bij ongeluk", ["A", "https://a.nl/rob-en-thaila-uit-een-huis"], ["B", "https://b.nl/rob-en-thaila-uit-een-huis-vol"]).clusters[0];
  assert.equal(c.onterecht, null);
});

t("overzichtskaart met verschillende banken is niet te beslissen", () => {
  const c = kaart("Drie banken hebben problemen", ["A", "https://a.nl/ayvens-klanten-kunnen-niet-inloggen"], ["B", "https://b.nl/nibc-klanten-kunnen-niet-inloggen"]).clusters[0];
  assert.equal(c.onterecht, null);
  assert.match(c.reden, /overzichtskaart/);
});

t("één uitgever wordt apart gerapporteerd", () => {
  const r = kaart("Drie banken offline", ["AD", "https://ad.nl/drie-banken-offline-door-cyberincident"], ["AD Formule 1", "https://ad.nl/banken-werken-aan-noodplan-pinnen"]);
  assert.deepEqual([r.clusters.length, r.eenUitgever.length, r.meting.totaal], [0, 1, 0]);
  assert.ok(echt.eenUitgever.some((c) => c.id === "ch9ok2v0"));
});

t("doelen: lege noemer en onbekenden zijn nooit geslaagd", () => {
  const m = (...o: (boolean | null)[]) => meetSamenvoegingen(o.map((onterecht, n) => ({ id: `c${n}`, bronnen: 2, onterecht })));
  assert.equal(doelFout(m()), "onbekend");
  assert.equal(doelFout(m(null)), "onbekend");
  assert.equal(doelFout(m(false, null)), "onbekend");
  assert.equal(doelFout(m(false, true)), "niet gehaald");
  assert.equal(doelFout(m(false)), "gehaald");
  assert.equal(doelOverbodig([], 0, true).doel, "onbekend");
  assert.equal(doelOverbodig([], 100, false).doel, "onbekend");
  assert.equal(doelOverbodig([], 100, true).doel, "gehaald");
  assert.equal(doelOverbodig([["a", "b", "c"]], 100, false).doel, "niet gehaald");
  assert.equal(doelTop([["a", "b"]], []).doel, "onbekend");
  assert.equal(doelTop([["a", "b"]], ["a", "c"]).doel, "gehaald");
  assert.equal(doelTop([["a", "b"]], ["b", "a"]).doel, "niet gehaald");
});

t("verdwenen links en beelden worden gemeld; niets te controleren is onbekend", () => {
  const voor = [{ kop: "a", bronnen: [{ site: "A", href: "https://a.nl/1" }], beeld: "https://a.nl/1.jpg" }, { kop: "b", bronnen: [{ site: "B", href: "https://b.nl/2" }] }];
  const r = controleerBehoud([{ voor, na: { id: "n", kop: "a", bronnen: [{ site: "A", href: "https://a.nl/1" }] } }]);
  assert.deepEqual(r.links.verdwenen.map((v) => v.url), ["https://b.nl/2"]);
  assert.deepEqual([r.links.uitkomst, r.beelden.uitkomst], ["niet gehaald", "niet gehaald"]);
  assert.equal(controleerBehoud([]).links.uitkomst, "onbekend");
});

t("dagrapport: terugkoppeling voor #1608 en doelen op 29 december", () => {
  const o = JSON.parse(draai("scripts/dagrapport.mjs", `${F}/manifest-2912.json`, "--json")).opnamen[1].samenvoeging;
  assert.deepEqual(o.terugkoppeling1608.fout.map((f: { id: string }) => f.id), ["3vi9ygfp", "dfnpeny5"]);
  assert.ok(o.terugkoppeling1608.gemist.length);
  assert.deepEqual([o.doelen.foutSamengevoegd, o.doelen.overbodig, o.doelen.geenBekendDubbelInTop], ["niet gehaald", "niet gehaald", "gehaald"]);
  assert.equal(o.meting.totaal, o.clusters.length);
  assert.equal(o.behoudClient.links.uitkomst, "gehaald");
});

t("een ontbrekende respons is nooit geslaagd", () => {
  const map = mkdtempSync(join(tmpdir(), "samenvoeg-"));
  try {
    const pad = join(map, "m.json");
    writeFileSync(pad, JSON.stringify({ versie: 1, opnamen: [{ naam: "weg", tijd: "2026-12-29T21:00:00+01:00", respons: "weg.json" }] }));
    assert.match(draai("scripts/dagrapport.mjs", pad), /Controle op samenvoegingen \(#1618\): onbekend/);
  } finally { rmSync(map, { recursive: true, force: true }); }
});

t("regressiesets: twee runs identiek, replay behoudt links en beelden", () => {
  const uit = draai("scripts/samenvoegcontrole.mjs", "--json");
  assert.equal(draai("scripts/samenvoegcontrole.mjs", "--json"), uit);
  const r = JSON.parse(uit);
  for (const x of Object.values<any>(r.replay)) {
    assert.deepEqual([x.kwijt, x.fout, x.behoud.links.verdwenen, x.behoud.beelden.verdwenen], [[], [], [], []]);
  }
  assert.deepEqual([r.tabel.samen, r.tabel.apart], [56, 115]);
});
