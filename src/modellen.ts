// Workers AI-modellen en neurontarieven op één plek, gedeeld door de uur-Worker (worker/src/ai.ts, index.ts) en functions/samenvatting.ts.
// Het neuronbudget (BUDGET, zie CLAUDE.md) rekent met deze bedragen: wijzig ze alleen bewust.
export const MODEL_HOOFD = "@cf/google/gemma-4-26b-a4b-it";
// Spaarmodel (#1642): @cf/meta/llama-3.2-1b-instruct is door Cloudflare afgeschaft. Granite 4.0 H Micro is goedkoper
// (1542/10158 neuronen per 1M tokens in/uit tegen 2457/18252) en staat in de Workers AI-catalogus.
export const MODEL_KLEIN = "@cf/ibm-granite/granite-4.0-h-micro";
// Terugval binnen Workers AI als het gekozen model afgeschaft of onbekend is (#1642): eerst het spaarmodel, dan het hoofdmodel.
export const MODELLEN_TERUGVAL: readonly string[] = [MODEL_KLEIN, MODEL_HOOFD];
// Kleine modellen: geen JSON-modus (niet overal ondersteund), wel JSON vragen en eruit vissen; iets minder uitvoerruimte.
export const isKleinModel = (model: string) => /llama-3\.2-[13]b|granite-4\.0-h-micro/.test(model);
/** Afgeschaft (HTTP 410 / Workers AI-code 5028) of onbekend model: opnieuw proberen met hetzelfde model heeft geen zin. */
export function isModelWeg(e: unknown): boolean {
  const a = e as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown } | null;
  const tekst = String(a?.message ?? e ?? "");
  const status = [a?.status, a?.statusCode].find((v) => Number.isInteger(v)) as number | undefined;
  const code = Number(a?.code) || Number(/^\s*(?:AiError:\s*)?(\d{4}):/.exec(tekst)?.[1]) || 0;
  if (status === 410 || code === 5028 || /\bHTTP 410\b/.test(tekst)) return true;
  return /deprecat|afgeschaft|no such model|model(?:\s+\S+)?\s+(?:not found|does not exist|is not available)|unknown model|model_not_found/i.test(tekst);
}
export const MODEL_WHISPER = "@cf/openai/whisper-large-v3-turbo";

// De Function (functions/samenvatting.ts) kent alleen deze drie modellen; al het andere valt daar terug op [10000, 30000]. Niet uitbreiden zonder bewuste budgetkeuze.
export const RATES_FUNCTION: Record<string, [number, number]> = { // neuronen per 1M tokens [in, uit]
  [MODEL_HOOFD]: [9091, 27273],
  [MODEL_KLEIN]: [1542, 10158],
  "@cf/meta/llama-3.2-1b-instruct": [2457, 18252],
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
