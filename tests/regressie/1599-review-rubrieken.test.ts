import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sportCat, sportCatItem, herindeelSport } from "../../worker/src/sportcat";
import { isPromotie, isPromotieItem } from "../../worker/src/puzzel";
import { magPubliceren } from "../../src/publicatie";
import { onRequestGet } from "../../functions/data.json";
import { berekenBody, etag } from "../../src/dagdata";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";

const f = JSON.parse(readFileSync("tests/fixtures/1599-review-rubrieken.json", "utf8"));
const href = "https://www.nu.nl/algemeen/123/nieuws.html";
const nu = Date.parse("2026-12-29T11:00:00Z");
const kaart = (kop: string, cat: string) => ({
  id: "review-1599", kop, cat, t: nu - 60e3, tijd: "11:59", geverifieerd: true,
  ai: "De betrokkenen gaven een toelichting op het besluit.",
  samenvatting: "Volgens de eerste berichten wordt later deze week meer informatie verwacht.",
  bronnen: [{ site: "Bron", href, ft: kop }],
});
const uitgegeven = async (item: ReturnType<typeof kaart>) => {
  const data = { gegenereerd: new Date(nu).toISOString(), datum: "2026-12-29", items: [item] };
  return JSON.parse(await berekenBody(data, null, null, nu)).items as { cat: string }[];
};

for (const kop of f.auto) {
  for (const cat of ["auto", "nl"]) {
    assert.equal(sportCat({ cat, kop, hrefs: [href] }) || cat, "auto", kop);
    assert.equal(sportCatItem({ cat, kop, bronnen: [{ href, ft: kop }] }) || cat, "auto", kop);
    const cluster = { cat, c: [{ t: kop, href }] };
    herindeelSport(cluster);
    assert.equal(cluster.cat, "auto", kop);
  }
  for (const cat of ["auto", "nl"]) {
    const item = kaart(kop, cat);
    assert.equal(corrigeerRubriek(item).cat, "auto", kop);
    assert.equal((await uitgegeven(item))[0]?.cat, "auto", kop);
  }
}
for (const kop of f.incidenten) {
  assert.equal(sportCat({ cat: "auto", kop, hrefs: [href] }), "nl", kop);
  assert.equal((await uitgegeven(kaart(kop, "auto")))[0]?.cat, "nl", kop);
  assert.equal((await uitgegeven(kaart(kop, "nl")))[0]?.cat, "nl", kop);
}
for (const kop of f.nieuws) {
  const item = kaart(kop, "nl");
  assert.equal(isPromotie(kop, href), false, kop);
  assert.equal(isPromotieItem(item), false, kop);
  assert.equal((await uitgegeven(item)).length, 1, kop);
}
for (const kop of f.promotie) {
  assert.equal(isPromotie(kop, href), true, kop);
  assert.equal(magPubliceren({ kop, ai: "Lees bij de uitgever", alleenLink: true, bronnen: [{ href }] }), false);
  assert.equal((await uitgegeven(kaart(kop, "nl"))).length, 0, kop);
}
for (const { kop, samenvatting, cat } of f.regio) {
  const item = kaart(kop, "nl");
  item.bronnen[0].href = "https://www.nu.nl/binnenland/123/nieuws.html";
  assert.equal((await uitgegeven({ ...item, samenvatting }))[0]?.cat, cat, kop);
  assert.equal((await uitgegeven({ ...item, ai: samenvatting }))[0]?.cat, cat, kop);
}

for (const cat of ["auto", "nl"]) {
  const item = kaart("Politie test nieuwe elektrische auto's", cat);
  item.bronnen[0].ft = "Elektrische auto's op proef bij de politie";
  assert.equal(corrigeerRubriek(item).cat, "auto");
  assert.equal((await uitgegeven(item))[0]?.cat, "auto");
}
{
  const item = kaart("Politie test nieuwe elektrische auto's", "auto");
  item.bronnen[0].ft = "Politieauto botst tegen fietser in Haarlem";
  assert.equal(corrigeerRubriek(item).cat, "nl");
}

const datum = "2026-12-29";
const opgeslagen = { gegenereerd: new Date(nu).toISOString(), datum, items: [kaart(f.auto[0], "nl")] };
const body = JSON.stringify(opgeslagen), tag = await etag(body);
const echteNu = Date.now;
Date.now = () => nu;
try {
  const antwoord = await onRequestGet({
    request: new Request("https://nieuwsinkort.nl/data.json", { headers: { "If-None-Match": tag } }),
    env: {
      ASSETS: { fetch: async () => Response.json(opgeslagen) },
      NIEUWS: { get: async (sleutel) => sleutel === "data-vooraf" ? `${datum}\n${tag} klaar=${nu + 600e3} v=2 rubriek=2\n${body}` : null },
    },
  });
  assert.equal(antwoord.status, 200);
  assert.notEqual(antwoord.headers.get("ETag"), tag);
  assert.equal((await antwoord.json()).items[0]?.cat, "auto");
} finally {
  Date.now = echteNu;
}
console.log("✓ reviewregressies #1599: opgeslagen rubrieken, verkeersincidenten en uitgeverspromotie");
