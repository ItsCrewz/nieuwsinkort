// #564 punt 9: RATES en modelnamen staan op één plek (src/modellen.ts); de bedragen (neuronbudget) blijven identiek.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RATES, RATES_FUNCTION, MODEL_HOOFD, MODEL_KLEIN, MODEL_WHISPER } from "../src/modellen";
import { RATES as WORKER_RATES } from "../worker/src/ai";

// Bevroren tarieven (neuronen per 1M tokens [in, uit]) zoals ze vóór het samenvoegen in worker/src/ai.ts stonden.
const BEVROREN: Record<string, [number, number]> = {
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158],
  "@cf/meta/llama-3.2-1b-instruct": [2457, 18252],
  "@cf/meta/llama-3.2-3b-instruct": [4625, 30475],
  "@cf/qwen/qwen3-30b-a3b-fp8": [4625, 30475],
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
};
assert.deepEqual(RATES, BEVROREN);
assert.equal(WORKER_RATES, RATES, "worker/src/ai.ts exporteert dezelfde tabel");
console.log("✓ modellen: tarieventabel ongewijzigd en gedeeld");

// De modellen die de Function gebruikt, houden hun tarief; het spaarmodel is sinds #1642 Granite 4.0 H Micro.
const OUD_FUNCTION: Record<string, [number, number]> = { "@cf/google/gemma-4-26b-a4b-it": [9091, 27273], "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158], "@cf/meta/llama-3.2-1b-instruct": [2457, 18252], "@cf/meta/llama-3.2-3b-instruct": [4625, 30475] };
assert.deepEqual(RATES_FUNCTION, OUD_FUNCTION, "de Function houdt precies haar drie modellen");
for (const [m, tarief] of Object.entries(OUD_FUNCTION)) assert.deepEqual(RATES[m], tarief, m);
assert.equal(RATES["@cf/onbekend/model"], undefined, "onbekend model blijft zonder eigen tarief (aanroepers vallen terug op [10000, 30000])");
console.log("✓ modellen: tarieven van de Function gelijk");

assert.equal(MODEL_HOOFD, "@cf/google/gemma-4-26b-a4b-it");
assert.equal(MODEL_KLEIN, "@cf/ibm-granite/granite-4.0-h-micro"); // #1642: llama-3.2-1b is afgeschaft
assert.equal(MODEL_WHISPER, "@cf/openai/whisper-large-v3-turbo");
assert.match(readFileSync("worker/wrangler.toml", "utf8"), new RegExp(`MODEL = "${MODEL_HOOFD}"`), "wrangler.toml MODEL = hoofdmodel");
console.log("✓ modellen: namen ongewijzigd en gelijk aan wrangler.toml");

// Geen losse kopieën meer in de bronnen.
for (const bestand of ["functions/samenvatting.ts", "worker/src/index.ts", "worker/src/ai.ts"]) {
  const bron = readFileSync(bestand, "utf8");
  assert.ok(!/@cf\/[a-z0-9-]+\/[\w.-]+/.test(bron), `${bestand} bevat geen letterlijke modelnaam`);
  assert.ok(!/(const|let) RATES\b/.test(bron), `${bestand} definieert RATES niet zelf`);
}
console.log("✓ modellen: geen letterlijke modelnamen of RATES-kopieën in de aanroepers");
