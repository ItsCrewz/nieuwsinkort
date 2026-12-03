import { readFileSync } from "node:fs";
import { ontdubbelVerhalen, zelfdeVerhaal } from "../src/verhaaldubbel";
const snapshots = JSON.parse(readFileSync("tests/fixtures/1469/snapshots.json", "utf8"));
const groepen = [[[10,36],[14,26],[17,47],[21,76],[60,99]], [[9,61],[25,95,98,100],[58,66],[117,127,131,135]]];
const rubrieken = [[[70,"nl"],[73,"sport"],[114,"showbizz"],[120,"showbizz"],[124,"showbizz"],[137,"buitenland"],[142,"buitenland"]], [[13,"buitenland"],[69,"showbizz"],[87,"economie"],[104,"showbizz"],[129,"showbizz"],[148,"showbizz"]]] as [number,string][][];
let resterend = 0, fout = 0, verkeerd = 0, negatieveParen = 0;
for (let s = 0; s < snapshots.length; s++) {
  for (const groep of groepen[s]) resterend += ontdubbelVerhalen(groep.map((i: number) => snapshots[s][i])).length - 1;
  for (const [i, cat] of rubrieken[s]) if (snapshots[s][i].cat !== cat) fout++;
  for (let a = 0; a < groepen[s].length; a++) for (let b = a + 1; b < groepen[s].length; b++) for (const i of groepen[s][a]) for (const j of groepen[s][b]) {
    const x = snapshots[s][i], y = snapshots[s][j]; negatieveParen++;
    if (zelfdeVerhaal({ kop: x.kop, tekst: x.ai, tijd: x.t }, { kop: y.kop, tekst: y.ai, tijd: y.t })) verkeerd++;
  }
}
console.log(`300 berichten; 9 bekende dubbelgroepen: ${resterend} resterende dubbels; 13 bekende rubriekgevallen: ${fout} fouten; ${negatieveParen} negatieve paren: ${verkeerd} onterechte samenvoegingen.`);
console.log("Alleen genoemde auditgevallen zijn gelabeld; dit is geen volledige hertelling van alle 300.");
