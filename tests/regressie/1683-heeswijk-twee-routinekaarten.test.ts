// #1683: een geverifieerde dagupdate met eigen id die via bronlinks twee routinekaarten raakt, vervangt beide oude versies.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { berekenBody } from "../../src/dagdata";

const item = JSON.parse(readFileSync("tests/regressie/fixtures/1683-heeswijk-dinther.json", "utf8"));
const [nos, rtl, ad] = item.bronnen;
const oud = [
  { ...item, id: "oudnos01", bronnen: [nos], bijgewerkt: undefined },
  {
    ...item, id: "oudad002", bronnen: [ad], bijgewerkt: undefined, kop: "Vuurwerkbom gevonden in schuur in Heeswijk-Dinther",
    ai: "De politie vond een vuurwerkbom in een schuur en ontruimde woningen.", samenvatting: "De Explosieven Opruimingsdienst doet onderzoek naar het gevonden explosief.",
  },
];
const update = {
  ...item, id: "nieuw003", bronnen: [nos, rtl, ad], kop: "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis",
  samenvatting: "Onderzoek door de Explosieven Opruimingsdienst Defensie wees uit dat er geen explosief was. De bewoners mochten rond 08.30 uur weer naar huis.",
};
const nu = Date.parse("2026-12-30T09:00:00Z");
const data = JSON.parse(await berekenBody({ gegenereerd: "2026-12-30T07:00:00Z", items: oud }, { gegenereerd: "2026-12-30T08:55:00Z", items: [update] }, null, nu));

assert.deepEqual(data.items.map((i: { kop: string }) => i.kop), [update.kop], "alleen de geverifieerde update blijft, precies één keer");
assert.equal(data.items[0].samenvatting, update.samenvatting);
assert.deepEqual(data.items[0].bronnen.map((b: { href: string }) => b.href).sort(), item.bronnen.map((b: { href: string }) => b.href).sort());
console.log("✓ #1683: geverifieerde update vervangt twee oude routinekaarten");
