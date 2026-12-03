import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { Runner } from "../../worker/src/index";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
// Vaste klok: de Worker-run en de feed-datum komen uit dezelfde nagebootste tijd, nooit uit de echte klok.
const NU = Date.UTC(2026, 10, 4, 10, 0, 0);
const tekst = "Dr. Jansen onderzoekt de belangrijke zaak en verwacht binnenkort meer duidelijkheid over alle betrokkenen. Daarna ander nieuws.";
const afgekort = "Dr. Jansen onderzoekt de belangrijke zaak en verwacht binnenkort meer duidelijkheid over alle betrokkenen.";
const bronnen = { groepen: [{ id: "nl", bronnen: [{ id: "test", naam: "Testbron", feeds: [{ url: "https://voorbeeld.nl/rss" }] }] }] };

async function artikelInvoer(url: string): Promise<{ tekst: string; titel: string; bron: string }> {
  const kv = new Map<string, string>(), opslag = new Map<string, unknown>(), prompts: string[] = [];
  const env: any = {
    SITE: "https://lokaal", MODEL: "m",
    NIEUWS: { get: async (k: string, type?: string) => { const v = kv.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; }, put: async (k: string, v: string) => { kv.set(k, v); } },
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => Response.json(JSON.parse(init.body).jobs.map((j: any) => ({ url: j.url, ok: true, entries: j.url.endsWith("/rss") ? [{ t: "Jansen onderzoekt een belangrijke zaak", l: url, s: tekst, d: NU }] : [], videos: [] }))) }) },
    AI: { run: async (_model: string, args: any) => { prompts.push(args.messages[1].content); return { response: '{"items":[]}' }; } },
  };
  const ctx: any = { storage: { get: async (k: string) => opslag.get(k), put: async (k: string, v: unknown) => { opslag.set(k, v); }, delete: async (k: string) => { opslag.delete(k); }, setAlarm: async () => {}, getAlarm: async () => null }, blockConcurrencyWhile: async (fn: () => Promise<unknown>) => fn() };
  const echteFetch = globalThis.fetch, echteNow = Date.now;
  globalThis.fetch = (async (u: any) => String(u).includes("/bronnen.json") ? Response.json(bronnen) : new Response("nee", { status: 404 })) as any;
  Date.now = () => NU;
  try { await new Runner(ctx, env).run(true); } finally { globalThis.fetch = echteFetch; Date.now = echteNow; }
  const prompt = prompts.find((p) => p.includes("Berichten:\n"));
  assert.ok(prompt, `de Worker verstuurt een artikelprompt voor ${url}`);
  const items = JSON.parse(prompt.split("Berichten:\n")[1]);
  assert.equal(items.length, 1);
  return items[0];
}

// Bedoelde verzamelpagina op Computable: invoer wordt afgekort tot het eerste bericht.
const verzamel = await artikelInvoer("https://www.computable.nl/kort-nieuws-en-meer");
assert.equal(verzamel.tekst, afgekort);
assert.equal(verzamel.titel, "Jansen onderzoekt een belangrijke zaak");
assert.equal(verzamel.bron, "Testbron");
console.log("ok - Worker begrenst de invoer van een Computable-verzamelpagina");
// Zelfde padpatroon op een andere host: gewoon artikel, volledige invoer.
const andereHost = await artikelInvoer("https://voorbeeld.nl/kort-nieuws-en-meer");
assert.equal(andereHost.tekst, tekst);
assert.equal(andereHost.titel, "Jansen onderzoekt een belangrijke zaak");
console.log("ok - Worker behoudt de volledige invoer bij hetzelfde padpatroon op een andere host");
// Gewoon pad op Computable: gewoon artikel, volledige invoer.
const gewoon = await artikelInvoer("https://www.computable.nl/2026/11/04/gewoon-artikel/");
assert.equal(gewoon.tekst, tekst);
console.log("ok - Worker behoudt de volledige invoer bij een gewoon Computable-pad");
