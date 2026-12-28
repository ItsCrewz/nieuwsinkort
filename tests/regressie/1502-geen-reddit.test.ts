import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { Runner } from "../../worker/src/index";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
const bronnen = JSON.parse(readFileSync("public/bronnen.json", "utf8"));
const verboden = (adres: string) => {
  const host = new URL(adres).hostname.toLowerCase();
  return ["reddit.com", "redd.it"].some((d) => host === d || host.endsWith(`.${d}`));
};
async function volledigeRun(config: unknown, routineItems: unknown[] = []) {
  const kv = new Map<string, string>(), opslag = new Map<string, unknown>(), verzoeken: string[] = [], overtredingen: string[] = [];
  const oudeFetch = globalThis.fetch, oudeNu = Date.now;
  Date.now = () => 1764763200000;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const adres = input instanceof Request ? input.url : String(input);
    verzoeken.push(adres);
    if (verboden(adres)) { overtredingen.push(adres); throw new Error("Reddit-verzoek verboden"); }
    if (new URL(adres).pathname === "/bronnen.json") return Response.json(config);
    if (new URL(adres).pathname === "/data.json") return Response.json({ gegenereerd: new Date(Date.now()).toISOString(), items: routineItems });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const env: any = {
    SITE: "https://lokaal", MODEL: "test",
    NIEUWS: { get: async (k: string, type?: string) => { const v = kv.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; }, put: async (k: string, v: string) => { kv.set(k, v); } },
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) => {
      const jobs = JSON.parse(String(init.body)).jobs;
      return Response.json(await Promise.all(jobs.map(async (j: { url: string }) => {
        try { await fetch(j.url); } catch { /* De controle hieronder ziet ook ingeslikte fouten. */ }
        return { url: j.url, ok: true, status: 200, entries: [], videos: [] };
      })));
    } }) },
  };
  const ctx: any = { storage: { get: async (k: string) => opslag.get(k), put: async (k: string, v: unknown) => { opslag.set(k, v); }, delete: async (k: string) => { opslag.delete(k); }, setAlarm: async () => {}, getAlarm: async () => null }, blockConcurrencyWhile: async (fn: () => Promise<unknown>) => fn() };
  try {
    const resultaat = await new Runner(ctx, env).run(true, 60, undefined, Date.now());
    assert.ok(resultaat.ok, "de volledige run is voltooid");
    assert.ok(verzoeken.length > 2, "ook bronjobs zijn uitgevoerd");
    assert.deepEqual(overtredingen, [], "de worker doet geen Reddit-verzoeken");
    if (routineItems.length) assert.ok(verzoeken.some((adres) => new URL(adres).hostname === "voorbeeld.nl"), "een gewone routinebron blijft beschikbaar voor artikeljobs");
  } finally { globalThis.fetch = oudeFetch; Date.now = oudeNu; }
}
await volledigeRun(bronnen, [
  { geverifieerd: true, kop: "Oud Reddit bericht", ai: "Oude tekst", bronnen: [{ href: "https://www.reddit.com/r/test" }] },
  { geverifieerd: true, kop: "Oud kort bericht", ai: "Oude tekst", bronnen: [{ href: "https://redd.it/test" }] },
  { geverifieerd: true, kop: "Gewoon bericht", ai: "Gewone tekst", bronnen: [{ href: "https://voorbeeld.nl/artikel" }] },
]);
for (const domein of ["www.reddit.com", "redd.it"]) {
  const foutieveBronnen = structuredClone(bronnen);
  foutieveBronnen.groepen[0].bronnen.push({ id: "negatief", naam: "Negatief", feeds: [{ url: `https://${domein}/test` }] });
  await assert.rejects(() => volledigeRun(foutieveBronnen), /geen Reddit-verzoeken/);
}
console.log("ok - volledige worker-run zonder Reddit-verzoeken; negatieve gevallen gedetecteerd");
