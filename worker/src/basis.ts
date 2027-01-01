import { ams } from "../../src/tijd";
import { Budget } from "./budget";
import type { Runner } from "./index";
import { Fetcher } from "./ophalen";

export interface Env {
  NIEUWS: KVNamespace; AI: Ai; RUNNER: DurableObjectNamespace<Runner>; FETCHER: DurableObjectNamespace<Fetcher>; BUDGET_DO: DurableObjectNamespace<Budget>;
  YOUTUBE_API_KEY?: string; RUN_KEY?: string; GROQ_API_KEY?: string; OPENROUTER_API_KEY?: string; ZAI_API_KEY?: string; MISTRAL_API_KEY?: string; MISTRAL_MAAND_TOKENS?: string; MISTRAL_TUSSENPOOS_MS?: string; SITE: string; MODEL: string; SMALL_MODEL?: string; CAP?: string; BUDGET?: string; NEURON_FACTOR?: string; LLM_TIMEOUT_MS?: string;
}

export { UA } from "./ua";

export const TZ = "Europe/Amsterdam";

// ---------------------------------------------------------------- tijd
export const hhmm = (t: number) => ams(t).hhmm;

export const datumNL = (t = Date.now()) => new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(t));
