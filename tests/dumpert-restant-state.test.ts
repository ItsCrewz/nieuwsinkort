import assert from "node:assert/strict";
import { leesState, schrijfState, splitState } from "../worker/src/opslag";
import { bewaarLlmVerschil } from "../worker/src/llm";

const m = new Map<string, unknown>();
const opslag = {
  get: async (k: string) => m.has(k) ? structuredClone(m.get(k)) : undefined,
  put: async (k: string, v: unknown) => { m.set(k, structuredClone(v)); },
  delete: async (k: string) => { m.delete(k); },
};
const oud = {
  datum: "2026-12-29", stAt: 1000, neurons: 12, calls: 2, runs: 1,
  okAt: {
    "nl|nu": "2026-12-29T08:00:00Z",
    "dumpert|dumpert": "2026-12-27T20:30:13.585Z",
    "politiek|nu": "2026-12-29T08:00:00Z",
    "nl|politie": "2026-12-29T08:15:00Z",
  },
  sums: { a: { at: 1000, kop: "Een bericht over Dumpert blijft staan" } },
};
for (const [k, v] of Object.entries(splitState(oud))) m.set(k, v);
m.set("st:at", String(oud.stAt));

const geladen = (await leesState(opslag))!;
const verwacht = structuredClone(oud);
delete (verwacht.okAt as Record<string, string>)["dumpert|dumpert"];
await schrijfState(opslag, geladen.st, geladen.json);
assert.deepEqual(geladen.st, verwacht);
assert.deepEqual((await leesState(opslag))!.st, verwacht);

const opnieuw = (await leesState(opslag))!;
assert.equal(await schrijfState(opslag, opnieuw.st, opnieuw.json), 0);
assert.deepEqual(opnieuw.st, verwacht);
console.log("✓ oude Dumpert-tijdstempel verwijderd; overige state behouden");

let kvWaarde = JSON.stringify(oud);
assert.equal(await bewaarLlmVerschil({
  get: async () => JSON.parse(kvWaarde),
  put: async (_k: string, v: string) => { kvWaarde = v; },
}, {}, {}), true);
assert.deepEqual(JSON.parse(kvWaarde), { ...verwacht, llm: {} });
