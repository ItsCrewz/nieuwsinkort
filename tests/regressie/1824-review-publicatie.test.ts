import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequestGet } from "../../functions/data.json";
import { linkId, oudeLinkId } from "../../src/artikelid";
import { ontdubbelSport } from "../../worker/src/sportdubbel";
import schaatsen from "../fixtures/sport-dubbel-31-10.json";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

test("sportontdubbeling bewaart de gecontroleerde kaart als de linkkaart meer bronnen heeft", async () => {
  const gecontroleerd = { ...schaatsen[1], geverifieerd: true };
  const wachtend = { ...schaatsen[5], geverifieerd: false, alleenLink: true, ai: "Lees bij NU.nl" };
  assert.ok(wachtend.bronnen.length > gecontroleerd.bronnen.length);
  const { items, samengevoegd } = ontdubbelSport([wachtend, gecontroleerd]);
  assert.equal(samengevoegd, 1);
  const respons = await statischeFeed(items, gecontroleerd.t);
  assert.equal(respons.status, 200);
  const data = await respons.json();
  assert.deepEqual(data.items.map((i: { ai: string }) => i.ai), [gecontroleerd.ai]);
});

test("een numerieke bronlink op een oude linkkaart maakt de statische feed niet onbeschikbaar", async () => {
  const geldig = { ...schaatsen[1], geverifieerd: true };
  const bron = heeswijk.bronnen[0];
  const wachtend = {
    ...heeswijk, id: "oud", geverifieerd: false, alleenLink: true, ai: "Lees bij de bron",
    samenvatting: "", punten: [], bronnen: [{ ...bron, href: 123 }, bron],
  };
  const respons = await statischeFeed([wachtend, geldig], geldig.t);
  assert.equal(respons.status, 200);
  const data = await respons.json();
  assert.deepEqual(data.items.map((i: { kop: string }) => i.kop), [geldig.kop]);
  assert.deepEqual(data.hercontrole, [...new Set([linkId(bron.href), oudeLinkId(bron.href)])]);
});

function statischeFeed(items: unknown[], t: number) {
  return onRequestGet({
    request: new Request("https://nieuwsinkort.example/data.json?statisch=1"),
    env: { ASSETS: { fetch: async () => Response.json({ items, gegenereerd: new Date(t).toISOString() }) } },
  });
}
