import assert from "node:assert/strict";
import { berekenBody, dagdata, etag, voorafTekst } from "../../src/dagdata";
import { midnight } from "../../src/tijd";
import { filterNieuws, STANDAARD } from "../../src/filters";

const origineel = Date.now;
try {
  for (const datum of ["2026-03-29T12:00:00Z", "2026-10-25T12:00:00Z", "2026-12-03T12:00:00Z"]) {
    const nu = Date.parse(datum), begin = midnight(nu);
    Date.now = () => nu;
    const items = Array.from({ length: 160 }, (_, i) => ({ kop: `Bericht ${i}`, ai: `Korte samenvatting bij bericht ${i}.`, t: begin + i * 1000, bronnen: [{ href: `https://voorbeeld.test/${i}` }] }));
    items.push({ kop: "Bericht gisteren", ai: "Korte samenvatting van gisteren.", t: begin - 1, bronnen: [{ href: "https://voorbeeld.test/gisteren" }] });
    const out = JSON.parse(await berekenBody(null, { gegenereerd: datum, items }, null, nu));
    assert.equal(out.items.length, 160);
    assert.ok(out.items.some((i: any) => i.t === begin));
    assert.ok(out.items.every((i: any) => i.t >= begin));
  }
} finally { Date.now = origineel; }
console.log("✓ Vandaag bewaart alle berichten vanaf Amsterdamse middernacht, ook bij klokwisselingen");

const gen = "2026-10-25T10:00:00+01:00";
const nu = Date.parse(gen);
const kaart = (naam: string, tijd: string, t?: number) => ({
  kop: naam, ai: "De betrokken organisaties nemen morgen een besluit.", samenvatting: "", punten: [],
  cat: "nl", geverifieerd: true, tijd, ...(t === undefined ? {} : { t }),
  bronnen: [{ site: "Voorbeeld", href: `https://voorbeeld.test/${naam}` }],
});
const items = [
  kaart("gisteren", "23:59", midnight(nu) - 60e3),
  kaart("middernacht", "00:00", midnight(nu)),
  kaart("alleen-tijd", "00:01"),
];
const dag = { datum: "zondag", gegenereerd: gen, filmpjes: [], items };
const vorigeDag = { ...dag, gegenereerd: "2026-10-24T23:59:00+02:00", items: [kaart("vorige-dag", "23:59")] };
try {
  Date.now = () => nu;
  const verwacht = ["alleen-tijd", "middernacht"];
  const koppen = (data: { items: { kop: string }[] }) => data.items.map((k) => k.kop).sort();
  const body = await berekenBody(vorigeDag, dag, null, nu);
  assert.deepEqual(koppen(JSON.parse(body)), verwacht);
  assert.deepEqual(koppen(JSON.parse(await berekenBody(dag, vorigeDag, null, nu))), verwacht);
  assert.deepEqual(koppen(JSON.parse(await berekenBody(vorigeDag, null, null, nu))), []);

  const checks = new Set<string>();
  const ASSETS = { fetch: async () => { checks.add("asset"); return Response.json(vorigeDag); } };
  const NIEUWS = { get: async (sleutel: string) => {
    checks.add(sleutel);
    if (sleutel === "data-vooraf") return voorafTekst("2026-10-25", await etag(body), body, nu);
    if (sleutel === "uur") return dag;
    throw new Error("Onverwachte KV-sleutel");
  } };
  let respons = await dagdata({ request: new Request("https://site.test/data.json"), env: { ASSETS, NIEUWS } }, false);
  assert.deepEqual(koppen(await respons.json()), verwacht);
  assert.deepEqual([...checks], ["data-vooraf", "uur"]);

  checks.clear();
  respons = await dagdata({ request: new Request("https://site.test/data.json?statisch=1"), env: { ASSETS, NIEUWS } }, false);
  const statisch = await respons.json();
  assert.equal(statisch.gegenereerd, vorigeDag.gegenereerd);
  assert.deepEqual([...checks], ["asset"]);
  const vandaag = (data: typeof statisch) => filterNieuws(data.items, { ...STANDAARD, tijd: "vandaag" }, 0, data.gegenereerd, true).items;
  assert.deepEqual(vandaag(statisch), []);
  respons = await dagdata({ request: new Request("https://site.test/data.json"), env: { ASSETS } }, false);
  assert.deepEqual(await respons.json(), statisch);

  const metUurmerge = { get: async (sleutel: string) => sleutel === "uur" ? dag : null };
  respons = await dagdata({ request: new Request("https://site.test/data.json"), env: { ASSETS, NIEUWS: metUurmerge } }, false);
  assert.deepEqual(koppen(await respons.json()), verwacht);
  const zelfdeDag = { ...dag, items: [kaart("routine", "00:02")] };
  respons = await dagdata({
    request: new Request("https://site.test/data.json"),
    env: { ASSETS: { fetch: async () => Response.json(zelfdeDag) }, NIEUWS: metUurmerge },
  }, false);
  assert.deepEqual(koppen(await respons.json()), [...verwacht, "routine"]);
} finally { Date.now = origineel; }
console.log("✓ Vandaag bij alleen kloktijd, referentiedag, voorafcache, uurmerge en statische terugval");
