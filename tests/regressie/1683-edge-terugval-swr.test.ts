// #1683: KV-uitval mag de dagcache niet legen, en /data.json krijgt geen browser-SWR waardoor het achterloopt op de detailpagina.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dagdataEdge } from "../../src/dagdata";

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

  // Zonder eerdere dagcache wordt de terugval na herstel gewoon vervangen.
  cache.clear();
  kvStuk = true;
  assert.equal((await haal()).items.length, 0);
  kvStuk = false;
  nu += 121_000;
  assert.equal((await haal()).items.length, 1);
  console.log("✓ KV-terugval leegt de dagcache niet en /data.json heeft geen browser-SWR");
} finally {
  Date.now = oudeKlok;
  if (oudeCaches) Object.defineProperty(globalThis, "caches", oudeCaches); else delete (globalThis as any).caches;
}
