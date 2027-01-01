import assert from "node:assert/strict";
import { dagdata } from "../../src/dagdata";
import { Runner } from "../../worker/src/index";
import { leesState } from "../../worker/src/opslag";
import { normLink } from "../../worker/src/cluster";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

const kwartier = 15 * 60e3;
let nu = Date.parse("2026-12-30T12:00:00Z");
const gepubliceerd = nu - kwartier;
const href = heeswijk.bronnen[0].href;
const feed = "https://nos.nl/voorbeeld.rss";
const rss = [heeswijk.ai, heeswijk.samenvatting, ...heeswijk.punten].join(" ");
const stat = { gegenereerd: new Date(gepubliceerd).toISOString(), items: [], filmpjes: [] };
const kv = new Map<string, string>();
const waarden = new Map<string, unknown>();
const opslag = {
  get: async <T>(key: string) => structuredClone(waarden.get(key)) as T | undefined,
  put: async (key: string, value: unknown) => { waarden.set(key, structuredClone(value)); },
  delete: async (key: string) => waarden.delete(key),
  getAlarm: async () => null,
  setAlarm: async () => {},
};
const invoer: string[] = [], controles: string[] = [];
const ctx = { storage: opslag, blockConcurrencyWhile: (fn: () => unknown) => fn() };
let inFeed = true;
let controleBeschikbaar = false;
const env = {
  SITE: "https://nieuwsinkort.example", MODEL: "model", CAP: "1",
  NIEUWS: {
    get: async (key: string, soort?: string) => {
      const tekst = kv.get(key);
      return tekst === undefined ? null : soort === "json" ? JSON.parse(tekst) : tekst;
    },
    put: async (key: string, tekst: string) => { kv.set(key, tekst); },
  },
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_url: string, init: RequestInit) => {
    const { jobs } = JSON.parse(String(init.body)) as { jobs: { url: string; kind: string }[] };
    return Response.json(jobs.map(({ url, kind }) => {
      if (url === feed) return { url, ok: true, status: 200, total: +inFeed, entries: inFeed ? [{ t: heeswijk.kop, s: rss, l: href, d: gepubliceerd }] : [] };
      if (url === href && kind === "og") return { url, ok: true, status: 200, text: heeswijk.beelden[0] };
      return { url, ok: true, status: 200, entries: [], videos: [] };
    }));
  } }) },
  AI: { run: async (_model: string, opties: { messages: { content: string }[] }) => {
    const prompt = opties.messages[1].content;
    if (prompt.includes("Te controleren:\n")) {
      controles.push(prompt);
      return { response: JSON.stringify({ items: controleBeschikbaar ? [{ id: 1, ok: true }] : [] }) };
    }
    if (!prompt.includes("Vat elk bericht samen")) return { response: "{}" };
    invoer.push(prompt);
    return { response: JSON.stringify({ items: [{ id: 1, kop: heeswijk.kop, ai: heeswijk.ai, samenvatting: heeswijk.samenvatting, punten: [] }] }) };
  } },
};
const lijst = () => dagdata({
  request: new Request("https://nieuwsinkort.example/data.json"),
  env: {
    ASSETS: { fetch: async () => Response.json(stat) },
    NIEUWS: { get: (key, opties) => env.NIEUWS.get(key, opties.type) },
  },
});
const echteKlok = Date.now, echteFetch = globalThis.fetch;
try {
  Date.now = () => nu;
  globalThis.fetch = async (input) => {
    const pad = new URL(String(input)).pathname;
    if (pad === "/bronnen.json") return Response.json({ groepen: [{ id: "nl", bronnen: [{ id: "nos", naam: "NOS", feeds: [{ url: feed }] }] }] });
    if (pad === "/data.json") return Response.json(stat);
    return new Response(null, { status: 404 });
  };
  const draai = () => new Runner(ctx as any, env as any).fetch(new Request(`https://do/run?gepland=${nu}`));
  assert.equal((await draai()).status, 200);
  const wacht = JSON.parse(kv.get("uur")!);
  assert.equal(wacht.items.length, 1);
  const [kaart] = wacht.items;
  assert.equal(kaart.alleenLink, true);
  assert.equal(wacht.linkkaartBronnen[kaart.id][0].s, rss);
  assert.equal((await leesState(opslag as any))!.st.somAfgekeurd?.[normLink(href)], undefined, "technische uitval is geen inhoudelijke afkeuring");
  assert.deepEqual((await (await lijst()).json()).items, []);

  inFeed = false;
  controleBeschikbaar = true;
  nu += kwartier;
  assert.equal((await draai()).status, 200);
  const volgende = JSON.parse(kv.get("uur")!);
  assert.equal(volgende.items.length, 1);
  assert.equal(volgende.items[0].id, kaart.id);
  assert.equal(volgende.items[0].geverifieerd, true);
  assert.equal(volgende.linkkaartBronnen, undefined);
  assert.equal(invoer.length, 2, "de volgende dagrun probeert de bewaarde invoer opnieuw");
  assert.equal(controles.length, 2);
  assert.ok(controles[1].includes(heeswijk.samenvatting), "ook de tweede poging controleert de samenvatting");
  const publiek = await (await lijst()).json();
  assert.equal(publiek.items.length, 1);
  assert.equal(publiek.items[0].samenvatting, heeswijk.samenvatting);
} finally {
  Date.now = echteKlok;
  globalThis.fetch = echteFetch;
}
