// #1629: zoeken op "vuurwerk" gaf 0 resultaten vanuit Showbizz. Fixture: uitsnede van de live data van die dag.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markeerDelen, rangschikZoek, zoekItems } from "../../src/zoek";
import { filterNieuws, STANDAARD } from "../../src/filters";
import type { Item } from "../../src/types";

const { items, gegenereerd } = JSON.parse(readFileSync("tests/regressie/fixtures/zoeken-1629.json", "utf8")) as { items: Item[]; gegenereerd: string };
const zoek = (term: string, lijst = items) => rangschikZoek(zoekItems(lijst, term), term);
const alle = zoek("vuurwerk");
assert.equal(alle.length, 7);
assert.ok(alle.every((i) => i.cat === "nl"));
// De oorzaak: binnen de rubriek waar de lezer stond, is er niets.
assert.equal(zoek("vuurwerk", items.filter((i) => i.cat === "showbizz")).length, 0);
for (const term of ["VUURWERK", "Vuurwerk", "vúúrwerk", "vuurwerk-"]) assert.deepEqual(zoek(term), alle, term);
assert.ok(zoek("vuurwerkverbod").length >= 2);
assert.ok(zoek("vuurwerkverkoper").length === 1, "enkelvoud vindt meervoud");

// Kop, samenvatting en punten worden doorzocht, ook met samenstellingen en accenten.
const kaal = (velden: Partial<Item>): Item => ({ cat: "nl", kop: "Bericht", ai: "", samenvatting: "", punten: [], tijd: "", bronnen: [], ...velden });
const inKop = kaal({ kop: "Vuurwerkverbod komt eraan", t: 1 });
const inSam = kaal({ samenvatting: "De gemeente wil een vuurwerk­verbod.", t: 3 });
const inPunt = kaal({ punten: ["Vúurwerk-overlast neemt toe"], t: 2 });
// Kop weegt zwaarder dan tekst; daarbinnen wint het nieuwste.
assert.deepEqual(zoek("vuurwerk", [inPunt, inKop, inSam]), [inKop, inSam, inPunt]);
// Alle live koptreffers staan vóór de treffers alleen in de tekst, nieuwste eerst.
const inKopLive = alle.filter((i) => /vuurwerk/i.test(i.kop));
assert.deepEqual(alle.slice(0, inKopLive.length), inKopLive);
assert.deepEqual(inKopLive.map((i) => i.t), inKopLive.map((i) => i.t!).sort((a, b) => b - a));
assert.deepEqual(markeerDelen("Illegaal Vuurwerkverbod", "vuurwerk").filter((d) => d.markeer).map((d) => d.tekst), ["Vuurwerk"]);
// De statische terugval heeft alleen kloktijden. Gelijke relevantie volgt alsnog de publicatietijd.
const terugval = JSON.parse(readFileSync("public/data.json", "utf8")) as { items: Item[]; gegenereerd: string };
const { items: statisch } = terugval;
const ouder = statisch.find((i) => i.kop === "Zelensky in Den Haag")!;
const nieuwer = statisch.find((i) => i.kop === "Treinramp Spanje: tientallen doden")!;
assert.equal(ouder.t, undefined);
assert.equal(nieuwer.t, undefined);
assert.deepEqual(rangschikZoek([ouder, nieuwer], "", "alle", false, terugval.gegenereerd), [nieuwer, ouder]);
const zonderEpoch = [inKopLive[0], inKopLive.at(-1)!].reverse().map(({ t: _t, ...item }) => item);
assert.deepEqual(rangschikZoek(zonderEpoch, "vuurwerk", "alle", false, gegenereerd), zonderEpoch.slice().reverse());
// Een zelfgekozen periode blijft werken via hetzelfde tijdfilter.
assert.equal(filterNieuws(alle, { ...STANDAARD, tijd: "1u" }, 0, gegenereerd, false).items.length, 0);
console.log("zoeken-alles-1629: tests geslaagd");
