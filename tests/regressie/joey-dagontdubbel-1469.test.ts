import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ontdubbelDag } from "../../src/dagontdubbel";
import { ontdubbelVerhalen } from "../../src/verhaaldubbel";
import { metHoofdselectie, merge, dagdata } from "../../src/dagdata";
import type { Item } from "../../src/types";

type Kaart = Item & { feitContext?: string[]; uur?: boolean };
const fx: { items: Kaart[]; groepen: { naam: string; ids: string[] }[]; gegenereerd: string } = JSON.parse(readFileSync("tests/fixtures/joey/dagontdubbel-2512.json", "utf8"));
// Deze test gaat over gecontroleerde, gepubliceerde berichten.
for (const i of fx.items) i.geverifieerd = true;
const label = (id: string) => fx.groepen.find((g) => g.ids.includes(id))?.naam || id;
const items = fx.items;
const origineel = JSON.stringify(items);
const uit = ontdubbelDag(items);
assert.equal(uit.length, 160, "179 -> 160: negen positieve groepen, 19 kaarten minder");
assert.equal(JSON.stringify(items), origineel, "Invoer blijft ongemoeid");
for (const kaart of uit) {
  const leden = items.filter((i) => i.bronnen.some((b) => kaart.bronnen.some((a) => a.href === b.href)));
  assert.ok(leden.length);
  assert.equal(new Set(leden.map((i) => label(i.id!))).size, 1, `Geen valse merge: ${leden.map((i) => i.kop).join(" / ")}`);
  assert.deepEqual(new Set(kaart.bronnen.map((b) => b.href)), new Set(leden.flatMap((i) => i.bronnen.map((b) => b.href))), "Geen bronlinks verloren");
  assert.deepEqual(new Set(kaart.beelden), new Set(leden.flatMap((i) => [...(i.beelden || []), ...(i.beeld ? [i.beeld] : [])])), "Geen beelden verloren");
}
assert.deepEqual(ontdubbelDag(JSON.parse(JSON.stringify(uit))), uit, "Idempotent, ook na JSON/opslag");
for (const groep of fx.groepen) {
  const leden = items.filter((i) => groep.ids.includes(i.id!));
  for (const volgorde of [leden, [...leden].reverse(), [...leden.slice(1), leden[0]]]) {
    assert.equal(ontdubbelDag(volgorde).length, 1, groep.naam);
    assert.equal(ontdubbelVerhalen(volgorde).length, 1, `${groep.naam}: ook via de bestaande dagmerge`);
  }
}
const kaart = (kop: string, samenvatting = "", extra: Partial<Kaart> = {}): Kaart => ({ geverifieerd: true, cat: "nl", kop, ai: "", samenvatting, tijd: "08:00", t: items[0].t, punten: [], bronnen: [{ site: "Test", href: `https://test.nl/${encodeURIComponent(kop)}` }], ...extra });
const los = (a: Kaart, b: Kaart) => {
  assert.equal(ontdubbelDag([a, b]).length, 2, `${a.kop} / ${b.kop}`);
  assert.equal(ontdubbelDag([b, a]).length, 2);
};
// Zelfde brede entiteit, andere handeling/object: nooit een fallback op namen of titeloverlap.
for (const entiteit of ["Trump", "Nederland", "AJAX", "politie"]) los(kaart(`${entiteit} kondigt nieuwe plannen aan`), kaart(`${entiteit} reageert op protesten`));
los(items[20], items[31]); // Match Act/ASML ≠ onbewezen AI-chipwet
los(items[70], items[87]); // Steiner reageert ≠ Horner doet concessie
los(items[16], items[176]); // de nieuwe KSI-uitdaging ≠ uitslag Doumbé–Paul
los(items[122], items[164]); // ontdekking ≠ artikel over gevolgen
los(items[57], items[98]); // algemene aanval ≠ bewezen dezelfde plaats
los(items[68], items[124]); // uitleg over traditie ≠ aankondiging toespraak
const serie = items[8];
los(serie, kaart("Nieuwe Harry Potter-serie krijgt tweede seizoen", "Het eerste seizoen is een succes."));
los(serie, kaart("Acteur verlaat nieuwe Harry Potter-serie", "De nieuwe serie verschijnt op HBO."));
los(serie, kaart("Nieuwe Harry Potter-serie uitgesteld", "De première is uitgesteld."));
los(items[149], kaart("Astronauten herstellen koelsysteem van ISS met succes", "De reparatie is gelukt."));
los(items[93], kaart("Grote brand verwoest huizen in Groningen"));
los(items[93], kaart("Brand verwoest woning in Assen"));
los(items[134], kaart("Winterstorm aan Amerikaanse westkust schrapt vluchten", "Er zijn met kerst veel vertragingen."));
los(items[16], kaart("Jake Paul verslaat Cédric Doumbé in Dubai", "De bokswedstrijd vond plaats op kerstavond."));
los(items[101], kaart("Politie verwacht geen tegenreactie op het vuurwerkverbod"));
los(items[38], kaart("Nieuw medicijn tegen hooikoorts met kerst", "Het pollenseizoen begint eerder."));
los(items[39], kaart("Geen tekort aan contant geld in Canada", "Banken en overheid melden dat een waarschuwing onjuist is."));
los(items[149], { ...items[162], t: items[162].t! - 86400e3 });
los(items[149], { ...items[162], t: undefined });
los(items[149], { ...items[162], t: NaN });
// #443: races met andere afstanden, liveblog is geen brug; ook dezelfde namen/objecten zijn onvoldoende.
const nuis = kaart("Kjeld Nuis wint 1500 meter in Thialf", "Nuis wint de race."), kok = kaart("Femke Kok wint 500 meter in Thialf", "Kok wint de race.");
const live = kaart("Live schaatsen: Nuis wint 1500 meter, Kok wint 500 meter");
assert.equal(ontdubbelDag([nuis, live, kok]).length, 3);
// #509: bedragen en zaakidentiteit blijven leidend in de bestaande pass.
const kosten = (bedrag: string) => kaart(`Marco Borsato vraagt ${bedrag} euro advocaatkosten terug`, "Het betreft een claim tegen de staat.");
assert.equal(ontdubbelVerhalen([kosten("390.000"), kosten("450.000")]).length, 2);
los(kosten("390.000"), kaart("Marco Borsato terug op podium na hoge advocaatkosten"));
los(kosten("390.000"), kaart("Marco Borsato vraagt 390.000 euro terug in andere rechtszaak"));
// #1027: een kaart met twee herkenbare feiten mag beide groepen nooit verbinden.
const a = kaart("Brand verwoest meerdere huizen in Assen", "Brand in woningen in Assen."), b = items[8];
const brug = kaart("Brand verwoest meerdere huizen in Assen; nieuwe Harry Potter-serie", b.samenvatting);
const perm = <T>(a: T[]): T[][] => a.length < 2 ? [a] : a.flatMap((x, i) => perm(a.filter((_, n) => n !== i)).map((p) => [x, ...p]));
for (const volgorde of perm([a, b, brug])) {
  const out = ontdubbelDag(volgorde);
  assert.ok(!out.some((i) => i.bronnen.some((x) => x.href === a.bronnen[0].href) && i.bronnen.some((x) => x.href === b.bronnen[0].href)));
}
// Onderlinge veto's: een bron zonder straat mag niet twee verschillende branden verbinden.
const brand = (straat: string) => kaart("Brand verwoest meerdere huizen in Assen", `De brand was aan de ${straat}.`);
for (const volgorde of perm([brand("Kerkstraat"), a, brand("Dorpsstraat")])) assert.equal(ontdubbelDag(volgorde).length, 2);
const eersteRun = ontdubbelDag([a, brand("Kerkstraat")]);
assert.equal(ontdubbelDag([...JSON.parse(JSON.stringify(eersteRun)), brand("Dorpsstraat")]).length, 2, "Veto blijft over runs behouden");
// Re-review #1558: opgeslagen straatveto blijft leidend in de verhaalpass.
const bundels = ["kerkstraat", "dorpsstraat"].map((straat) => ({
  ...a, ai: "Brand in Assen", samenvatting: "Meerdere huizen verwoest.",
  feitContext: [`straat:${straat}`],
  bronnen: Array.from({ length: 8 }, (_, n) => ({ site: `Uitgever ${straat} ${n}`, href: `https://${straat}${n}.nl/brand` })),
}));
for (const volgorde of [bundels, [...bundels].reverse()]) {
  const opgeslagen: Kaart[] = JSON.parse(JSON.stringify(volgorde));
  const verhalen = ontdubbelVerhalen(opgeslagen);
  assert.equal(verhalen.length, 2, "Verhaalpass respecteert straatveto na opslag");
  assert.equal(verhalen.flatMap((i) => i.bronnen).length, 16, "Alle zestien bronlinks blijven behouden");
  assert.deepEqual(verhalen.map((i) => i.feitContext), volgorde.map((i) => i.feitContext));
}
const mislukt = kaart("Reparatie koelsysteem ISS mislukt");
for (const kop of ["Astronauten herstellen koelsysteem van ISS met succes", "Reparatie koelsysteem ISS gelukt"]) {
  const geslaagd = kaart(kop, "Een eerdere poging was mislukt, nu werkt het weer.");
  los(mislukt, geslaagd);
  assert.equal(ontdubbelVerhalen([mislukt, geslaagd]).length, 2);
}
// Representatieve schaalmeting van één groot feitenprofiel, zonder netwerk.
const start = performance.now();
assert.equal(ontdubbelDag(Array.from({ length: 5000 }, () => a)).length, 1);
console.log(`Dagpass schaalmeting: 5000 passende kaarten in ${(performance.now() - start).toFixed(0)} ms`);
// Meer dan zes bronnen, ook twee links van dezelfde uitgever, en het oude beeldveld blijven behouden.
const rijk = Array.from({ length: 8 }, (_, n) => ({ ...items[149], id: String(n), bronnen: [{ site: "Zelfde uitgever", href: `https://bron.nl/${n}` }], beelden: [`https://beeld.nl/${n}.jpg`], beeld: `https://beeld.nl/oud-${n}.jpg` }));
const rijkUit = ontdubbelDag(rijk)[0];
assert.equal(rijkUit.bronnen.length, 8);
assert.equal(rijkUit.beelden!.length, 16);
assert.equal(ontdubbelVerhalen(rijk)[0].bronnen.length, 8, "Identieke teksten verliezen geen bronlinks via de bestaande pass");
const routine = { ...items[149], punten: ["Routinepunt"], meer: "routine" };
assert.equal(ontdubbelDag([items[162], routine], new Set([routine]))[0].meer, "routine");
assert.deepEqual(ontdubbelDag([items[162], routine], new Set([routine]))[0].punten, routine.punten);
// Amsterdamse daggrens; de twee UTC-dagen zijn lokaal beide 25 december.
const tijd = (s: string) => Date.parse(s);
assert.equal(ontdubbelDag([{ ...items[149], t: tijd("2026-12-24T23:10:00Z") }, { ...items[162], t: tijd("2026-12-25T21:10:00Z") }]).length, 1);
los({ ...items[149], t: tijd("2026-12-24T22:59:00Z") }, { ...items[162], t: tijd("2026-12-24T23:01:00Z") });
// Alle publicatiepaden: routine + uur, vooraf-body, statisch. Geen netwerk/AI.
const now = Date.now;
Date.now = () => Date.parse(fx.gegenereerd);
try {
  // Worker-bundel → overlappende routine/uur → JSON → volgende dagpass.
  const routineBrand = { ...a, beeld: "https://beeld.nl/routine.jpg", meer: "Routine-inhoud", punten: ["Routinepunt"] };
  const uurBrand = { ...brand("Kerkstraat"), kop: "Grote brand verwoest meerdere huizen in Assen", beeld: "https://beeld.nl/uur.jpg", bronnen: [{ site: "Uur", href: "https://uur.nl/brand" }] };
  const workerBundel = ontdubbelDag([uurBrand, routineBrand])[0];
  const invoer = JSON.stringify([routineBrand, workerBundel]);
  const brandMerge = merge({ gegenereerd: fx.gegenereerd, items: [routineBrand] }, { gegenereerd: fx.gegenereerd, items: [workerBundel] });
  const behouden = brandMerge.items[0];
  assert.equal(brandMerge.items.length, 1);
  assert.deepEqual(new Set(behouden.beelden), new Set([routineBrand.beeld, uurBrand.beeld]));
  assert.deepEqual(behouden.feitContext, ["straat:kerkstraat"]);
  assert.equal(behouden.bronnen.length, 2);
  assert.equal(behouden.kop, routineBrand.kop);
  assert.equal(behouden.meer, routineBrand.meer);
  assert.deepEqual(behouden.punten, routineBrand.punten);
  assert.equal(JSON.stringify([routineBrand, workerBundel]), invoer, "Merge muteert geen invoer");
  const volgende = [...JSON.parse(JSON.stringify(brandMerge.items)), brand("Dorpsstraat")];
  assert.equal(ontdubbelDag(volgende).length, 2, "Geen valse vervolgmerge na routine/uur");
  assert.equal(ontdubbelVerhalen(volgende).length, 2);
  const s = { gegenereerd: fx.gegenereerd, items: [routine] }, h = { gegenereerd: fx.gegenereerd, items: [items[162]], filmpjes: [], dumpert: [] };
  const merged = merge(s, h);
  assert.equal(merged.items.length, 1);
  assert.equal(merged.items[0].meer, routine.meer);
  // Eén kaart is promotie voor het woordspel Het Woord en wordt niet meer gepubliceerd.
  assert.equal(metHoofdselectie(fx, Date.now()).items.length, 145);
  const vooraf = `2026-12-25\nversie\n${JSON.stringify(fx)}`;
  const response = await dagdata({ request: new Request("https://test.nl/data.json"), env: { NIEUWS: { get: async () => vooraf }, ASSETS: { fetch: async () => { throw new Error("niet nodig"); } } } });
  assert.equal((await response.json() as { items: Kaart[] }).items.length, 145);
  const statisch = await dagdata({ request: new Request("https://test.nl/data.json?statisch=1"), env: { ASSETS: { fetch: async () => Response.json(fx) } } });
  assert.equal((await statisch.json() as { items: Kaart[] }).items.length, 145);
} finally { Date.now = now; }
console.log("✓ #1469: negen snapshotgroepen, 19 kaarten minder, nul valse merges; veto's, bronnen, beelden en publicatiepaden");
