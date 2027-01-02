// #1653: volledige Runner-runs. Een bericht valt uit de feed; de gepubliceerde kaart blijft, zonder nieuwe AI-aanroep.
import assert from "node:assert/strict";
import { dagdata } from "../../src/dagdata";
import { Runner } from "../../worker/src/index";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

const kwartier = 15 * 60e3, start = Date.parse("2026-12-30T12:00:00Z");
let nu = start, inFeed = true, aanroepen = 0;
let oudeLezing: { tekst: string | null } | null = null;
const href = heeswijk.bronnen[0].href, feed = "https://nos.nl/voorbeeld.rss";
const rss = [heeswijk.ai, heeswijk.samenvatting, ...heeswijk.punten].join(" ");
const kv = new Map<string, string>(), waarden = new Map<string, unknown>();
const opslag = {
  get: async (k: string) => structuredClone(waarden.get(k)),
  put: async (k: string, v: unknown) => { waarden.set(k, structuredClone(v)); },
  delete: async (k: string) => waarden.delete(k),
  getAlarm: async () => null, setAlarm: async () => {},
};
const env = {
  SITE: "https://nieuwsinkort.example", MODEL: "model",
  NIEUWS: {
    get: async (k: string, soort?: string) => { const t = k === "uur" && oudeLezing ? oudeLezing.tekst ?? undefined : kv.get(k); return t === undefined ? null : soort === "json" ? JSON.parse(t) : t; },
    put: async (k: string, t: string) => { kv.set(k, t); },
  },
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) => Response.json((JSON.parse(String(init.body)).jobs as { url: string }[]).map(({ url }) =>
    url === feed && inFeed ? { url, ok: true, status: 200, total: 1, entries: [{ t: heeswijk.kop, s: rss, l: href, d: start - kwartier }] } : { url, ok: true, status: 200, entries: [], videos: [] })) }) },
  AI: { run: async (_m: string, o: { messages: { content: string }[] }) => {
    const prompt = o.messages[1].content;
    if (prompt.includes("Te controleren:\n")) { aanroepen++; return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) }; }
    if (!prompt.includes("Vat elk bericht samen")) return { response: "{}" };
    aanroepen++;
    return { response: JSON.stringify({ items: [{ id: 1, kop: heeswijk.kop, ai: heeswijk.ai, samenvatting: heeswijk.samenvatting, punten: [] }] }) };
  } },
};
const echteKlok = Date.now, echteFetch = globalThis.fetch;
try {
  Date.now = () => nu;
  globalThis.fetch = async (input) => {
    const pad = new URL(String(input)).pathname;
    if (pad === "/bronnen.json") return Response.json({ groepen: [{ id: "nl", bronnen: [{ id: "nos", naam: "NOS", feeds: [{ url: feed }] }] }] });
    if (pad === "/data.json") return Response.json({ gegenereerd: new Date(start - 6 * 3600e3).toISOString(), items: [], filmpjes: [] });
    return new Response(null, { status: 404 });
  };
  const draai = async () => {
    const res = await new Runner({ storage: opslag, blockConcurrencyWhile: (fn: () => unknown) => fn() } as any, env as any).fetch(new Request(`https://do/run?gepland=${nu}`));
    assert.equal(res.status, 200);
    return JSON.parse(kv.get("uur")!);
  };
  const [eerste] = (await draai()).items;
  assert.equal(eerste.geverifieerd, true);
  const na = aanroepen;

  inFeed = false;
  for (let n = 0; n < 3; n++) {
    nu += 60 * 60e3;
    const uur = await draai();
    assert.equal(uur.gegenereerd, new Date(nu).toISOString());
    assert.deepEqual(uur.items.map((i: any) => i.id), [eerste.id]);
    assert.equal(uur.items[0].samenvatting, eerste.samenvatting);
  }
  assert.equal(aanroepen, na, "bewaarde kaarten kosten geen AI");

  // KV loopt achter (geen of een oudere versie): niet publiceren, anders is de kaart weg
  nu += 15 * 60e3;
  const laatste = kv.get("uur"), vooraf = kv.get("data-vooraf");
  assert.ok(vooraf?.includes(eerste.id));
  const publiek = async () => {
    const res = await dagdata({ request: new Request("https://nieuwsinkort.example/data.json"), env: {
      NIEUWS: { get: (k: string, o: { type: string }) => env.NIEUWS.get(k, o.type) },
      ASSETS: { fetch: async () => Response.json({ gegenereerd: new Date(start - 6 * 3600e3).toISOString(), items: [], filmpjes: [] }) },
    } } as any);
    return ((await res.json()) as any).items.map((i: any) => i.id);
  };
  for (const tekst of [null, JSON.stringify({ gegenereerd: new Date(start - kwartier).toISOString(), items: [], filmpjes: [] })]) {
    oudeLezing = { tekst };
    assert.deepEqual((await draai()).items.map((i: any) => i.id), [eerste.id]);
    assert.equal(kv.get("uur"), laatste);
    assert.equal(kv.get("data-vooraf"), vooraf);
    assert.deepEqual(await publiek(), [eerste.id]);
    nu += 15 * 60e3; // voorbij de publicatierem: zonder de blokkade zou de oude versie nu data-vooraf vullen
  }
  oudeLezing = null;

  // na middernacht begint de dag opnieuw
  nu = Date.parse("2026-12-31T06:00:00Z");
  assert.deepEqual((await draai()).items, []);
} finally { Date.now = echteKlok; globalThis.fetch = echteFetch; }
console.log("✓ dagkaarten blijven over meerdere runs staan en vervallen om middernacht");
