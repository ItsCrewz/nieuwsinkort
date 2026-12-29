// #564 karakterisering: neuronen per model in de Function (chat in functions/samenvatting.ts) en de Worker-tabel zijn gelijk aan main vóór #564.
// Deterministisch: nepklant voor AI, vaste usage; Date.now, setTimeout en clearTimeout zijn vervangen (de timeout van 1000 ms vuurt nooit), geen echte klok, timer of netwerk.
import assert from "node:assert/strict";
import { chat } from "../functions/samenvatting";
import { RATES as WORKER_RATES } from "../worker/src/ai";
import type { Meting } from "../src/budget";

const TERUGVAL: [number, number] = [10000, 30000];
// Bevroren: Function op main kende alleen deze drie modellen; al het andere viel terug op [10000, 30000].
const FUNCTION_MAIN: Record<string, [number, number]> = {
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158],
  "@cf/meta/llama-3.2-1b-instruct": [2457, 18252],
  "@cf/meta/llama-3.2-3b-instruct": [4625, 30475],
};
// Bevroren: Worker op main (worker/src/ai.ts); onbekend model viel daar ook terug op [10000, 30000].
const WORKER_MAIN: Record<string, [number, number]> = {
  ...FUNCTION_MAIN,
  "@cf/qwen/qwen3-30b-a3b-fp8": [4625, 30475],
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
};
const ONBEKEND = ["@cf/onbekend/model", "", "@cf/openai/whisper-large-v3-turbo"];

const PT = 120000, CT = 45000;
const nieuweMeting = (): Meting => ({ calls: 0, fails: 0, inTok: 0, outTok: 0, neurons: 0, geschat: 0 } as Meting);
// Neptimers: chat() leest Date.now() en metTimeout zet een setTimeout; beide worden hier vervangen en na afloop hersteld.
async function metNepklok<T>(f: () => Promise<T>): Promise<T> {
  const echt = { now: Date.now, set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const gezet = new Set<number>();
  let id = 0;
  Date.now = () => 1_700_000_000_000;
  globalThis.setTimeout = ((_f: () => void, _ms?: number) => { gezet.add(++id); return id; }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((h: number) => { gezet.delete(h); }) as unknown as typeof clearTimeout;
  try {
    const r = await f();
    assert.equal(gezet.size, 0, "geen openstaande timer na chat()");
    return r;
  } finally { Date.now = echt.now; globalThis.setTimeout = echt.set; globalThis.clearTimeout = echt.clear; }
}
async function neuronen(model: string): Promise<number> {
  const u = nieuweMeting();
  const ai = { run: async () => ({ response: "ok", usage: { prompt_tokens: PT, completion_tokens: CT } }) };
  await metNepklok(() => chat(ai, model, "sys", "user", 100, u, 1000));
  assert.equal(u.inTok, PT); assert.equal(u.outTok, CT);
  return u.neurons;
}
const verwacht = (t: [number, number]) => (PT * t[0] + CT * t[1]) / 1e6;

for (const model of [...Object.keys(WORKER_MAIN), ...ONBEKEND]) {
  const tarief = FUNCTION_MAIN[model] ?? TERUGVAL;
  assert.equal(await neuronen(model), verwacht(tarief), `Function: neuronen voor ${model || "(leeg)"}`);
}
console.log("✓ rates: Function rekent per model (ook onbekend en de extra Worker-modellen) als op main");

for (const [model, tarief] of Object.entries(WORKER_MAIN)) assert.deepEqual(WORKER_RATES[model], tarief, `Worker: ${model}`);
assert.deepEqual(Object.keys(WORKER_RATES).sort(), Object.keys(WORKER_MAIN).sort(), "Worker: geen extra of ontbrekende modellen");
for (const model of ONBEKEND) assert.equal(WORKER_RATES[model] || TERUGVAL, TERUGVAL, `Worker: terugval voor ${model || "(leeg)"}`);
console.log("✓ rates: Worker-tabel en terugval gelijk aan main");
