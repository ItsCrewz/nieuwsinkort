import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { videoScore } from "../../src/artikelvideo";

// Echte livekoppen: de videobeschrijving noemt Wattimena, maar de titel gaat over Greaves en Dekker.
const fixture = JSON.parse(readFileSync("tests/fixtures/artikelvideo-wk-darts.json", "utf8"));
assert.ok(videoScore(fixture.items[0], fixture.video) >= 4, "Greaves blijft gekoppeld");
assert.equal(videoScore(fixture.items[1], fixture.video), 0, "Wattimena is een andere deelnemer");
const t = fixture.video.t;
for (const [kop, titel] of [
  ["Femke Bol bereikt halve finale in Parijs", "Sydney McLaughlin bereikt halve finale in Parijs"],
  ["Taylor Swift geeft uitverkocht concert in Londen", "Taylor Swift annuleert uitverkocht concert in Londen"],
  ["Burgemeester Halsema bezoekt historisch museum in Amsterdam", "Burgemeester Halsema bezuinigt op historisch museum in Amsterdam"],
  ["Taylor Swift geeft uitverkocht concert in Londen", "Taylor Swift boycot uitverkocht concert in Londen"],
  ["Taylor Swift gaf uitverkocht concert in Londen", "Taylor Swift mijdt uitverkocht concert in Londen"],
  ["Directeur bouwt nieuw museum in Amsterdam", "Directeur verkoopt nieuw museum in Amsterdam"],
  ["Ajax huurt trainingscomplex in Amsterdam", "Ajax sloopt trainingscomplex in Amsterdam"],
  ["Taylor Swift geeft uitverkocht concert in Londen", "Taylor Swift geeft geen uitverkocht concert in Londen"],
  ["Taylor Swift geeft uitverkocht concert in Londen", "Taylor Swift geeft uitverkocht concert niet in Londen"],
]) {
  assert.equal(videoScore({ kop, ai: "", t }, { titel, t }), 0, `${kop} / ${titel}`);
  assert.equal(videoScore({ kop: titel, ai: kop, t }, { titel: kop, ai: titel, t }), 0, `omgekeerd: ${titel} / ${kop}`);
}
