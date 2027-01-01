// #1683: KV-uitval mag de dagcache niet legen, en /data.json krijgt geen browser-SWR waardoor het achterloopt op de detailpagina.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad } from "../../src/artikelid";
import { begrens, dagdataEdge } from "../../src/dagdata";

const item = JSON.parse(readFileSync("tests/regressie/fixtures/1683-heeswijk-dinther.json", "utf8"));
const oudeKlok = Date.now;
const oudeCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
let nu = Date.parse("2026-12-30T09:00:00Z");
Date.now = () => nu;
const cache = new Map<string, Response>();
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
  match: async (r: Request) => cache.get(r.url)?.clone(),
  put: async (r: Request, response: Response) => { cache.set(r.url, response); },
} } });
let kvStuk = false;
let statisch = "2026-12-29T18:00:00Z";
const uur = { gegenereerd: "2026-12-30T08:55:00Z", items: [item] };
const env = {
  ASSETS: { fetch: async () => Response.json({ gegenereerd: statisch, items: [] }) },
  NIEUWS: { get: async (key: string) => {
    if (kvStuk) throw new Error("KV weg");
    return key === "uur" ? uur : null;
  } },
};
const haal = async () => {
  const r = await dagdataEdge({ request: new Request("https://nieuwsinkort.nl/data.json"), env });
  return { r, items: (await r.json() as any).items as any[] };
};
try {
  const eerste = await haal();
  assert.equal(eerste.items.length, 1);
  assert.doesNotMatch(eerste.r.headers.get("Cache-Control")!, /stale-while-revalidate/, "vers opgebouwd: geen browser-SWR");

  // Zowel een verouderde als een recente statische terugval laat de goede dagcache staan.
  for (const datum of ["2026-12-29T18:00:00Z", "2026-12-30T08:00:00Z"]) {
    statisch = datum;
    kvStuk = true;
    nu += 121_000;
    assert.equal((await haal()).items.length, 1, "bij KV-uitval blijft het artikel staan");
    assert.equal((await haal()).items.length, 1, "de dagcache is niet overschreven");
    kvStuk = false;
    const hersteld = await haal();
    assert.equal(hersteld.items.length, 1, "na herstel weer de normale data");
    assert.equal(hersteld.r.headers.get("X-Data-Terugval"), null);
  }

  // Zonder eerdere dagcache kan de terugval worden getoond zonder hem te cachen.
  cache.clear();
  kvStuk = true;
  const statischeTerugval = await haal();
  assert.equal(statischeTerugval.items.length, 0);
  assert.equal(statischeTerugval.r.headers.get("Cache-Control"), "no-store");
  assert.equal(cache.size, 0);
  kvStuk = false;
  assert.equal((await haal()).items.length, 1);

  const sleutel = [...cache.keys()][0];
  cache.clear();
  const kop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
  const nieuwItem = { ...item, kop };
  const nieuwEnv = {
    ...env,
    NIEUWS: { get: async (key: string) => key === "uur" ? { ...uur, items: [nieuwItem] } : null },
  };
  // Schrijf via een aparte bouwsleutel en publiceer daarna in de gedeelde cache van het lopende verzoek.
  await dagdataEdge({ request: new Request("https://tweede-isolate.test/data.json"), env: nieuwEnv });
  const nieuweCache = [...cache.values()][0];
  cache.clear();
  let meldKvStart!: () => void, laatKvFalen!: () => void;
  const kvGestart = new Promise<void>((ok) => { meldKvStart = ok; });
  const kvWacht = new Promise<void>((ok) => { laatKvFalen = ok; });
  const lijst = dagdataEdge({
    request: new Request("https://nieuwsinkort.nl/data.json"),
    env: { ...env, NIEUWS: { get: async () => { meldKvStart(); await kvWacht; throw new Error("KV weg"); } } },
  });
  await kvGestart;
  cache.set(sleutel, nieuweCache);
  laatKvFalen();
  const pagina = await detail({
    request: new Request(`https://nieuwsinkort.nl${artikelPad(nieuwItem, "2026-12-30")}`),
    env: { ...env, ASSETS: { fetch: async () => new Response(readFileSync("index.html", "utf8"), { headers: { "Content-Type": "text/html" } }) } },
    waitUntil: () => {},
  });
  assert.equal(pagina.status, 200);
  assert.ok((await pagina.text()).includes(`<h1>${kop}</h1>`));
  const lijstRespons = await lijst;
  assert.equal(lijstRespons.headers.get("ETag"), nieuweCache.headers.get("ETag"));
  assert.equal((await lijstRespons.json()).items[0].kop, kop);
  console.log("✓ KV-terugval gebruikt de versie die een andere isolate intussen heeft gepubliceerd");

  cache.clear();
  let meldTrageLezing!: () => void, geefOudeVersieVrij!: () => void;
  const trageLezing = new Promise<void>((ok) => { meldTrageLezing = ok; });
  const oudeVersie = new Promise<void>((ok) => { geefOudeVersieVrij = ok; });
  const trageLijst = dagdataEdge({
    request: new Request("https://nieuwsinkort.nl/data.json"),
    env: { ...env, NIEUWS: { get: async (key: string) => {
      if (key !== "uur") return null;
      meldTrageLezing();
      await oudeVersie;
      return { ...uur, items: [{ ...item, samenvatting: "De politie onderzoekt of het voorwerp in de schuur een explosief is." }] };
    } } },
  });
  await trageLezing;
  cache.set(sleutel, nieuweCache);
  assert.equal((await haal()).items[0].kop, kop);
  geefOudeVersieVrij();
  const trageRespons = await trageLijst;
  assert.equal(trageRespons.headers.get("ETag"), nieuweCache.headers.get("ETag"));
  assert.equal((await trageRespons.json()).items[0].kop, kop);
  assert.equal(cache.get(sleutel)!.headers.get("ETag"), nieuweCache.headers.get("ETag"));
  const naTrageLezing = await detail({
    request: new Request(`https://nieuwsinkort.nl${artikelPad(nieuwItem, "2026-12-30")}`),
    env: { ...env, ASSETS: { fetch: async () => new Response(readFileSync("index.html", "utf8"), { headers: { "Content-Type": "text/html" } }) } },
    waitUntil: () => {},
  });
  assert.match(await naTrageLezing.text(), new RegExp(`<h1>${kop}</h1>`));
  console.log("✓ Een trage geldige KV-versie verdringt de intussen gepubliceerde versie niet");

  nu += 121_000;
  let geefAssetVrij!: () => void;
  const assetWacht = new Promise<void>((ok) => { geefAssetVrij = ok; });
  const achtergrond: Promise<unknown>[] = [];
  const ververstOp = "2026-12-30T09:00:00Z";
  try {
    const traag = dagdataEdge({
      request: new Request("https://nieuwsinkort.nl/data.json"),
      env: {
        ASSETS: { fetch: async () => { await assetWacht; return env.ASSETS.fetch(); } },
        NIEUWS: { get: async (key: string) => key === "uur" ? { ...uur, gegenereerd: ververstOp, items: [nieuwItem] } : null },
      },
      waitUntil: (p) => achtergrond.push(p),
    });
    const snel = await begrens(traag, 7000);
    assert.equal((await snel.json()).items[0].kop, kop);
    assert.equal(snel.headers.get("Cache-Control"), "public, max-age=0, s-maxage=0, must-revalidate");
    assert.equal(achtergrond.length, 1, "de verversing loopt door na het antwoord");
  } finally {
    geefAssetVrij();
    await Promise.all(achtergrond);
  }
  assert.equal((await cache.get(sleutel)!.clone().json()).gegenereerd, ververstOp, "de gedeelde cache is op de achtergrond ververst");
  console.log("✓ Trage opslag levert dagdata vóór de browserdeadline en ververst op de achtergrond");
} finally {
  Date.now = oudeKlok;
  if (oudeCaches) Object.defineProperty(globalThis, "caches", oudeCaches); else delete (globalThis as any).caches;
}
