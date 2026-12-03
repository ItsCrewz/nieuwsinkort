// Workers AI-modellen en neurontarieven op één plek, gedeeld door de uur-Worker (worker/src/ai.ts, index.ts) en functions/samenvatting.ts.
// Het neuronbudget (BUDGET, zie CLAUDE.md) rekent met deze bedragen: wijzig ze alleen bewust.
export const MODEL_HOOFD = "@cf/google/gemma-4-26b-a4b-it";
export const MODEL_KLEIN = "@cf/meta/llama-3.2-1b-instruct";
export const MODEL_WHISPER = "@cf/openai/whisper-large-v3-turbo";

export const RATES: Record<string, [number, number]> = { // neuronen per 1M tokens [in, uit]
  [MODEL_HOOFD]: [9091, 27273],
  [MODEL_KLEIN]: [2457, 18252],
  "@cf/meta/llama-3.2-3b-instruct": [4625, 30475],
  "@cf/qwen/qwen3-30b-a3b-fp8": [4625, 30475],
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
};
