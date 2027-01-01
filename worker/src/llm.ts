// Generieke, opeenvolgende keten met conservatieve reserveringen per model of account.
// Volgorde (#874): hoofdmodel → klein model (kiest index.ts per tier) → externe aanbieder (alleen met sleutel; `externe()` in ai.ts) → extractief (feedtekst, `ruw: true`).
import { llmCode, logLlmFout, LLM_TIMEOUT_MS } from "./llmfout";
import { UA } from "./ua";
import { OPENROUTER_TELLER, verwijderDumpertState } from "./opslag";
import { llmFetch, metRetry, type Timer } from "../../src/llm-aanroep";
export type Teller = { dag: string; calls: number; tokens: number; venster: { tijd: number; tokens: number }[]; maand?: string; maandTokens?: number; dagOp?: boolean };
export type LlmState = Record<string, Teller>;
export type OpenRouterOpslag = (wijzig?: (stand: Teller | undefined) => Teller | undefined) => Promise<Teller | undefined>;
export type Verzoek = { sys: string; user: string; maxTokens: number; json: boolean; timeoutMs?: number };
export type Antwoord = { tekst: string; inTok: number; outTok: number; afgekapt?: boolean };
// tussenpoos: minimale ms tussen twee verzoeken naar dezelfde aanbieder (over alle modellen).
export type Aanbieder = { naam: string; modellen: string[]; limieten: { rpm: number; rpd: number; tpm: number; tpd: number; maandTokens?: number; tussenpoos?: number }; call: (model: string, verzoek: Verzoek) => Promise<Antwoord>; opslag?: OpenRouterOpslag };
export const MISTRAL_TUSSENPOOS = 1100, MAX_RETRY_AFTER = 5000;
// Laat 30 van de 50 Free-subrequests over voor de rest van de uurrun.
export const MAX_EXTERNE_VERZOEKEN_PER_RUN = 20;
const MODEL_WACHT_MS = 60_000;
const ZAI_MODELLEN = ["glm-4.7-flash", "glm-4.5-flash"];
const OPENROUTER_GLM = "z-ai/glm-5.3:free";
const OPENROUTER_MODELLEN = ["google/gemma-4-31b-it:free", OPENROUTER_GLM, "google/gemma-4-26b-a4b-it:free"];

// Retry-After in ms (seconden of HTTP-datum); undefined als hij ontbreekt of onleesbaar is.
export function retryAfterMs(waarde: string | null | undefined, nu: number): number | undefined {
  const s = waarde?.trim();
  if (!s) return undefined;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.ceil(Number(s) * 1000);
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : Math.max(0, t - nu);
}

class HttpFout extends Error {
  constructor(readonly status: number, readonly details: { code?: string; type?: string }, readonly retryAfter: string | null = null, readonly daglimiet = false) { super(`AI-aanbieder HTTP ${status}`); }
}

function openRouterDaglimiet(r: Response, fout: any): boolean {
  const bron = fout?.metadata?.limit_source;
  if (typeof fout?.message === "string" && /free-models-per-day/i.test(fout.message)) return true;
  if (bron === "openrouter_free_tier_per_day") return true;
  // Ook minuutlimieten sturen Remaining: 0. De reset moet om 00:00 UTC vallen.
  const headers = fout?.metadata?.headers;
  const reset = Number(r.headers?.get("x-ratelimit-reset") ?? headers?.["X-RateLimit-Reset"]);
  const ms = reset < 1e12 ? reset * 1000 : reset;
  return (r.headers?.get("x-ratelimit-remaining") ?? String(headers?.["X-RateLimit-Remaining"])) === "0" &&
    Number.isFinite(ms) && ms > 0 && ms % 86_400_000 === 0;
}

async function httpFout(r: Response, sleutel: string, router = false): Promise<HttpFout> {
  const details: { code?: string; type?: string } = {};
  const fout = (await r.json().catch(() => null) as any)?.error;
  for (const veld of ["code", "type"] as const) {
    const waarde = String(fout?.[veld] ?? "");
    if ((/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(waarde) || waarde === "1305") && !waarde.includes(sleutel)) details[veld] = waarde;
  }
  return new HttpFout(r.status, details, r.headers?.get("retry-after") ?? null, router && r.status === 429 && openRouterDaglimiet(r, fout));
}

function groqJson(model: string, v: Verzoek): boolean { return v.json && (model === "openai/gpt-oss-120b" || model === "openai/gpt-oss-20b"); }

export function groq(sleutel?: string): Aanbieder | undefined {
  if (!sleutel) return undefined;
  return { naam: "groq", modellen: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"], limieten: { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200000 },
    async call(model, v) {
      const r = await llmFetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${sleutel}`, "User-Agent": UA }, body: JSON.stringify({ model, messages: [{ role: "system", content: v.sys }, { role: "user", content: v.user }], ...(groqJson(model, v) ? { max_completion_tokens: v.maxTokens * 2, reasoning_effort: "low" } : { max_tokens: v.maxTokens }), temperature: 0.3, ...(v.json ? { response_format: { type: "json_object" } } : {}) }), signal: AbortSignal.timeout(v.timeoutMs ?? LLM_TIMEOUT_MS) });
      if (!r.ok) throw await httpFout(r, sleutel);
      const data: any = await r.json();
      const tekst = data?.choices?.[0]?.message?.content;
      if (typeof tekst !== "string" || !tekst.trim()) throw new Error("Leeg AI-antwoord");
      return { tekst, afgekapt: data?.choices?.[0]?.finish_reason === "length", inTok: data?.usage?.prompt_tokens ?? Math.ceil((v.sys.length + v.user.length) / 3.5), outTok: data?.usage?.completion_tokens ?? Math.ceil(tekst.length / 3.5) };
    } };
}

// Eén lopend verzoek per Worker, ook als de aanroeper al een timeout heeft gekregen.
let zaiBezig = false;

export function zai(sleutel?: string): Aanbieder | undefined {
  if (!sleutel) return undefined;
  return { naam: "zai", modellen: [...ZAI_MODELLEN], limieten: { rpm: 20, rpd: Infinity, tpm: Infinity, tpd: Infinity, tussenpoos: 3000 },
    async call(model, v) {
      if (!ZAI_MODELLEN.includes(model)) throw new Error("Z.AI-model niet toegestaan");
      if (zaiBezig) throw new Error("Z.AI bezig");
      zaiBezig = true;
      try {
        const r = await llmFetch("https://api.z.ai/api/paas/v4/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${sleutel}`, "User-Agent": UA }, body: JSON.stringify({ model, messages: [{ role: "system", content: v.sys }, { role: "user", content: v.user }], max_tokens: v.maxTokens, temperature: 0.3, thinking: { type: "disabled" }, ...(v.json ? { response_format: { type: "json_object" } } : {}) }), signal: AbortSignal.timeout(v.timeoutMs ?? LLM_TIMEOUT_MS) });
        if (!r.ok) throw await httpFout(r, sleutel);
        const data: any = await r.json();
        const tekst = data?.choices?.[0]?.message?.content;
        if (typeof tekst !== "string" || !tekst.trim()) throw new Error("Leeg AI-antwoord");
        return { tekst, afgekapt: data?.choices?.[0]?.finish_reason === "length", inTok: data?.usage?.prompt_tokens ?? Math.ceil((v.sys.length + v.user.length) / 3.5), outTok: data?.usage?.completion_tokens ?? Math.ceil(tekst.length / 3.5) };
      } finally { zaiBezig = false; }
    } };
}

export function openrouter(sleutel?: string, opslag?: OpenRouterOpslag): Aanbieder | undefined {
  if (!sleutel) return undefined;
  return { naam: "openrouter", modellen: [...OPENROUTER_MODELLEN], limieten: { rpm: 20, rpd: 50, tpm: 1000000, tpd: 10000000 }, opslag,
    async call(model, v) {
      if (!model.endsWith(":free") || !OPENROUTER_MODELLEN.includes(model)) throw new Error("OpenRouter-model niet toegestaan");
      const r = await llmFetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${sleutel}`, "User-Agent": UA, "HTTP-Referer": "https://nieuwsinkort.nl", "X-Title": "nieuwsinkort" },
        body: JSON.stringify({
          model, messages: [{ role: "system", content: v.sys }, { role: "user", content: v.user }],
          max_tokens: v.maxTokens, temperature: 0.3,
          // GLM redeneert verplicht. Met lage inspanning blijft meer ruimte voor de eindtekst.
          ...(model === OPENROUTER_GLM ? { reasoning: { effort: "low" } } : {}),
          ...(v.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(v.timeoutMs ?? LLM_TIMEOUT_MS),
      });
      if (!r.ok) throw await httpFout(r, sleutel, true);
      const data: any = await r.json();
      const keuze = data?.choices?.[0];
      // OpenRouter kan fouten ook in de body van een HTTP 200 melden.
      for (const fout of [data?.error, keuze?.error]) {
        const status = Number(fout?.code);
        if (status === 429 || status === 402) throw new HttpFout(status, {}, null, status === 429 && openRouterDaglimiet(r, fout));
      }
      if (data?.error || keuze?.error || keuze?.finish_reason === "error") throw new Error("OpenRouter-antwoord mislukt");
      const tekst = keuze?.message?.content;
      if (typeof tekst !== "string" || !tekst.trim()) throw new Error("Leeg AI-antwoord");
      return { tekst, afgekapt: keuze?.finish_reason === "length", inTok: data?.usage?.prompt_tokens ?? Math.ceil((v.sys.length + v.user.length) / 3.5), outTok: data?.usage?.completion_tokens ?? Math.ceil(tekst.length / 3.5) };
    } };
}

export function mistral(sleutel?: string, maandTokens?: string, tussenpoos?: string): Aanbieder | undefined {
  if (!sleutel) return undefined;
  const max = Number(maandTokens), poos = Number(tussenpoos);
  return { naam: "mistral", modellen: ["mistral-small-latest"], limieten: { rpm: 60, rpd: 2000, tpm: 100000, tpd: 1000000, maandTokens: maandTokens && Number.isSafeInteger(max) && max >= 0 ? max : 30000000, tussenpoos: tussenpoos && Number.isSafeInteger(poos) && poos >= 0 ? poos : MISTRAL_TUSSENPOOS },
    async call(model, v) {
      const r = await llmFetch("https://api.mistral.ai/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${sleutel}`, "User-Agent": UA }, body: JSON.stringify({ model, messages: [{ role: "system", content: v.sys }, { role: "user", content: v.user }], max_tokens: v.maxTokens, temperature: 0.3, ...(v.json ? { response_format: { type: "json_object" } } : {}) }), signal: AbortSignal.timeout(v.timeoutMs ?? LLM_TIMEOUT_MS) });
      if (!r.ok) throw await httpFout(r, sleutel);
      const data: any = await r.json();
      const tekst = data?.choices?.[0]?.message?.content;
      if (typeof tekst !== "string" || !tekst.trim()) throw new Error("Leeg AI-antwoord");
      return { tekst, afgekapt: data?.choices?.[0]?.finish_reason === "length", inTok: data?.usage?.prompt_tokens ?? Math.ceil((v.sys.length + v.user.length) / 3.5), outTok: data?.usage?.completion_tokens ?? Math.ceil(tekst.length / 3.5) };
    } };
}

// Geschatte tokens voor één verzoek (invoer + gereserveerde uitvoer); keten en ruimteVoor gebruiken dezelfde schatting.
const schatVerzoek = (a: Aanbieder, model: string, v: Verzoek) => Math.ceil((v.sys.length + v.user.length) / 3.5) + (a.naam === "groq" && groqJson(model, v) ? v.maxTokens * 2 : v.maxTokens);

// Begin alleen de Mistral-maandtelling opnieuw: de oude stand kan bij dagwissels zijn verdubbeld (#1683).
const maandSleutel = (a: Aanbieder, dag: string) => dag.slice(0, 7) + (a.naam === "mistral" ? ":v2" : "");
const tellerSleutel = (a: Aanbieder, model: string) => a.naam === "openrouter" ? OPENROUTER_TELLER : `${a.naam}:${model}`;
const utcDag = (nu: number) => new Date(nu).toISOString().slice(0, 10);

function tellerVoor(state: LlmState, sleutel: string, dag: string, maand?: string): Teller {
  const t = state[sleutel];
  if (t?.dag === dag) return t;
  // De daglimiet reset om middernacht, het gedeelde minuutvenster loopt door.
  return state[sleutel] = { dag, calls: 0, tokens: 0, venster: sleutel === OPENROUTER_TELLER ? t?.venster || [] : [],
    ...(maand && t?.maand === maand ? { maand, maandTokens: t.maandTokens } : {}) };
}

const dagVol = (t: Teller, l: Aanbieder["limieten"], schatting: number) =>
  t.dagOp || t.calls >= l.rpd || t.tokens + schatting > l.tpd || schatting > l.tpm ||
  (l.maandTokens !== undefined && (t.maandTokens || 0) + schatting > l.maandTokens);
const minuutVol = (venster: Teller["venster"], l: Aanbieder["limieten"], schatting: number) =>
  venster.length >= l.rpm || venster.reduce((n, x) => n + x.tokens, 0) + schatting > l.tpm;

function reserveer(t: Teller, l: Aanbieder["limieten"], schatting: number, nu: number, tijd = nu): boolean {
  t.venster = t.venster.filter((x) => x.tijd > nu - 60000);
  if (dagVol(t, l, schatting) || minuutVol(t.venster, l, schatting)) return false;
  t.calls++;
  t.tokens += schatting;
  if (l.maandTokens !== undefined) t.maandTokens = (t.maandTokens || 0) + schatting;
  t.venster.push({ tijd, tokens: schatting });
  return true;
}

const modelWacht = new WeakMap<LlmState, Map<string, number>>();
const openRouter429 = new WeakMap<LlmState, { dag: string; modellen: Set<string> }>();
const inAfkoeling = (a: Aanbieder, model: string, state: LlmState, nu: number) =>
  (modelWacht.get(state)?.get(`${a.naam}:${model}`) ?? 0) > nu;

function modelAfkoelen(a: Aanbieder, model: string, state: LlmState, nu: number) {
  let stand = modelWacht.get(state);
  if (!stand) modelWacht.set(state, stand = new Map());
  stand.set(`${a.naam}:${model}`, nu + MODEL_WACHT_MS);
}

function openRouterOp(state: LlmState, model: string, dag: string, fout?: unknown): boolean {
  let stand = openRouter429.get(state);
  if (stand?.dag !== dag) openRouter429.set(state, stand = { dag, modellen: new Set() });
  if (!(fout instanceof HttpFout) || fout.status !== 429) {
    stand.modellen.delete(model);
    return false;
  }
  stand.modellen.add(model);
  return fout.daglimiet || OPENROUTER_MODELLEN.every((m) => stand.modellen.has(m));
}
const lokaleOpenRouterBlokkade = new WeakMap<LlmState, string>();

// Past er nog een verzoek binnen de dag-, maand- en minuutlimieten van minstens één model? Zonder iets te reserveren of te wachten (voor de ene terugval, #431).
export function ruimteVoor(aanbieders: Aanbieder[], state: LlmState, v: Verzoek, nu = Date.now()): boolean {
  const dag = utcDag(nu);
  return aanbieders.some((a) => a.modellen.some((model) => {
    const s = schatVerzoek(a, model, v), t = state[tellerSleutel(a, model)], vandaag = !!t && t.dag === dag;
    const maand = t?.maand === maandSleutel(a, dag) ? t.maandTokens || 0 : 0;
    return !inAfkoeling(a, model, state, nu) && s <= a.limieten.tpm && (!vandaag || (!t.dagOp && t.calls < a.limieten.rpd && t.tokens + s <= a.limieten.tpd)) && (a.limieten.maandTokens === undefined || maand + s <= a.limieten.maandTokens);
  }));
}

// Kies de herkansing op basis van de gedeelde teller, zonder alvast een verzoek te reserveren.
export async function ruimteVoorHerpoging(aanbieders: Aanbieder[], state: LlmState, v: Verzoek, klok = Date.now): Promise<boolean> {
  for (const a of aanbieders) {
    if (!a.opslag) {
      if (ruimteVoor([a], state, v, klok())) return true;
      continue;
    }
    let bewaard: Teller | undefined;
    try { bewaard = await a.opslag(); }
    catch { console.error("OpenRouter-teller lezen mislukt"); continue; }
    const nu = klok(), dag = utcDag(nu);
    if (lokaleOpenRouterBlokkade.get(state) === dag) continue;
    const stand = tellerVoor(bewaard ? { [OPENROUTER_TELLER]: bewaard } : {}, OPENROUTER_TELLER, dag);
    const venster = stand.venster.filter((x) => x.tijd > nu - 60000);
    if (a.modellen.some((model) => {
      const schatting = schatVerzoek(a, model, v);
      return !inAfkoeling(a, model, state, nu) && !dagVol(stand, a.limieten, schatting) && !minuutVol(venster, a.limieten, schatting);
    })) return true;
  }
  return false;
}

// ---- dagstanden samenvoegen (#431): Worker (`state.llm`) en Pages Function (`groq-chat:<dag>`) houden elk een stand bij.
// Een keten krijgt de som als beginstand, daarna wordt alleen het verschil bij een verse stand opgeteld; zo verliest geen van beide de ander.
export const kopieStand = (s: LlmState): LlmState => JSON.parse(JSON.stringify(s || {}));
/** Beginstand voor een keten: `eigen` plus wat `ander` vandaag al gebruikte (alleen aanbieder-sleutels met `voorvoegsel`). */
export function somStand(eigen: LlmState, ander: LlmState | null | undefined, dag: string, voorvoegsel = "groq:"): LlmState {
  const uit = kopieStand(eigen);
  for (const [k, o] of Object.entries(ander || {})) {
    if (!k.startsWith(voorvoegsel) || !o || o.dag !== dag) continue;
    const t = uit[k] && uit[k].dag === dag ? uit[k] : (uit[k] = { dag, calls: 0, tokens: 0, venster: [] });
    t.calls += +o.calls || 0; t.tokens += +o.tokens || 0; t.venster = [...t.venster, ...(o.venster || [])];
  }
  return uit;
}
/** Wat een keten aan de stand toevoegde (na - voor); een nieuwe dag begint opnieuw. */
export function verschilStand(voor: LlmState, na: LlmState): LlmState {
  const d: LlmState = {};
  for (const [k, n] of Object.entries(na)) {
    const v = voor[k], zelfde = v && v.dag === n.dag;
    const laatste = v && (zelfde || k === OPENROUTER_TELLER) ? Math.max(-Infinity, ...v.venster.map((x) => x.tijd)) : -Infinity;
    d[k] = { dag: n.dag, calls: Math.max(0, n.calls - (zelfde ? v.calls : 0)), tokens: Math.max(0, n.tokens - (zelfde ? v.tokens : 0)), venster: n.venster.filter((x) => x.tijd > laatste),
      ...(n.dagOp && (!zelfde || !v.dagOp) ? { dagOp: true } : {}),
      // maandtotaal loopt over dagen heen: ook na een dagwissel alleen het verschil, anders verdubbelt het (#1683)
      ...(n.maand ? { maand: n.maand, maandTokens: Math.max(0, (n.maandTokens || 0) - (v?.maand === n.maand ? v.maandTokens || 0 : 0)) } : {}) };
  }
  return d;
}
/** Telt een verschil op bij een verse stand (muteert `basis`); een andere dag in `basis` wordt vervangen. */
export function telOp(basis: LlmState, verschil: LlmState): LlmState {
  for (const [k, d] of Object.entries(verschil)) {
    if (!d.calls && !d.tokens && !d.maandTokens && !d.dagOp && !(k === OPENROUTER_TELLER && d.venster.length)) continue;
    const t = tellerVoor(basis, k, d.dag, d.maand);
    t.calls += d.calls; t.tokens += d.tokens; t.venster = [...t.venster, ...d.venster].filter((x) => x.tijd > Date.now() - 60000);
    if (d.dagOp) t.dagOp = true;
    if (d.maand) { if (t.maand !== d.maand) { t.maand = d.maand; t.maandTokens = 0; } t.maandTokens = (t.maandTokens || 0) + (d.maandTokens || 0); }
  }
  return basis;
}
/** Schrijft het verbruik van een run bij in de bestaande `state` (voor als de run halverwege faalt of `state` niet weggeschreven werd); fouten worden gelogd, niet gegooid. */
export async function bewaarLlmVerschil(kv: { get(k: string, t: "json"): Promise<any>; put(k: string, v: string): Promise<unknown> }, voor: LlmState, na: LlmState): Promise<boolean> {
  try {
    const vers = await kv.get("state", "json");
    if (!vers) return false;
    telOp(vers.llm ||= {}, verschilStand(voor, na));
    verwijderDumpertState(vers);
    await kv.put("state", JSON.stringify(vers));
    return true;
  } catch (x) { console.error("KV-schrijffout state (llm)", x); return false; }
}
/** Groq-tokens van één dag, opgeteld over alle modellen en alle gegeven standen. */
export const groqTokens = (dag: string, ...standen: (LlmState | null | undefined)[]) =>
  standen.reduce((n, s) => n + Object.entries(s || {}).reduce((m, [k, t]) => m + (k.startsWith("groq:") && t?.dag === dag ? +t.tokens || 0 : 0), 0), 0);

export type Wacht = { totaal: number; nu?: () => number; slaap?: (ms: number) => Promise<void>; timer?: Timer; verzoekenOver?: number };

export async function keten(aanbieders: Aanbieder[], state: LlmState, v: Verzoek, gebruik: (naam: string, model: string, antwoord: Antwoord) => void, wacht: Wacht = { totaal: 0 }, bijFout?: (naam: string, e: unknown) => void): Promise<string> {
  const klok = wacht.nu || Date.now;
  const geenVerzoekenOver = () => wacht.verzoekenOver === 0;
  const slaap = async (ms: number) => { if (ms <= 0) return; wacht.totaal += ms; await (wacht.slaap || ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))))(ms); };
  // Eerstvolgende vrije tijd voor de aanbieder; het venster bevat ook nog lopende reserveringen.
  const slot = (a: Aanbieder, vanaf: number) => {
    let laatste = -Infinity;
    for (const [k, t] of Object.entries(state)) if (k.startsWith(`${a.naam}:`)) for (const x of t.venster) laatste = Math.max(laatste, x.tijd);
    return Math.max(vanaf, laatste + (a.limieten.tussenpoos || 0));
  };
  let aangeroepen = false;
  pogingen: for (let poging = 0; poging < 2; poging++) {
  let alleenVenster = true, modellen = 0, eerste = Infinity;
  for (const a of aanbieders) for (const model of a.modellen) {
    if (geenVerzoekenOver()) break pogingen;
    modellen++;
    if (inAfkoeling(a, model, state, klok())) { alleenVenster = false; continue; }
    const opslag = a.opslag;
    const schatting = schatVerzoek(a, model, v);
    const sleutel = tellerSleutel(a, model);
    const dagGeblokkeerd = (dag: string) => lokaleOpenRouterBlokkade.get(state) === dag;
    let stand = state;
    if (opslag) {
      if (dagGeblokkeerd(utcDag(klok()))) { alleenVenster = false; continue; }
      try {
        const bewaard = await opslag();
        stand = bewaard ? { [OPENROUTER_TELLER]: bewaard } : {};
      } catch {
        console.error("OpenRouter-teller lezen mislukt");
        alleenVenster = false;
        continue;
      }
    }
    const nu = klok(), dag = utcDag(nu);
    const gedeeld = sleutel === OPENROUTER_TELLER;
    const maand = maandSleutel(a, dag);
    let t = tellerVoor(stand, sleutel, dag, maand);
    if (a.limieten.maandTokens !== undefined && t.maand !== maand) { t.maand = maand; t.maandTokens = 0; }
    t.venster = t.venster.filter((x) => x.tijd > nu - 60000);
    if (dagVol(t, a.limieten, schatting)) { alleenVenster = false; continue; }
    if (minuutVol(t.venster, a.limieten, schatting)) {
      const venster = [...t.venster].sort((x, y) => x.tijd - y.tijd);
      while (venster.length && minuutVol(venster, a.limieten, schatting)) {
        const vervalt = venster.shift()!.tijd + 60000 - nu;
        if (!minuutVol(venster, a.limieten, schatting)) eerste = Math.min(eerste, vervalt);
      }
      continue;
    }
    alleenVenster = false;
    let dagOp = false;
    try {
      const antwoord = await metRetry(async () => {
        if (geenVerzoekenOver()) throw new Error("Budget voor externe AI-verzoeken uitgeput");
        if (opslag) {
          let gereserveerd: Teller | undefined;
          do {
            gereserveerd = await opslag((laatst) => {
              const tijd = klok();
              const vandaag = utcDag(tijd);
              if (dagGeblokkeerd(vandaag)) return undefined;
              const vers = tellerVoor(laatst ? { [sleutel]: laatst } : {}, sleutel, vandaag);
              return reserveer(vers, a.limieten, schatting, tijd) ? vers : undefined;
            });
            if (!gereserveerd) throw new Error("AI-budget uitgeput");
          } while (gereserveerd.dag !== utcDag(klok()));
        } else {
          if (gedeeld) t = tellerVoor(state, sleutel, utcDag(klok()), maand);
          const tijd = slot(a, klok());
          if (!reserveer(t, a.limieten, schatting, klok(), tijd)) throw new Error("AI-budget uitgeput");
          await slaap(tijd - klok());
        }
        if (inAfkoeling(a, model, state, klok())) throw new Error("AI-model koelt af");
        if (wacht.verzoekenOver !== undefined) {
          if (geenVerzoekenOver()) throw new Error("Budget voor externe AI-verzoeken uitgeput");
          wacht.verzoekenOver--;
        }
        aangeroepen = true;
        const gestart = klok();
        try {
          const antwoord = await a.call(model, v);
          if (gedeeld && utcDag(gestart) === utcDag(klok())) openRouterOp(state, model, utcDag(gestart));
          return antwoord;
        } catch (e) {
          if (e instanceof HttpFout && (gedeeld || a.naam === "zai") && (e.status === 429 || e.status === 402)) {
            modelAfkoelen(a, model, state, klok());
          }
          const blokdag = utcDag(klok());
          dagOp = gedeeld && utcDag(gestart) === blokdag && openRouterOp(state, model, blokdag, e);
          if (dagOp) {
            // De keten stopt met OpenRouter zodra de daglimiet is gemeld, ook bij een opslagfout.
            if (opslag) {
              lokaleOpenRouterBlokkade.set(state, blokdag);
              const bewaarBlokkade = () => opslag((laatst) => {
                if (utcDag(klok()) !== blokdag) return undefined;
                const teller = tellerVoor(laatst ? { [sleutel]: laatst } : {}, sleutel, blokdag);
                teller.dagOp = true;
                return teller;
              });
              try { await bewaarBlokkade().catch(() => bewaarBlokkade()); }
              catch { console.error("OpenRouter-dagblokkade opslaan mislukt"); }
            } else tellerVoor(state, sleutel, blokdag).dagOp = true;
          }
          throw e;
        }
      }, { model, timer: wacht.timer, timeoutMs: v.timeoutMs ?? LLM_TIMEOUT_MS, magRetry: () => a.naam !== "zai", slaap, nu: klok,
        log: () => {}, onFout: (e, soort, duur) => {
          bijFout?.(a.naam, e);
          const melding = e instanceof Error ? e.message : "";
          const http = /^AI-aanbieder HTTP (\d{3})$/.exec(melding);
          const details = e instanceof HttpFout && Object.keys(e.details).length ? [e.details] : [];
          console.error("AI-aanbieder mislukt", a.naam, model, http ? `HTTP ${http[1]}` : melding === "Leeg AI-antwoord" ? melding : "overige fout", ...details);
          logLlmFout(dagOp ? "LLM_BUDGET" : soort === "timeout" ? "LLM_TIMEOUT" : llmCode(e), a.naam, model, duur);
        } });
      gebruik(a.naam, model, antwoord); return antwoord.tekst;
    } catch { /* Volgend model of volgende aanbieder. */ }
  }
  if (poging || !modellen || !alleenVenster || eerste > 20000 || wacht.totaal + eerste > 180000 || !Number.isFinite(eerste)) break;
  await slaap(eerste);
  }
  // Niets aangeroepen (limieten, geen modellen): dat is een budgetuitkomst, geen aanbiederfout.
  if (!aangeroepen) logLlmFout("LLM_BUDGET", "keten", "-", 0);
  throw new Error("AI-keten uitgeput");
}
