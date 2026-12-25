// #1469: gedeelde redactionele omlijsting is geen bewijs voor hetzelfde nieuwsfeit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ontdubbelDag } from "../../src/dagontdubbel";

// De oorspronkelijke feedtitels komen uit de lokale Runner-golden (#303).
const t = Date.parse("2026-11-02T09:00:00Z");
const kaarten = ["Nieuwe processor verdubbelt batterijduur van laptops", "Marathon Amsterdam trekt recordaantal lopers"].map((titel) => ({
  kop: `AI-kop ${titel}`,
  ai: `AI-uitleg: de bron meldt dat ${titel} vandaag gebeurde en bevestigd is.`,
  samenvatting: `AI-tekst ${titel}.`, t,
}));
assert.equal(ontdubbelDag(kaarten).length, 2, "Gedeelde kop/tekst/uitleg bundelt geen verschillende onderwerpen");
const fx = JSON.parse(readFileSync("tests/fixtures/joey/dubbel-509.json", "utf8"));
const wedstrijd = { ...fx.feyenoord[0], t };
for (const onderwerp of ["speler aan Internazionale na transfer", "trainer aan Internazionale na ontslag"]) {
  const ander = { ...wedstrijd, kop: `Feyenoord verliest ${onderwerp}`, ai: "", samenvatting: "" };
  assert.equal(ontdubbelDag([wedstrijd, ander]).length, 2, "Verlies in een wedstrijd is geen transfer of ontslag");
}
console.log("✓ #1469: redactionele omlijsting, transfers en ontslagen blijven gescheiden");
