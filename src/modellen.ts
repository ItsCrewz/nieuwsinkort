// Workers AI-modellen en neurontarieven op één plek, gedeeld door de uur-Worker (worker/src/ai.ts, index.ts) en functions/samenvatting.ts.
// Het neuronbudget (BUDGET, zie CLAUDE.md) rekent met deze bedragen: wijzig ze alleen bewust.
export const MODEL_HOOFD = "@cf/google/gemma-4-26b-a4b-it";
export const MODEL_KLEIN = "@cf/meta/llama-3.2-1b-instruct";
export const MODEL_WHISPER = "@cf/openai/whisper-large-v3-turbo";

// De Function (functions/samenvatting.ts) kent alleen deze drie modellen; al het andere valt daar terug op [10000, 30000]. Niet uitbreiden zonder bewuste budgetkeuze.
export const RATES_FUNCTION: Record<string, [number, number]> = { // neuronen per 1M tokens [in, uit]
  [MODEL_HOOFD]: [9091, 27273],
  [MODEL_KLEIN]: [2457, 18252],
  "@cf/meta/llama-3.2-3b-instruct": [4625, 30475],
};

// De Worker (worker/src/ai.ts) kent ook de extra instelbare modellen (MODEL/SMALL_MODEL).
export const RATES: Record<string, [number, number]> = {
  ...RATES_FUNCTION,
  "@cf/qwen/qwen3-30b-a3b-fp8": [4625, 30475],
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
};
