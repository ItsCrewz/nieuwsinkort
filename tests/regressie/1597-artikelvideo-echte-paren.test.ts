import assert from "node:assert/strict";
import { videoScore } from "../../src/artikelvideo";

// Echte koppen uit de live data van 29-12-2026: de matcher vond er geen enkele.
const t = 1798560000000;
const score = (kop: string, titel: string, ai = "") => videoScore({ kop, ai, t }, { titel, t });
const banken = "Problemen bij drie Nederlandse banken";

for (const [kop, titel, ai] of [
  ["Bob verloor drie vingers door illegaal vuurwerk", "Bob verloor drie vingers door vuurwerk: 'Ze noemen me stompje' | RTL Nieuws"],
  ["Drie Nederlandse banken offline door cyberincident", banken],
  ["Drie banken hebben problemen door verhoogde cyberactiviteit", banken, "Ayvens Bank heeft klanten in Nederland en Duitsland."],
  ["Doorzichtige aligner-beugels populair, orthodontisten bezorgd", "Doorzichtige beugel populair, ortho’s maken zich zorgen"],
  ["VN-Veiligheidsraad houdt spoedzitting na aanvallen op Cuba", "Rusland en China vragen spoedzitting VN-Veiligheidsraad aan na Amerikaanse aanval op Cuba"],
  ["Chinese autoriteiten gebruiken ChinaMaxxing trend voor propaganda", "'ChinaMaxxing wordt vaker als propaganda gebruikt"],
  ["Wat wil Trump met Cuba?", "Wat wil Trump met Cuba?"],
]) assert.ok(score(kop!, titel!, ai) >= 4, `${kop} <=> ${titel}`);

for (const [kop, titel, ai] of [
  ["Harry Potter-serie verbreekt wereldwijd kijkcijferrecord op HBO Max", "Harry Potter-serie onder vuur door schrijfster J.K. Rowling | RTL Boulevard"],
  ["Belgische banken halen apps en websites uit de lucht", banken, "Ook klanten in Nederland merken dit."],
  ["Problemen banken veroorzaakt door software Centric", banken],
  ["Drie Nederlandse banken openen nieuw kantoor", banken],
  ["Max Verstappen koopt appartement in Monaco", "Max Verstappen in Monaco"],
  ["Hond bijt agent tijdens controle", "Agent bijt hond tijdens controle"],
  ["Bob verloor drie vingers door illegaal vuurwerk", "Bob verloor drie vingers door vuurwerk: 'Het was geen vuurwerk'"],
  ["Wat wil Trump met Cuba?", "Wat wil Rubio met Cuba?"],
]) assert.equal(score(kop!, titel!, ai), 0, `${kop} <=> ${titel}`);
console.log("artikelvideo echte paren: ok");
