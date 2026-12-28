// Regressie #2512: één strikte publicatievoorwaarde op alle routes — nooit ruw:true, ai≈kop of meta-zinnen.
import assert from "node:assert/strict";
import { magPubliceren, schoonPubItem } from "../../src/publicatie";
import { merge, metHoofdselectie, berekenBody } from "../../src/dagdata";
import { routine, samenvattingen, items as runItems } from "../../worker/src/run-samenvatten";
import { fotos as runFotos } from "../../worker/src/run-media";
import type { RunCtx } from "../../worker/src/run-ctx";

const nu = Date.parse("2026-12-25T12:00:00Z");
const goedItem = { geverifieerd: true,
  id: "ok1", cat: "nl", kop: "Kabinet presenteert nieuwe begroting",
  ai: "Ministers maken vandaag extra geld vrij voor onderwijs en openbaar vervoer.",
  samenvatting: "Het kabinet presenteert de begroting voor volgend jaar met investeringen in scholen en spoorwegen.",
  punten: ["Extra geld voor scholen", "Meer informatie is te vinden op de website."],
  tijd: "11:00", t: nu - 3600e3, bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/ok1" }],
};

// 1. magPubliceren + schoonPubItem
assert.equal(magPubliceren(goedItem), true);
assert.equal(magPubliceren({ ...goedItem, ruw: true }), false, "ruw:true altijd geweigerd");
assert.equal(magPubliceren({ kop: "Nieuwsbericht zonder samenvatting", ai: "", samenvatting: "" }), false, "lege ai + lege samenvatting ook zonder ruw geweigerd");
assert.equal(magPubliceren({ kop: "Nieuwsbericht zonder samenvatting" }), false, "ontbrekende ai + samenvatting geweigerd");
assert.equal(magPubliceren({ ...goedItem, ai: goedItem.kop }), false, "ai == kop altijd geweigerd");
assert.equal(magPubliceren({ ...goedItem, ai: "Het artikel beschrijft de gevolgen van de begroting." }), false, "meta-zin geweigerd");
assert.equal(magPubliceren({ ...goedItem, ai: "Volg het liveblog over de begroting via onze website." }), false, "liveblog-melding geweigerd");
assert.deepEqual(schoonPubItem(goedItem).punten, ["Extra geld voor scholen"], "meta-punt verwijderd");

// 2. Worker-routes: budgetuitputting, AI-afkeur en politiek publiceren geen enkele ruw:true kaart
const st: any = { datum: "2026-12-25", neurons: 9999, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, somAfgekeurd: { "k-af": nu } };
const env: any = {
  NIEUWS: { get: async () => null, put: async () => {} },
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([]) }) },
};
const c: any = {
  U: "2026-12-25", A: { iso: "2026-12-25" }, env, now: nu, since: nu - 3600e3, st, tel: {}, runner: { bewaarLlmDo: async () => {} },
  quotaOut: true, runCapped: false, tijdelijk: 0, bundel: { uitgesteld: false },
  buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} }, verwerkYt: () => {}, voegYtToe: () => {},
  stat: {
    gegenereerd: "2026-12-25T08:00:00Z",
    items: [
      goedItem,
      { ...goedItem, id: "oud-ruw", kop: "Oude ruwe kaart", ruw: true, bronnen: [{ site: "AD", href: "https://ad.nl/oud-ruw" }] },
    ],
  },
  clusters: [
    { key: "k-budget", cat: "nl", tok: new Set(["budget"]), c: [{ cat: "nl", site: "NU.nl", href: "https://nu.nl/budget", t: "Bericht bij budgetuitputting", s: "Lange tekst over een onderwerp met genoeg woorden voor extractief maar geen AI.", d: nu }] },
    { key: "k-af", cat: "nl", tok: new Set(["afgekeurd"]), c: [{ cat: "nl", site: "NOS", href: "https://nos.nl/af", t: "Bericht met afgekeurde AI", s: "Lange tekst over een bericht waarvan de AI-samenvatting eerder werd afgekeurd.", d: nu }] },
    { key: "k-pol", cat: "politiek", tok: new Set(["partij"]), c: [{ cat: "politiek", site: "Partij X", href: "https://instagram.com/p/123", t: "Partijpost zonder AI-samenvatting", s: "Onze partij wil vandaag meer geld voor de zorg in heel Nederland.", d: nu }] },
  ],
};

await routine(c as RunCtx);
assert.equal(c.statItems.length, 1, "routine() filtert oudere ruw:true kaarten weg");
assert.equal(c.statItems[0].id, "ok1");

await samenvattingen(c as RunCtx);
await runItems(c as RunCtx);
assert.equal(c.shown.length, 1, "alleen afgekeurd cluster valt terug op neutrale link; budgetuitputting en politiek blijven verborgen");

await runFotos(c as RunCtx);
assert.equal(c.items.length, 1, "afgekeurd cluster valt terug op neutrale Lees bij-kaart, nooit ruw:true");
assert.equal(c.items[0].alleenLink, true);
assert.equal(c.items[0].ai, "Lees bij NOS");
assert.ok(!c.items[0].ruw);

// 3. /data.json: merge(), metHoofdselectie() en berekenBody() sluiten oudere ruw:true / meta-items uit
const ruwOud = { ...goedItem, id: "ruw1", kop: "Oude ruwe kaart uit cache", ruw: true, bronnen: [{ site: "AD", href: "https://ad.nl/ruw1" }] };
const metaOud = { ...goedItem, id: "meta1", kop: "Overzicht artikel", ai: "Het artikel beschrijft de belangrijkste gevolgen.", bronnen: [{ site: "RTL", href: "https://rtl.nl/meta1" }] };
const stat = { gegenereerd: "2026-12-25T08:00:00Z", items: [goedItem, ruwOud, metaOud] };
const uur = { gegenereerd: "2026-12-25T11:30:00Z", items: [ruwOud] };

const origNow = Date.now;
Date.now = () => nu;
try {
  const m = merge(stat, uur);
  assert.equal(m.items.length, 1, "merge() verwijdert ruw:true en meta-items uit stat en uur");
  assert.deepEqual(m.items[0].punten, ["Extra geld voor scholen"]);

  const statisch = metHoofdselectie(stat, nu);
  assert.equal(statisch.items.length, 1, "statische fallback verwijdert ruw:true en meta-items");

  const body = JSON.parse(await berekenBody(stat, uur, null, nu));
  assert.equal(body.items.length, 1, "berekenBody() publiceert uitsluitend goedgekeurde kaarten");
  assert.ok(body.items.every((i: any) => !i.ruw));
} finally { Date.now = origNow; }

console.log("✓ 2512 geen-ruw-publicatie (budget, afkeur, politiek, routine, /data.json)");
