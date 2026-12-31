// #1669: de sitenaam is overal "Nieuws in Kort". Domein, user-agent en opslagsleutels vallen erbuiten.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { leesBewaard, toonBewaard, type BewaardBericht } from "../../src/bewaard";
import { artikelPad } from "../../src/artikelid";
import { etag } from "../../src/dagdata";
import { GELDIG_TOT } from "../../src/overzichtcache";
import { onRequestGet as bericht } from "../../functions/bericht/[[pad]]";
import { onRequestGet as dagdata } from "../../functions/data.json";
import { onRequestGet as sitemap } from "../../functions/sitemap-nieuws.xml";
import { onRequestGet as vandaag } from "../../functions/vandaag";

const bestanden = (pad: string): string[] => statSync(pad).isDirectory()
  ? readdirSync(pad).filter((n) => n !== "node_modules").flatMap((n) => bestanden(`${pad}/${n}`))
  : /\.(tsx?|mjs|html|webmanifest)$/.test(pad) ? [pad] : [];

for (const pad of ["index.html", "public", "src", "functions", "worker/src", "scripts/noscript-html.mjs"].flatMap(bestanden)) {
  assert.doesNotMatch(readFileSync(pad, "utf8"), /Nieuws in het kort(?!'\|)|Nieuws in kort|Nieuwsinkort|Nieuws kort/, pad);
}
const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
assert.equal(manifest.name, "Nieuws in Kort");
assert.equal(manifest.short_name, "Nieuws in Kort");

const oud = JSON.parse(readFileSync("tests/fixtures/1669-bewaard-cbs.json", "utf8")) as BewaardBericht;
const vermelding = "Bron: CBS (Centraal Bureau voor de Statistiek), CC BY 4.0. De tekst is bewerkt door Nieuws in Kort.";
const localStorage = { getItem: (sleutel: string) => sleutel === "nieuwsinkort-bewaard-v3" ? JSON.stringify([oud]) : null };
const [geladen] = leesBewaard(localStorage);
assert.equal(geladen.item.id, oud.item.id);
assert.equal(geladen.dag, oud.dag);
assert.equal(geladen.status, undefined);
assert.equal(toonBewaard(geladen).item.bronnen[0].vermelding, vermelding);

// Een nog geldige cache van vóór de hernoeming mag de oude naam niet teruggeven.
const echteNu = Date.now;
const oudeCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
const opslag = new Map<string, Response>();
const sjabloon = readFileSync("index.html", "utf8");
const taken: Promise<unknown>[] = [];
const basis = "https://nieuwsinkort.nl";
Date.now = () => Date.parse(`${oud.dag}T12:00:00Z`);
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
  match: async (r: Request) => opslag.get(r.url)?.clone(),
  put: async (r: Request, response: Response) => { opslag.set(r.url, response); },
} } });
try {
  const data = { datum: oud.dag, gegenereerd: new Date(Date.now()).toISOString(), items: [oud.item], hoofdselectie: { items: [oud.item] }, filmpjes: [] };
  const oudeBody = JSON.stringify(data);
  const oudeTag = await etag(oudeBody);
  const vooraf = `${oud.dag}\n${oudeTag} klaar=${Date.now() + 60_000} v=7 rubriek=3 selectie=2\n${oudeBody}`;
  const ctx = (pad: string, tag?: string) => ({
    request: new Request(basis + pad, { headers: tag ? { "If-None-Match": tag } : {} }),
    env: {
      NIEUWS: { get: async (sleutel: string) => sleutel === "data-vooraf" ? vooraf : null },
      ASSETS: { fetch: async () => new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
    },
    waitUntil: (taak: Promise<unknown>) => { taken.push(taak); },
  });
  opslag.set(`${basis}/data.json?_ec=r1683-verif7-rubriek3-selectie2-live-${oud.dag}`, new Response(oudeBody, {
    headers: { ETag: oudeTag, "X-Edge-Tot": String(Date.now() + 60_000) },
  }));
  const dagResponse = await dagdata(ctx("/data.json", oudeTag));
  assert.equal(dagResponse.status, 200);
  const dagBody = await dagResponse.text();
  const dagJson = JSON.parse(dagBody);
  assert.equal(dagJson.items[0].bronnen[0].vermelding, vermelding);
  assert.equal(dagJson.hoofdselectie.items[0].bronnen[0].vermelding, vermelding);
  const dagTag = await etag(dagBody);
  assert.equal(dagResponse.headers.get("ETag"), dagTag);
  await Promise.all(taken);
  assert.equal((await dagdata(ctx("/data.json", dagTag))).status, 304);

  const pad = artikelPad(oud.item, oud.dag);
  for (const [vraag, url, oudeSleutel] of [
    [vandaag, "/vandaag", "/vandaag?v=2812"],
    [bericht, pad, `${pad}?versie=r1683&dag=${encodeURIComponent(dagTag)}`],
    [bericht, pad, `${pad}?versie=r1738&dag=${encodeURIComponent(dagTag)}`],
    [sitemap, "/sitemap-nieuws.xml", "/sitemap-nieuws.xml"],
    [sitemap, "/sitemap-nieuws.xml?deel=1", "/sitemap-nieuws.xml?deel=1"],
  ] as const) {
    opslag.set(basis + oudeSleutel, new Response("Nieuws in het kort", { headers: { [GELDIG_TOT]: String(Date.now() + 60_000) } }));
    const response = await vraag(ctx(url));
    assert.equal(response.status, 200, url);
    assert.match(await response.text(), /Nieuws in Kort/, url);
  }
  await Promise.all(taken);
} finally {
  Date.now = echteNu;
  if (oudeCaches) Object.defineProperty(globalThis, "caches", oudeCaches);
  else Reflect.deleteProperty(globalThis, "caches");
}
