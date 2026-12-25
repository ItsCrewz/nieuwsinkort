// Regressie #2512: genummerde lijstjes behouden rangnummers (1., 2., ...) en markeren inkorting expliciet.
import assert from "node:assert/strict";
import { jinaTekst, kortBronTekstAf } from "../../worker/src/artikel";

// Realistische top-10 ranglijst in Jina-markdown (korte én langere lijstitems)
const top10Md = `Top 10 drukste treinstations van Nederland
Markdown Content:

ProRail heeft vandaag de nieuwe ranglijst gepubliceerd van de drukste treinstations in Nederland over het afgelopen jaar.

1. Utrecht Centraal — 207.000 reizigers per dag
2. Amsterdam Centraal — 195.000 reizigers per dag
3. Rotterdam Centraal — 112.000 reizigers per dag
4. Den Haag Centraal — 96.000 reizigers per dag
5. Schiphol Airport — 89.000 reizigers per dag
6. Eindhoven Centraal — 68.000 reizigers per dag
7. Leiden Centraal — 62.000 reizigers per dag
8. Amsterdam Zuid — 59.000 reizigers per dag
9. Haarlem — 41.000 reizigers per dag
10. Zwolle — 39.000 reizigers per dag

Volgens ProRail nam het totale aantal treinreizigers dit jaar licht toe ten opzichte van een jaar eerder.`;

const alineas = jinaTekst(top10Md);
assert.ok(alineas.some((p) => p.startsWith("1. Utrecht Centraal")), "rangnummer 1 behouden");
assert.ok(alineas.some((p) => p.startsWith("9. Haarlem")), "rangnummer 9 behouden (ook bij kort lijstitem)");
assert.ok(alineas.some((p) => p.startsWith("10. Zwolle")), "rangnummer 10 behouden");

// Bij afkapping op kleine maxLen: expliciete marker zodat de AI weet dat de lijst onvolledig is
const ingekort = kortBronTekstAf(alineas, 380);
assert.ok(ingekort.includes("1. Utrecht Centraal"), "begin van lijst behouden");
assert.ok(ingekort.includes("[lijst ingekort: niet alle rangnummers in brontekst]"), "afgekapte lijst expliciet gemarkeerd");
assert.ok(ingekort.length <= 380, "blijft binnen maxLen");

// Volledige lijst die wél past krijgt geen inkortingsmarker
const volledig = kortBronTekstAf(alineas, 1500);
assert.ok(!volledig.includes("[lijst ingekort"), "volledige lijst krijgt geen inkortingsmarker");
assert.ok(volledig.includes("9. Haarlem") && volledig.includes("10. Zwolle"), "alle rangnummers aanwezig");

// Lange eerste alinea (> 1500 tekens) vóór een genummerde lijst: marker blijft altijd volledig behouden (#2512 r2)
const langeInleiding = "ProRail onderzoekt al jaren de drukte op Nederlandse spoorwegstations en publiceert jaarlijks een uitgebreid overzicht. ".repeat(15);
assert.ok(langeInleiding.length > 1600);
const metLangeInleiding = kortBronTekstAf([langeInleiding, "1. Utrecht Centraal — 207.000 reizigers", "2. Amsterdam Centraal — 195.000 reizigers"], 1500);
assert.ok(metLangeInleiding.endsWith("[lijst ingekort: niet alle rangnummers in brontekst]"), "inkortingsmarker blijft ook bij lange eerste alinea behouden");
assert.ok(metLangeInleiding.length <= 1500, "totale lengte blijft <= 1500");

console.log("✓ 2512 lijstjes-rangnummers (behoud + expliciete inkorting)");
