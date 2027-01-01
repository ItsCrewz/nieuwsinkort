import assert from "node:assert/strict";
import worker, { Runner } from "../../worker/src/index";
import { linkId } from "../../src/artikelid";
import { maakControleTerugval } from "../../src/controle-terugval";
import { normLink } from "../../worker/src/cluster";
import { leesState, schrijfState } from "../../worker/src/opslag";
import { cronSoort } from "../../worker/src/samenvat-wachtrij";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

const nu = Date.UTC(2026, 11, 31, 0), uurMs = 3600e3;
assert.equal(cronSoort(nu - 15 * 60e3), "pauze");
assert.equal(cronSoort(nu), "nacht");
assert.equal(cronSoort(nu + 5 * uurMs), "dag");
assert.equal(cronSoort(Date.UTC(2026, 6, 1, 23)), "pauze");
assert.equal(cronSoort(Date.UTC(2026, 6, 2, 0)), "nacht");
assert.equal(cronSoort(Date.UTC(2026, 6, 2, 4)), "dag");

const eersteBron = heeswijk.bronnen[0];
const sleutel = normLink(eersteBron.href), id = linkId(sleutel);
const t = nu - 3 * uurMs;
const alleenLink = maakControleTerugval({ id, cat: "nl", tijd: "22:00", t, bronnen: [eersteBron] }, heeswijk.kop);
const bestaandeKaart = { ...heeswijk, id: "ander", t, geverifieerd: true };
const uur = { gegenereerd: new Date(t).toISOString(), items: [alleenLink, bestaandeKaart], weer: { versie: "bewaard" }, filmpjes: [{ id: "bewaard" }] };
const stand = {
  datum: "2026-12-30", neuronDag: "2026-12-30", neurons: 9000, calls: 40, runs: 40, sums: {}, links: {}, hashes: {},
  somAfgekeurd: { [sleutel]: nu - 7 * uurMs },
  art: { [sleutel]: [`${heeswijk.kop}. ${heeswijk.ai} ${heeswijk.samenvatting} ${heeswijk.punten.join(" ")}`] },
  artAt: { [sleutel]: nu - 10 * 60e3 },
};

for (const goedgekeurd of [true, false]) {
  const waarden = new Map<string, unknown>();
  const kv = new Map<string, string>([["uur", JSON.stringify(uur)]]);
  const writes: string[] = [], prompts: string[] = [], geplandeRuns: string[] = [];
  const opslag = {
    get: async <T>(k: string) => structuredClone(waarden.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => { waarden.set(k, structuredClone(v)); },
    delete: async (k: string) => waarden.delete(k),
  };
  await schrijfState(opslag as any, structuredClone(stand), {});
  const env = {
    SITE: "https://nieuwsinkort.example", MODEL: "model",
    NIEUWS: {
      get: async (key: string, soort?: string) => kv.has(key) ? soort === "json" ? JSON.parse(kv.get(key)!) : kv.get(key) : null,
      put: async (key: string, waarde: string) => { writes.push(key); kv.set(key, waarde); },
    },
    AI: { run: async (_model: string, o: { messages: { content: string }[] }) => {
      const prompt = o.messages[1].content;
      prompts.push(prompt);
      if (prompt.includes("Te controleren:\n")) return { response: JSON.stringify({ items: [{ id: 1, ok: goedgekeurd, reden: "feit afgekeurd" }] }) };
      assert.ok(prompt.includes(heeswijk.kop));
      return { response: JSON.stringify({ items: [{ id: 1, kop: heeswijk.kop, ai: heeswijk.ai, samenvatting: heeswijk.samenvatting, punten: [] }] }) };
    } },
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_url: string, init: RequestInit) => {
      const { jobs } = JSON.parse(String(init.body));
      assert.deepEqual(jobs, [{ url: eersteBron.href, kind: "og" }]);
      return Response.json([{ url: eersteBron.href, ok: true, status: 200, text: heeswijk.beelden[0] }]);
    } }) },
    RUNNER: { idFromName: (x: string) => x, get: () => ({ fetch: (url: string) => {
      geplandeRuns.push(url);
      return runner.fetch(new Request(url));
    } }) },
  };
  const ctx = { storage: opslag, blockConcurrencyWhile: (fn: () => unknown) => fn() };
  const runner = new Runner(ctx as any, env as any);
  const echteKlok = Date.now, echteFetch = globalThis.fetch;
  try {
    Date.now = () => nu;
    globalThis.fetch = async (input) => {
      assert.equal(new URL(String(input)).pathname, "/data.json");
      return Response.json({ gegenereerd: uur.gegenereerd, items: [], filmpjes: [] });
    };
    await worker.scheduled({ scheduledTime: nu } as any, env as any, {} as any);
    assert.deepEqual(geplandeRuns, [`https://do/run?gepland=${nu}`]);
    assert.equal(prompts.length, 2, "alleen de linkkaart gaat naar de samenvatter en feitencontrole");
    const opgeslagen = (await leesState(opslag as any))!.st;
    assert.equal(opgeslagen.neuronDag, "2026-12-31", "het budget reset bij 00:00 UTC");
    assert.ok(opgeslagen.neurons < 9000);
    assert.equal(waarden.has("vooraf"), false, "de nachtrun plant geen video-alarm");
    const uit = JSON.parse(kv.get("uur")!);
    if (goedgekeurd) {
      assert.equal(uit.items[0].geverifieerd, true);
      assert.equal(uit.items[0].alleenLink, undefined);
      assert.equal(uit.items[0].id, id);
      assert.equal(uit.items[0].samenvatting, heeswijk.samenvatting);
      assert.deepEqual(uit.items[0].beelden, [heeswijk.beelden[0]]);
      assert.ok(writes.includes("data-vooraf"));
    } else {
      assert.equal(writes.includes("uur"), false);
      assert.deepEqual(uit.items[0], alleenLink);
      assert.equal(opgeslagen.somHerkansd[sleutel], true);
    }
    assert.equal(uit.gegenereerd, uur.gegenereerd);
    assert.deepEqual(uit.items[1], bestaandeKaart);
    assert.deepEqual(uit.filmpjes, uur.filmpjes);
    assert.deepEqual(uit.weer, uur.weer);
    assert.equal(writes.includes("meer"), false);
  } finally { Date.now = echteKlok; globalThis.fetch = echteFetch; }
}
console.log("✓ #1683: de nachtrun verwerkt alleen de linkwachtrij met het nieuwe UTC-budget");
