import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hoofdselectie } from "../src/hoofdselectie";

const items = JSON.parse(readFileSync("tests/fixtures/hoofdselectie.json", "utf8"));
const nu = Date.parse("2025-11-05T14:00:00Z");
const resultaat = hoofdselectie(items, nu);
assert.deepEqual(resultaat.items.map((i) => i.id), ["a", "b"]);
assert.equal(resultaat.tekort, 8);
assert.ok(resultaat.leestijd <= 5);
const veel = Array.from({ length: 20 }, (_, n) => ({ ...items[n % 2], id: String(n), kop: `Bericht ${n}`, bronnen: [{ site: "NOS", href: `https://nos.nl/${n}` }] }));
assert.equal(hoofdselectie(veel, nu).items.length, 15);
assert.equal(hoofdselectie(veel, nu).tekort, 0);
const dubbel = { ...items[0], id: "dubbel", bronnen: [{ site: "andere bron", href: "https://example.org/a" }] };
const ander = { ...items[0], id: "ander", samenvatting: "Een ander treintraject is hervat." };
const uniek = hoofdselectie([items[0], dubbel, ander], nu);
assert.equal(uniek.items.length, 2);
assert.equal(uniek.tekort, 8);
assert.ok(uniek.items.some((i) => i.id === "ander"));
assert.equal(uniek.items.find((i) => i.id !== "ander")?.bronnen.length, 2);

const lang = { ...items[0], id: "lang", t: nu - 1000, samenvatting: "woord ".repeat(1150) };
const passend = { ...items[1], id: "passend", t: nu - 2000 };
const grens = hoofdselectie([lang, passend], nu);
assert.deepEqual(grens.items.map((i) => i.id), ["passend"]);
assert.equal(grens.tekort, 9);
assert.ok(grens.woorden <= 1150);
const precies = { ...items[0], id: "precies", kop: "Kop", ai: "Kern", samenvatting: "woord ".repeat(1148), t: nu };
assert.equal(hoofdselectie([precies, passend], nu).woorden, 1150);
assert.deepEqual(hoofdselectie([precies, passend], nu).items.map((i) => i.id), ["precies"]);
const ongeschikt = [
  { ...items[0], cat: "politiek" }, { ...items[0], ruw: true },
  { ...items[0], bronnen: [] }, { ...items[0], bronnen: [{ site: "x", href: "javascript:alert(1)" }] },
  { ...items[0], ai: items[0].kop, samenvatting: items[0].kop },
  { ...items[0], t: nu - 86400000 }, { ...items[0], t: nu + 86400000 },
];
assert.equal(hoofdselectie(ongeschikt, nu).items.length, 0);
assert.equal(hoofdselectie([], nu).tekort, 10);
console.log("hoofdselectie: grenzen en uitsluitingen ok");

const columns = ["Column: De raad moet anders", "COLUMN | Een mening over de stad", "Column - Het nieuws van vandaag"];
for (const kop of columns) assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 0);
for (const kop of ["Nieuwe column van schrijver wint prijs", "Columnist bespreekt verkiezingen", "Column over zorg leidt tot debat", "Nieuws: column van schrijver leidt tot debat"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 1);
}

// Een redactioneel label achter de kop duidt eveneens een column aan.
for (const kop of ["De raad moet anders | Column", "Een mening over de stad — COLUMN"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 0);
}
for (const kop of ["Column over zorg leidt tot debat", "Nieuws | Column over zorg leidt tot debat", "De column | wint een prijs"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 1);
}

// Een zelfstandig label tussen haakjes markeert een column, maar tekst erbinnen niet.
for (const kop of ["(Column) De raad moet anders", "Een mening over de stad (COLUMN)"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 0);
}
for (const kop of ["Nieuws over (column) leidt tot debat", "(Column over zorg) leidt tot debat", "Nieuws (column wint prijs)"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 1);
}

// Een afsluitend label met een gewoon koppelteken is ook een column.
for (const kop of ["De raad moet anders - Column", "Een mening over de stad - COLUMN"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 0);
}
for (const kop of ["Nieuws - Column over zorg leidt tot debat", "De column - wint een prijs", "Nieuws over column"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 1);
}

// Een afsluitende dubbele punt met het label Column markeert ook een column.
for (const kop of ["De raad moet anders: Column", "Een mening over de stad: COLUMN "]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 0);
}
for (const kop of ["Nieuws: Column over zorg leidt tot debat", "De column: wint een prijs", "Nieuws over column"]) {
  assert.equal(hoofdselectie([{ ...items[0], kop }], nu).items.length, 1);
}
