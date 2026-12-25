import assert from "node:assert/strict";
import { dagFeitenBotsen, ontdubbelDag, type DagKaart } from "../src/dagontdubbel";

const t = Date.parse("2027-05-12T10:00:00Z");
const kaart = (kop: string, extra: Partial<DagKaart> = {}): DagKaart => ({ kop, ai: kop, samenvatting: kop, t, bronnen: [{ site: "Bron", href: `https://bron.nl/${encodeURIComponent(kop)}` }], ...extra });
const a = kaart("Mira Sol opent sterrenwacht in Delft", { cat: "tech" });
const b = kaart("Mira Sol opent nieuwe sterrenwacht in Delft", { cat: "nl", samenvatting: "Mira Sol opent een nieuwe sterrenwacht. Het gebouw staat in Delft en krijgt een grote telescoop.", punten: ["Gratis toegang"], meer: "verdieping", beelden: ["https://beeld.nl/sterrenwacht.jpg"] });
assert.equal(ontdubbelDag([a, b]).length, 1, "Bijna dezelfde kop, nieuwe entiteiten en een andere rubriek");
const exact = [kaart("Élise Dubois opent planetarium in Gent"), kaart("Elise Dubois opent planetarium in Gent!")];
assert.equal(ontdubbelDag(exact).length, 1, "Accenten, NFC/NFD en leestekens");
const origineel = JSON.stringify([a, b]);
const uit = ontdubbelDag([a, b]);
assert.equal(uit[0].samenvatting, b.samenvatting, "Beste samenvatting als hoofdkaart");
assert.equal(uit[0].meer, "verdieping");
assert.deepEqual(uit[0].punten, b.punten);
assert.equal(uit[0].beeld, b.beelden![0]);
assert.equal(uit[0].bronnen?.length, 2);
assert.equal(JSON.stringify([a, b]), origineel);
assert.deepEqual(ontdubbelDag(JSON.parse(JSON.stringify(uit))), uit);
const routine = { ...a, meer: "routine", punten: ["Routinepunt"] };
assert.equal(ontdubbelDag([b, routine], new Set([routine]))[0].meer, "routine");

for (const [ka, kb] of [
  ["Brand verwoest huizen in Delft", "Brand verwoest huizen in Leiden"],
  ["Orion verslaat Vega met 3-1 in Bern", "Orion verslaat Sirius met 3-1 in Bern"],
  ["Orion verslaat Vega met 3-1 in Bern", "Orion verslaat Vega met 2-1 in Bern"],
  ["Tekort aan contant geld in Canada", "Tekort aan contant geld in Amerika"],
  ["Marco Borsato vraagt 390.000 euro advocaatkosten terug", "Marco Borsato vraagt 450.000 euro advocaatkosten terug"],
  ["Reparatie van koelsysteem mislukt", "Reparatie van koelsysteem gelukt"],
  ["Trump presenteert plannen", "Trump reageert op protesten"],
  ["Nieuwe Orion-Atlas-serie verschijnt", "Nieuwe Orion-Atlas-serie krijgt tweede seizoen"],
]) {
  const paar = [kaart(ka), kaart(kb)];
  assert.equal(ontdubbelDag(paar).length, 2, `${ka} / ${kb}`);
}
const brand = (straat: string) => kaart("Brand verwoest meerdere huizen in Delft", { ai: `De brand is aan de ${straat}.` });
assert.ok(dagFeitenBotsen(brand("Kerkstraat"), brand("Dorpsstraat")));
const bundel = ontdubbelDag([brand("Kerkstraat"), kaart("Brand verwoest meerdere huizen in Delft")]);
assert.equal(ontdubbelDag([...JSON.parse(JSON.stringify(bundel)), brand("Dorpsstraat")]).length, 2);
assert.equal(ontdubbelDag([a, { ...b, t: t + 86400e3 }]).length, 2);
assert.equal(ontdubbelDag([a, { ...b, t: undefined }]).length, 2);
console.log("✓ Algemene dagpass: nieuwe namen/nieuwsfeiten, rubrieken, kwaliteit, veto's en JSON-idempotentie");
