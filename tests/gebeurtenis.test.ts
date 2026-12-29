import assert from "node:assert/strict";
import { gebeurtenisId, gebeurtenisKenmerken, gebeurtenisVeto } from "../src/gebeurtenis";
import { ontdubbelDag } from "../src/dagontdubbel";
import { herindeel } from "../src/regio";
import { verifieerDag } from "../worker/src/dagverificatie";

const t = Date.parse("2026-07-14T22:05:00Z");
const kaart = { kop: "Cyberaanval treft ING en Rabobank", ai: "Klanten kunnen niet inloggen.", t, cat: "nl",
  bronnen: [{ site: "Nieuws", href: "https://voorbeeld.nl/binnenland/a" }] };
const variant = { ...kaart, kop: "Inloggen bij Rabobank en ING lukt niet door cyberaanval", t: t + 3600000, cat: "tech",
  bronnen: [{ site: "Techniek", href: "https://voorbeeld.nl/tech/b" }] };
const sleutel = (i: typeof kaart) => gebeurtenisId(gebeurtenisKenmerken(i));

assert.ok(sleutel(kaart));
assert.equal(sleutel(kaart), sleutel(variant), "Herschreven kop, andere cron-run en andere rubriek");
assert.equal(gebeurtenisKenmerken(kaart).dag, "2026-07-15");
assert.notEqual(sleutel({ ...kaart, t: t - 600000 }), sleutel(kaart), "Middernacht in Amsterdam (zomertijd)");
assert.equal(sleutel({ ...kaart, ai: kaart.ai + " Ook op 5 oktober waren de banken doelwit van een aanval." }), sleutel(kaart));
assert.notEqual(sleutel({ ...kaart, kop: "Cyberaanval treft NIBC" }), sleutel(kaart));
assert.equal(sleutel({ ...kaart, t: NaN }), undefined);

for (const [veto, andere] of [
  ["episode", { ...kaart, kop: "Door ransomware bij ING en Rabobank kunnen klanten niet inloggen" }],
  ["type", { ...kaart, kop: "ING en Rabobank vergoeden schade na de cyberaanval" }],
  ["plaats", { ...kaart, kop: "Cyberaanval treft ING en Rabobank in Spanje" }],
  ["tijd", { ...kaart, kop: "Klanten konden gisteren niet pinnen bij ING" }],
  ["tijd", { ...kaart, t: t - 600000 }],
] as const) {
  assert.equal(gebeurtenisVeto(gebeurtenisKenmerken(kaart), gebeurtenisKenmerken(andere)), veto);
}
assert.equal(gebeurtenisVeto(gebeurtenisKenmerken({ kop: "Journalisten krijgen toegang tot Gaza", t }),
  gebeurtenisKenmerken({ kop: "Journalisten krijgen geen toegang tot Gaza", t })), "strekking");

const bronnen = new Set([kaart.bronnen[0].href, variant.bronnen[0].href]);
for (const invoer of [[kaart, variant], [variant, kaart]]) {
  for (const uit of [ontdubbelDag(invoer), await verifieerDag(invoer, {
    vraag: async () => assert.fail("Een gebeurtenis-ID vergt geen AI-oordeel"),
  })]) {
    assert.equal(uit.length, 1);
    const bundel = uit[0] as typeof kaart & { gebeurtenisId?: string };
    assert.equal(bundel.gebeurtenisId, sleutel(kaart));
    assert.deepEqual(new Set(bundel.bronnen.map((b) => b.href)), bronnen);
    assert.equal(herindeel(bundel).cat, "nl");
    assert.equal(JSON.stringify(ontdubbelDag(JSON.parse(JSON.stringify(uit)))), JSON.stringify(uit));
  }
}
