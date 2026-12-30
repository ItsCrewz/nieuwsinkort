import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { dagdata, merge, voorafTekst, slim } from "../../src/dagdata";
import type { Invoer } from "../../src/dagrapport";
import { meetVandaag } from "../../src/vandaagmeting";
import type { Item } from "../../src/types";

const tijd = "2026-10-25T12:00:00+01:00";
const meettijd = Date.parse(tijd);
const kaart = (id: string, t: number, urls = [id]): Item => ({
  id, t, kop: `Nieuws over ${id}`, tijd: "", cat: "nl", geverifieerd: true,
  ai: "De organisatie maakt morgen meer informatie bekend.", samenvatting: "", punten: [],
  bronnen: urls.map((url) => ({ site: "Voorbeeld", href: `https://voorbeeld.test/${url}` })),
});
const voor = Date.parse("2026-10-25T00:00:00+02:00");
const vroeg = kaart("vroeg001", voor);
const gebundeld = kaart("bundel01", voor + 1000);
const ingetrokken = kaart("intrek01", voor + 2000);
const afgewezen = { ...kaart("ruw00001", voor + 3000), ruw: true };
const deelverlies = kaart("deellink", voor + 4000, ["a", "b"]);
const gisteren = kaart("gister01", voor - 60e3);
const drager = kaart("drager01", voor + 3600e3, ["andere-link", "bundel01?utm_source=meet"]);
const gewijzigd = kaart("deellink", voor + 4000, ["a"]);
const data = (items: Item[], gegenereerd = tijd, intrekkingen: string[] = []) => ({ datum: "zondag", filmpjes: [], gegenereerd, items, ingetrokken: intrekkingen });
const uurmerge = (items: Item[], gegenereerd = tijd) => ({ ...data(items, gegenereerd), routine_gegenereerd: null });
const respons = { ...data([drager, gewijzigd, gisteren], tijd, ["intrek01"]), routine_gegenereerd: null };
const uur = data([vroeg, gebundeld, ingetrokken, afgewezen, deelverlies, gisteren]);
const meting = meetVandaag("test", meettijd, respons, { uur: JSON.stringify(uur) }, [drager, gewijzigd, gisteren], [], new Map());
assert.equal(meting.behoud, "niet gehaald");
assert.equal(meting.geenGisterenInVandaag, "niet gehaald");
assert.deepEqual(meting.vandaag.gisteren, ["gister01"]);
assert.deepEqual(meting.respons.gisteren, ["gister01"]);
assert.deepEqual(meting.respons.vergelijking.verschillen.map(({ id, soort }) => [id, soort]), [
  ["vroeg001", "onverklaard"], ["bundel01", "gebundeld"], ["intrek01", "ingetrokken"],
  ["ruw00001", "uitgesloten"], ["deellink", "onverklaard"],
]);
assert.deepEqual(meting.respons.vergelijking.verschillen.at(-1)?.ontbrekendeLinks, ["voorbeeld.test/b"]);
assert.equal(meting.geldigeInvoer, 3);
assert.equal(meting.uren[0].invoer, 3);
assert.equal(meting.uren.filter((u) => u.uur === "02:00").length, 2);
assert.equal(meting.oudsteUiterlijkZes, "gehaald");
assert.equal(meting.doelmoment, true);

const onbekend = meetVandaag("test", meettijd, respons, {}, [drager], [], new Map());
assert.equal(onbekend.behoud, "onbekend");
assert.equal(onbekend.uren[0].invoer, null);
assert.equal(onbekend.oudsteUiterlijkZes, "onbekend");
assert.equal(onbekend.tijdsdekking, "onbekend");

const vooraf = `2026-10-25\nW/"tag"\n${JSON.stringify(data([vroeg]))}`;
const cache = meetVandaag("cache", meettijd, data([vroeg]), { "data-vooraf": vooraf }, [vroeg], [], new Map(), "data-vooraf");
assert.equal(cache.behoud, "onbekend");
assert.equal(cache.respons.vergelijking.vergeleken, 1);
assert.equal(cache.oudsteUiterlijkZes, "gehaald");
const passend = meetVandaag("uur", meettijd, { ...data([vroeg]), routine_gegenereerd: null }, { uur: JSON.stringify(data([vroeg])) }, [vroeg], [], new Map());
assert.equal(passend.behoud, "gehaald");
const laat = kaart("laat0001", Date.parse("2026-10-25T06:01:00+01:00"));
const gat = meetVandaag("laat", meettijd, uurmerge([laat]), { uur: JSON.stringify(data([vroeg, laat])) }, [laat], [], new Map());
assert.equal(gat.oudsteUiterlijkZes, "niet gehaald");

const opname = (naam: string, t: string) => ({ naam, tijd: t, respons: naam + ".json" });
const eerste = "2026-10-25T09:00:00+01:00";
const morgen = "2026-10-26T12:00:00+01:00";
const opnamen = [opname("morgen", morgen), opname("later", tijd), opname("eerder", eerste)];
const invoerVan = (d: ReturnType<typeof data>): Invoer => ({ respons: JSON.stringify(d), sha256: null, kv: {}, browseropname: null });
const invoer = {
  eerder: invoerVan(data([vroeg], eerste)),
  later: invoerVan(respons),
  morgen: invoerVan(data([], morgen)),
};
const bundel = pathToFileURL(resolve("scripts/dagrapport-bundel.mjs")).href;
const { laadDagrapport } = await import(bundel) as { laadDagrapport: () => Promise<typeof import("../../src/dagrapport")> };
const { maakDagrapport, rapportTekst } = await laadDagrapport();
const rapport = () => maakDagrapport({ versie: 1, opnamen }, invoer);
const r = rapport();
assert.equal(rapportTekst(r), rapportTekst(rapport()));
assert.equal(JSON.stringify(r), JSON.stringify(rapport()));
const later = r.opnamen[1];
assert.ok("vandaag" in later);
assert.equal(later.vandaag.sindsVorige?.naam, "eerder");
assert.deepEqual(later.vandaag.sindsVorige?.respons.verschillen.map((v) => v.id), ["vroeg001"]);
assert.deepEqual(later.vandaag.respons.gisteren, ["gister01"]);
assert.deepEqual(later.vandaag.vandaag.gisteren, []);
assert.deepEqual(later.vandaag.responsNaarVandaag.verschillen.map(({ id, soort, reden }) => [id, soort, reden]), [
  ["gister01", "dagfilter", "Vandaag-filter: kaart van gisteren"],
]);
const volgende = r.opnamen[2];
assert.ok("vandaag" in volgende);
assert.equal(volgende.vandaag.sindsVorige, null);
assert.deepEqual(volgende.vandaag.eerdereOpnamen, []);
console.log("✓ Vandaagmeting verantwoordt bronlinks, verliezen, gisteren en ontbrekende invoer per vaste meettijd");

test("publieke uurmerge vereist bewijs over de routine-invoer en accepteert een oudere export van dezelfde dag", () => {
  const statisch = data([vroeg], eerste);
  const uur = data([laat]);
  const nu = Date.now;
  const publiek = (() => {
    Date.now = () => meettijd;
    try { return slim(merge(statisch, uur)); } finally { Date.now = nu; }
  })();
  assert.equal(publiek.routine_gegenereerd, undefined);
  assert.equal(publiek.uur.gegenereerd, tijd);
  assert.deepEqual(new Set(publiek.items.map((k: Item) => k.id)), new Set([vroeg.id, laat.id]));
  const meet = (exportData?: typeof statisch) => meetVandaag("merge", meettijd, publiek, {
    uur: JSON.stringify(uur), statisch: exportData ? JSON.stringify(exportData) : null,
  }, publiek.items, [], new Map(), "uurmerge");
  assert.equal(meet().behoud, "onbekend");
  assert.equal(meet(data([vroeg], "2026-10-25T13:00:00+01:00")).behoud, "onbekend");
  assert.equal(meet(statisch).bronstatus.find((b) => b.bron === "statisch")?.status, "passend");
  assert.equal(meet(statisch).geldigeInvoer, 2);
  assert.equal(meet(statisch).behoud, "gehaald");
});

test("een behouden ID moet zijn bronlink op dezelfde kaart behouden", () => {
  const andere = kaart("ander001", voor, ["b"]);
  const m = meetVandaag("links", meettijd, uurmerge([gewijzigd, andere]), { uur: JSON.stringify(data([deelverlies])) }, [gewijzigd, andere], [], new Map());
  assert.deepEqual(m.respons.vergelijking.verschillen.map(({ id, soort, ontbrekendeLinks }) => ({ id, soort, ontbrekendeLinks })), [
    { id: deelverlies.id, soort: "onverklaard", ontbrekendeLinks: ["voorbeeld.test/b"] },
  ]);
  assert.equal(m.behoudWaargenomen, "niet gehaald");
});

test("een ontbrekende geldige kaart uit een eerdere KV- of statische export blijft meetellen", () => {
  for (const bron of ["uur", "statisch"]) {
    const historie: Parameters<typeof meetVandaag>[5] = [];
    const d = bron === "uur" ? uurmerge([laat], eerste) : data([laat], eerste);
    const m1 = meetVandaag("eerder", Date.parse(eerste), d,
      { [bron]: JSON.stringify(data([vroeg, laat], eerste)) }, [laat], historie, new Map(), bron === "statisch" ? "statisch" : undefined);
    assert.equal(m1.behoudWaargenomen, "niet gehaald");
    const m2 = meetVandaag("later", meettijd, { ...data([laat]), routine_gegenereerd: null },
      { uur: JSON.stringify(data([laat])) }, [laat], historie, new Map());
    assert.equal(m2.behoud, "niet gehaald");
    assert.deepEqual(m2.respons.vergelijking.verschillen.map(({ id, soort }) => [id, soort]), [[vroeg.id, "onverklaard"]]);
  }
});

test("een ruwe opvolger verklaart het verlies van een eerder geldige gepubliceerde kaart niet", () => {
  const historie: Parameters<typeof meetVandaag>[5] = [];
  meetVandaag("eerder", Date.parse(eerste), data([vroeg], eerste), {}, [vroeg], historie, new Map());
  const m = meetVandaag("later", meettijd, uurmerge([laat]), { uur: JSON.stringify(data([{ ...vroeg, ruw: true }, laat])) }, [laat], historie, new Map());
  for (const vergelijking of [m.respons.vergelijking, m.vandaag.vergelijking, m.sindsVorige!.respons, m.sindsVorige!.vandaag]) {
    assert.deepEqual(vergelijking.verschillen.map(({ id, soort }) => [id, soort]), [[vroeg.id, "onverklaard"]]);
  }
});

test("een expliciete publicatietijd na de meettijd blijft buiten de uurtelling", () => {
  const straks = kaart("straks01", meettijd + 3600e3);
  const m = meetVandaag("tijd", meettijd, uurmerge([vroeg, straks]), { uur: JSON.stringify(data([vroeg, straks])) }, [vroeg, straks], [], new Map());
  assert.equal(m.geldigeInvoer, 1);
  assert.deepEqual(m.invoerNaMeetmoment, [straks.id]);
  assert.deepEqual(m.respons.naMeetmoment, [straks.id]);
  assert.deepEqual(m.vandaag.naMeetmoment, [straks.id]);
  assert.equal(m.uren.at(-1)?.invoer, 0);
  assert.equal(m.uren.at(-1)?.vandaag, 0);
});

test("generatietijden zonder offset zijn onleesbaar in UTC en Asia/Tokyo", () => {
  const zonderOffset = "2026-10-25T05:00:00";
  const metOffset = zonderOffset + "Z";
  const opnameTijd = opname("zone", tijd);
  const zoneRapport = (d: ReturnType<typeof data>, kv: Record<string, string>) =>
    maakDagrapport({ versie: 1, opnamen: [opnameTijd] }, { zone: { ...invoerVan(d), kv } });
  const vorigeZone = process.env.TZ;
  try {
    const resultaten = ["UTC", "Asia/Tokyo"].map((zone) => {
      process.env.TZ = zone;
      return [
        zoneRapport(data([vroeg], zonderOffset), {}),
        zoneRapport(data([vroeg], metOffset), { uur: JSON.stringify(data([vroeg], zonderOffset)) }),
      ];
    });
    assert.deepEqual(resultaten[0], resultaten[1]);
    const [ongeldigeRespons, ongeldigeKv] = resultaten[0].map((r) => r.opnamen[0]);
    assert.equal(ongeldigeRespons.oordeel, "onbekend");
    assert.match(ongeldigeRespons.redenen.join(", "), /respons onleesbaar/);
    assert.ok("vandaag" in ongeldigeKv);
    assert.equal(ongeldigeKv.kv.uur.status, "onleesbaar");
    assert.equal(ongeldigeKv.vandaag.bronstatus[0].status, "onleesbaar");
    assert.equal(ongeldigeKv.vandaag.behoud, "onbekend");
  } finally {
    if (vorigeZone === undefined) delete process.env.TZ;
    else process.env.TZ = vorigeZone;
  }
});

test("de echte uurmerge gebruikt de asset van gisteren niet als routine-invoer", () => {
  const statisch = data([vroeg], "2026-10-24T09:00:00+02:00");
  const uur = data([laat]);
  const nu = Date.now;
  Date.now = () => meettijd;
  let publiek;
  try { publiek = slim(merge(statisch, uur)); } finally { Date.now = nu; }
  assert.deepEqual(publiek.items.map((k: Item) => k.id), [laat.id]);
  const bronnen = { uur: JSON.stringify(uur), statisch: JSON.stringify(statisch) };
  const m = meetVandaag("merge", meettijd, publiek, bronnen, [laat], [], new Map(), "uurmerge");
  assert.equal(m.invoerVoorSelectie, "beschikbaar");
  assert.equal(m.behoud, "gehaald");
  assert.equal(m.invoerReden, null);
  assert.equal(m.behoudWaargenomen, "gehaald");
  assert.equal(m.geldigeInvoer, 1);
  assert.deepEqual(m.respons.vergelijking.verschillen, []);
  const andereUur = { ...bronnen, uur: JSON.stringify(data([laat], eerste)) };
  assert.equal(meetVandaag("merge", meettijd, publiek, andereUur, [laat], [], new Map(), "uurmerge").behoud, "onbekend");
  const terugval = meetVandaag("statisch", meettijd, statisch, { statisch: JSON.stringify(statisch) }, [vroeg], [], new Map(), "statisch");
  assert.equal(terugval.invoerVoorSelectie, "onbekend");
  assert.equal(terugval.bronstatus.find((b) => b.bron === "statisch")?.status, "andere generatie of meetdag");
});

test("een echte data-vooraf-respons met uurgeneratie bewijst geen uurmerge", async () => {
  const uur = data([laat]);
  const statisch = data([vroeg], eerste);
  const body = JSON.stringify({ ...uur, uur: { gegenereerd: tijd } });
  const vooraf = voorafTekst("2026-10-25", `W/"${"a".repeat(40)}"`, body, meettijd);
  const gelezen: string[] = [];
  const nu = Date.now;
  const respons = await (async () => {
    Date.now = () => meettijd;
    try {
      return await dagdata({
        request: new Request("https://voorbeeld.test/data.json"),
        env: {
          NIEUWS: { get: async (sleutel) => { gelezen.push(sleutel); return sleutel === "data-vooraf" ? vooraf : null; } },
          ASSETS: { fetch: async () => { gelezen.push("statisch"); return new Response(JSON.stringify(statisch)); } },
        },
      });
    } finally { Date.now = nu; }
  })();
  assert.deepEqual(gelezen, ["data-vooraf", "uur"]);
  const publiek = await respons.text();
  assert.equal(publiek, body);
  const meet = (responsbron?: "data-vooraf") => {
    const r = maakDagrapport({ versie: 1, opnamen: [{ ...opname("vooraf", tijd), responsbron }] }, {
      vooraf: { ...invoerVan(uur), respons: publiek, kv: { uur: JSON.stringify(uur), "data-vooraf": vooraf }, statisch: JSON.stringify(statisch) },
    }).opnamen[0];
    assert.ok("vandaag" in r);
    return r.vandaag;
  };
  const onbekend = meet();
  assert.equal(onbekend.responsbron, "onbekend");
  assert.equal(onbekend.behoud, "onbekend");
  assert.equal(onbekend.invoerVoorSelectie, "onbekend");
  assert.equal(onbekend.respons.vergelijking.vergeleken, 0);
  assert.deepEqual(onbekend.respons.vergelijking.verschillen, []);
  const bevestigd = meet("data-vooraf");
  assert.equal(bevestigd.responsbron, "data-vooraf");
  assert.equal(bevestigd.behoud, "onbekend");
  assert.equal(bevestigd.respons.vergelijking.vergeleken, 1);
  assert.deepEqual(bevestigd.respons.vergelijking.verschillen, []);
});

test("de Vandaag-vergelijking verklaart alle 19 door de client verborgen kaarten van 4 december", () => {
  const [o] = JSON.parse(execFileSync(process.execPath, ["scripts/dagrapport.mjs", "tests/fixtures/1616/manifest-0412.json", "--json"], { encoding: "utf8", maxBuffer: 64e6 })).opnamen;
  assert.equal(o.vandaag.invoerVoorSelectie, "onbekend");
  assert.equal(o.vandaag.respons.aantal, 182);
  assert.equal(o.vandaag.vandaag.aantal, 163);
  assert.equal(o.vandaag.responsNaarVandaag?.vergeleken, 182);
  const verborgen = o.kaarten.filter((k: { status: string }) => k.status === "verborgen").map((k: { id: string }) => k.id).sort();
  assert.equal(verborgen.length, 19);
  const verschillen = o.vandaag.responsNaarVandaag.verschillen as { id: string; soort: string; reden: string }[];
  assert.deepEqual(verschillen.map((v) => v.id).sort(), verborgen);
  assert.ok(verschillen.every((v) => v.soort === "uitgesloten" && v.reden === "client verbergt afgebroken tekst"));
  assert.deepEqual(o.render.model, { mobiel: 28, desktop: 28 });
});

test("de directe vergelijking herkent bundeling, intrekking en onverklaard verlies zonder exports", () => {
  const m = meetVandaag("direct", meettijd, data([gebundeld, ingetrokken, vroeg], tijd, [ingetrokken.id!]), {}, [drager], [], new Map());
  assert.deepEqual(m.responsNaarVandaag.verschillen.map(({ id, soort }) => [id, soort]), [
    [gebundeld.id, "gebundeld"], [ingetrokken.id, "ingetrokken"], [vroeg.id, "onverklaard"],
  ]);
  assert.equal(m.behoudWaargenomen, "niet gehaald");
  assert.equal(m.behoud, "onbekend");
});

test("een ongebruikte uur-export met dezelfde generatie telt niet mee bij een statische respons", () => {
  const statisch = data([vroeg]);
  const m = meetVandaag("statisch", meettijd, statisch, {
    uur: JSON.stringify(data([laat])), statisch: JSON.stringify(statisch),
  }, [vroeg], [], new Map());
  assert.deepEqual(m.respons.vergelijking.verschillen, []);
  assert.equal(m.invoerVoorSelectie, "onbekend");
  assert.equal(m.bronstatus[0].status, "gebruik onbekend");
  const r = maakDagrapport({ versie: 1, opnamen: [{ ...opname("statisch", tijd), responsbron: "statisch" }] }, {
    statisch: { ...invoerVan(statisch), kv: { uur: JSON.stringify(data([laat])) }, statisch: JSON.stringify(statisch) },
  }).opnamen[0];
  assert.ok("vandaag" in r);
  assert.equal(r.vandaag.invoerVoorSelectie, "beschikbaar");
  assert.equal(r.vandaag.bronstatus[0].status, "ongebruikt");
  assert.equal(r.vandaag.behoud, "gehaald");
  assert.deepEqual(r.vandaag.respons.vergelijking.verschillen, []);
});

test("de meting bewaart intrekkingen uit eerdere responsen en gebruikte exports", () => {
  const tien = "2026-10-25T10:00:00+01:00";
  const perKaart = { ...ingetrokken, ingetrokken: true };
  for (const [respons10, uur10] of [
    [data([], tien, [ingetrokken.id!]), data([], tien)],
    [data([], tien), data([], tien, [ingetrokken.id!])],
    [data([], tien), data([perKaart], tien)],
  ]) {
    const historie: Parameters<typeof meetVandaag>[5] = [];
    meetVandaag("09.00", Date.parse(eerste), data([ingetrokken], eerste), {}, [ingetrokken], historie, new Map());
    meetVandaag("10.00", Date.parse(tien), { ...respons10, routine_gegenereerd: null }, { uur: JSON.stringify(uur10) }, [], historie, new Map());
    const m = meetVandaag("12.00", meettijd, data([laat]), {}, [laat], historie, new Map());
    for (const v of [m.respons.vergelijking, m.vandaag.vergelijking]) {
      assert.deepEqual(v.verschillen.map(({ id, soort }) => [id, soort]), [[ingetrokken.id, "ingetrokken"]]);
    }
    assert.equal(m.geldigeInvoer, 0);
  }
});

test("afgekeurde versies dragen geen bronlinks of oudere tijden bij aan een geldig ID", () => {
  const geldig = kaart("dubbel01", Date.parse("2026-10-25T05:00:00+01:00"), ["a"]);
  const ruw = { ...geldig, ruw: true, t: Date.parse("2026-10-25T01:00:00+02:00"), bronnen: kaart("bronnen1", voor, ["a", "b"]).bronnen };
  for (const items of [[geldig, ruw], [ruw, geldig]]) {
    const m = meetVandaag("uur", meettijd, { ...data([geldig]), routine_gegenereerd: null },
      { uur: JSON.stringify(data(items)) }, [geldig], [], new Map());
    assert.deepEqual(m.respons.vergelijking.verschillen, []);
    assert.deepEqual(m.vandaag.vergelijking.verschillen, []);
    assert.equal(m.uren.find((u) => u.uur === "01:00")?.invoer, 0);
    assert.equal(m.uren.find((u) => u.uur === "05:00")?.invoer, 1);
  }
});
