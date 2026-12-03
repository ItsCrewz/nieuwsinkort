import assert from "node:assert/strict";
import { groq, keten, mistral, retryAfterMs, MISTRAL_TUSSENPOOS, type Aanbieder, type LlmState } from "../worker/src/llm";

// Fake klok: slaap schuift de tijd op; geen echte wachttijd en geen netwerk.
const klok = (start = Date.UTC(2026, 9, 30, 12)) => {
  const k = { nu: start, slapen: [] as number[], wacht: { totaal: 0, nu: () => k.nu, slaap: async (ms: number) => { k.slapen.push(ms); k.nu += ms; } } };
  return k;
};
const v = { sys: "s", user: "u", maxTokens: 10, json: false };
const ruim = { rpm: 1000, rpd: 1000, tpm: 1e6, tpd: 1e7 };
const ok = { tekst: "ok", inTok: 1, outTok: 1 };
const origineel = globalThis.fetch, foutlog = console.error;
console.error = () => {};
try {
  // Retry-After: seconden, HTTP-datum, onleesbaar
  assert.equal(retryAfterMs("2", 0), 2000);
  assert.equal(retryAfterMs("0.5", 0), 500);
  assert.equal(retryAfterMs(new Date(3000).toUTCString(), 1000), 2000);
  assert.equal(retryAfterMs(new Date(0).toUTCString(), 1000), 0);
  assert.equal(retryAfterMs("binnenkort", 0), undefined);
  assert.equal(retryAfterMs(null, 0), undefined);

  // Mistral: standaard 1,1 s, instelbaar, ongeldige waarde valt terug
  assert.equal(mistral("x")!.limieten.tussenpoos, MISTRAL_TUSSENPOOS);
  assert.equal(MISTRAL_TUSSENPOOS, 1100);
  assert.equal(mistral("x", undefined, "2000")!.limieten.tussenpoos, 2000);
  assert.equal(mistral("x", undefined, "-1")!.limieten.tussenpoos, 1100);
  assert.equal(groq("x")!.limieten.tussenpoos, undefined);

  // Opeenvolgende verzoeken naar één aanbieder liggen minstens de tussenpoos uit elkaar
  {
    const k = klok(), starts: number[] = [];
    const a: Aanbieder = { naam: "p", modellen: ["m"], limieten: { ...ruim, tussenpoos: 1100 }, call: async () => { starts.push(k.nu); k.nu += 200; return ok; } };
    const state: LlmState = {};
    for (let i = 0; i < 3; i++) assert.equal(await keten([a], state, v, () => {}, k.wacht), "ok");
    assert.deepEqual(starts.map((s) => s - starts[0]), [0, 1100, 2200]);
    assert.deepEqual(k.slapen, [900, 900]);
    assert.equal(k.wacht.totaal, 1800);
  }

  // Gelijktijdige aanroepen delen de state en reserveren elk een eigen slot
  {
    const k = klok(), starts: number[] = [];
    const a: Aanbieder = { naam: "p", modellen: ["m"], limieten: { ...ruim, tussenpoos: 1100 }, call: async () => { starts.push(k.nu); return ok; } };
    const state: LlmState = {};
    const nu0 = k.nu;
    k.wacht.slaap = async (ms: number) => { k.slapen.push(ms); };
    k.wacht.nu = () => nu0;
    await Promise.all([0, 1, 2].map(() => keten([a], state, v, () => {}, k.wacht)));
    assert.deepEqual(k.slapen, [1100, 2200]);
    assert.deepEqual(state["p:m"].venster.map((x) => x.tijd - nu0), [0, 1100, 2200]);
  }

  // De tussenpoos geldt per aanbieder over alle modellen; een andere aanbieder wacht niet
  {
    const k = klok(), log: string[] = [];
    const a: Aanbieder = { naam: "a", modellen: ["m1", "m2"], limieten: { ...ruim, tussenpoos: 1100 }, call: async (m) => { log.push(`a:${m}@${k.nu}`); throw new Error("AI-aanbieder HTTP 500"); } };
    const b: Aanbieder = { naam: "b", modellen: ["n"], limieten: ruim, call: async (m) => { log.push(`b:${m}@${k.nu}`); return ok; } };
    const t0 = k.nu;
    assert.equal(await keten([a, b], {}, v, () => {}, k.wacht), "ok");
    assert.deepEqual(log, [`a:m1@${t0}`, `a:m1@${t0 + 1500}`, `a:m2@${t0 + 2600}`, `a:m2@${t0 + 4100}`, `b:n@${t0 + 4100}`]);
  }

  // 429 wordt niet herhaald; 5xx wel en elke poging reserveert budget.
  for (const [status, verwacht] of [[429, 1], [503, 2]] as const) {
    const k = klok(); let calls = 0;
    const state: LlmState = {};
    const a: Aanbieder = { naam: "p", modellen: ["m"], limieten: ruim, call: async () => { calls++; throw new Error(`AI-aanbieder HTTP ${status}`); } };
    await assert.rejects(keten([a], state, v, () => {}, k.wacht));
    assert.equal(calls, verwacht);
    assert.equal(state["p:m"].calls, verwacht);
    assert.equal(state["p:m"].tokens, verwacht * 11);
    assert.deepEqual(k.slapen, status === 503 ? [1500] : []);
  }
  {
    const k = klok(); let calls = 0;
    const a: Aanbieder = { naam: "p", modellen: ["m"], limieten: { ...ruim, rpd: 1 }, call: async () => { calls++; throw new Error("AI-aanbieder HTTP 503"); } };
    const state: LlmState = {};
    await assert.rejects(keten([a], state, v, () => {}, k.wacht));
    assert.equal(calls, 1); assert.equal(state["p:m"].calls, 1);
  }

  // Een vastgelopen responsebody krijgt een timeout en één retry, met twee reserveringen.
  {
    const k = klok(); let calls = 0;
    const callbacks: (() => void)[] = [];
    const timer = { zet: (f: () => void) => { callbacks.push(f); return f; }, wis: () => {} };
    const a = mistral("voorbeeld")!;
    globalThis.fetch = (async () => ++calls === 1
      ? { ok: true, json: () => new Promise(() => {}) } as Response
      : Response.json({ choices: [{ message: { content: "antwoord" } }] })) as typeof fetch;
    const state: LlmState = {};
    const resultaat = keten([a], state, v, () => {}, { ...k.wacht, timer });
    for (let i = 0; i < 10 && !calls; i++) await Promise.resolve();
    callbacks[0]();
    assert.equal(await resultaat, "antwoord");
    assert.equal(calls, 2);
    assert.equal(state["mistral:mistral-small-latest"].calls, 2);
  }

} finally {
  globalThis.fetch = origineel;
  console.error = foutlog;
}
console.log("tussenpoos-tests geslaagd");
