import assert from "node:assert/strict";
import { chat, summarizeMetVerificatie, type In, type Usage } from "../worker/src/ai";
import { keten, kopieStand, MAX_EXTERNE_VERZOEKEN_PER_RUN, openrouter, ruimteVoor, telOp, verschilStand, type LlmState, type Teller } from "../worker/src/llm";
import kaart from "./regressie/fixtures/1683-uitval-nibc.json";

const origineel = globalThis.fetch;
const foutlog = console.error;
const sleutel = "voorbeeld-openrouter";
const urlOpenRouter = "https://openrouter.ai/api/v1/chat/completions";
const verzoek = { sys: "systeem", user: "vraag", maxTokens: 100, json: true };
const ok = (content: string | null = "antwoord") => Response.json({
  choices: [{ message: { content } }], usage: { prompt_tokens: 2, completion_tokens: 3 },
});

assert.equal(openrouter(), undefined);
assert.equal(openrouter(""), undefined);
const aanbieder = openrouter(sleutel)!;
const modellen = ["google/gemma-4-31b-it:free", "z-ai/glm-5.3:free", "google/gemma-4-26b-a4b-it:free"];
assert.deepEqual(aanbieder.modellen, modellen);

const verzoeken: string[] = [];
let antwoord: (url: string, model: string, prompt: string) => Response;
console.error = () => {};
try {
  globalThis.fetch = async (input, init) => {
    const url = String(input), body = JSON.parse(String(init?.body));
    verzoeken.push(url === urlOpenRouter ? body.model : url);
    if (url === urlOpenRouter) {
      const headers = new Headers(init?.headers);
      assert.equal(init?.method, "POST");
      assert.equal(headers.get("Authorization"), `Bearer ${sleutel}`);
      assert.equal(headers.get("HTTP-Referer"), "https://nieuwsinkort.nl");
      assert.equal(headers.get("X-Title"), "nieuwsinkort");
      assert.ok(modellen.includes(body.model));
      assert.deepEqual(body.response_format, { type: "json_object" });
      assert.deepEqual(body.reasoning, body.model === modellen[1] ? { effort: "low" } : undefined);
    }
    return antwoord(url, body.model, body.messages[1].content);
  };
  await assert.rejects(aanbieder.call("betaald/model", verzoek), /niet toegestaan/);
  assert.deepEqual(verzoeken, []);

  // De productie-ingang probeert eerst Groq en valt bij null of lege inhoud door naar het volgende gratis model.
  antwoord = (url, model) => {
    if (url.includes("groq.com")) return new Response(null, { status: 429 });
    assert.equal(url, urlOpenRouter);
    return ok(model === modellen[0] ? null : model === modellen[1] ? "  " : "antwoord");
  };
  const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: {
    sleutel: "voorbeeld-groq", openrouterSleutel: sleutel, mistralSleutel: "voorbeeld-mistral", state: {},
  } };
  const vraag = () => chat(undefined as unknown as Ai, "cf", verzoek.sys, verzoek.user, verzoek.maxTokens, usage, true, true);
  assert.equal(await vraag(), "antwoord");
  assert.equal(usage.laatsteBron, "openrouter");
  assert.deepEqual(usage.aanbieders?.openrouter, { inTok: 2, outTok: 3 });
  assert.equal(usage.neurons, 0);
  assert.deepEqual(verzoeken.slice(0, 3), Array(3).fill("https://api.groq.com/openai/v1/chat/completions"));
  assert.deepEqual(verzoeken.slice(3), modellen);

  verzoeken.length = 0;
  antwoord = (_url, model) => model === modellen[0]
    ? Response.json({ choices: [{ message: { content: "gedeeltelijk antwoord" }, finish_reason: "error" }] })
    : ok();
  assert.equal(await keten([aanbieder], {}, verzoek, () => {}), "antwoord");
  assert.deepEqual(verzoeken, modellen.slice(0, 2));

  const invoer: In[] = [{ id: 1, cat: kaart.cat, bronnen: [kaart.bronnen[0].site], titels: [kaart.kop], tekst: `${kaart.ai} ${kaart.samenvatting}` }];
  const som = { id: 1, kop: kaart.kop, ai: kaart.ai, samenvatting: kaart.samenvatting, punten: [] };
  let batchTijd = Date.UTC(2026, 11, 31, 12);
  const runWacht = {
    totaal: 0, verzoekenOver: MAX_EXTERNE_VERZOEKEN_PER_RUN, nu: () => batchTijd,
    slaap: async (ms: number) => { batchTijd += ms; },
  };
  const runGebruik: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: {
    openrouterSleutel: sleutel, mistralSleutel: "voorbeeld-mistral", cloudflare: false, state: {}, wacht: runWacht,
  } };
  const urlMistral = "https://api.mistral.ai/v1/chat/completions";
  antwoord = (url) => new Response(null, { status: url === urlOpenRouter ? 503 : 402 });
  verzoeken.length = 0;
  for (let batch = 0; batch < 8; batch++) {
    await assert.rejects(summarizeMetVerificatie(undefined as unknown as Ai, "cf", invoer, runGebruik), /AI-keten uitgeput/);
    batchTijd += 61_000; // Het minuutvenster mag het runplafond niet maskeren.
  }
  assert.equal(verzoeken.length, 20);
  assert.deepEqual(verzoeken.slice(0, 7), [...modellen.flatMap((model) => [model, model]), urlMistral]);
  assert.equal(verzoeken.filter((model) => model === urlMistral).length, 2);
  assert.equal(runWacht.verzoekenOver, 0);

  for (const uitkomst of ["goedgekeurd", "afgekeurd", "uitval"]) {
    let controles = 0, samenvattingen = 0;
    antwoord = (_url, _model, prompt) => {
      if (prompt.includes("Te controleren:\n")) {
        controles++;
        return ok(uitkomst === "uitval" ? "geen JSON" : JSON.stringify({ items: [{ id: 1, ok: uitkomst === "goedgekeurd" }] }));
      }
      samenvattingen++;
      return ok(JSON.stringify({ items: [som] }));
    };
    const gebruik: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: {
      openrouterSleutel: sleutel, cloudflare: false, state: {},
    } };
    const afgekeurd = new Set<number>(), controleUitval = new Set<number>();
    const publiceerbaar = await summarizeMetVerificatie(undefined as unknown as Ai, "cf", invoer, gebruik, { afgekeurd, controleUitval });
    assert.deepEqual([...publiceerbaar.keys()], uitkomst === "goedgekeurd" ? [1] : []);
    assert.deepEqual([...afgekeurd], uitkomst === "afgekeurd" ? [1] : []);
    assert.deepEqual([...controleUitval], uitkomst === "uitval" ? [1] : []);
    assert.equal(controles, uitkomst === "afgekeurd" ? 2 : 1);
    assert.equal(samenvattingen, controles);
    assert.equal(gebruik.laatsteBron, "openrouter");
  }

  for (const limiet of ["daglimiet", "dagblokkade", "minuutlimiet", "leesfout"]) {
    const tijd = Date.UTC(2026, 11, 31, 12);
    const bewaard: Teller = {
      dag: "2026-12-31", calls: limiet === "daglimiet" ? 50 : 20, tokens: 100,
      dagOp: limiet === "dagblokkade",
      venster: limiet === "minuutlimiet" ? Array.from({ length: 20 }, () => ({ tijd, tokens: 5 })) : [],
    };
    let controles = 0, samenvattingen = 0;
    const ai = { run: async (_model: string, o: { messages: { content: string }[] }) => {
      if (o.messages[1].content.includes("Te controleren:\n")) {
        return { response: { items: [{ id: 1, ok: ++controles === 2, reden: "toeschrijving ontbreekt" }] } };
      }
      samenvattingen++;
      return { response: { items: [som] } };
    } } as unknown as Ai;
    const gebruik: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: {
      openrouterSleutel: sleutel, state: {}, wacht: { totaal: 0, nu: () => tijd },
      openrouterOpslag: async (wijzig) => {
        assert.equal(wijzig, undefined);
        if (limiet === "leesfout") throw new Error("Opslagfout");
        return structuredClone(bewaard);
      },
    } };
    verzoeken.length = 0;
    const publiceerbaar = await summarizeMetVerificatie(ai, "cf", invoer, gebruik);
    assert.deepEqual([...publiceerbaar.keys()], [1], limiet);
    assert.equal(samenvattingen, 2);
    assert.equal(controles, 2);
    assert.deepEqual(verzoeken, []);
  }

  let nu = Date.UTC(2026, 11, 31, 23, 58, 30);
  const wacht = { totaal: 0, nu: () => nu, slaap: async (ms: number) => { nu += ms; } };
  const state: LlmState = {};
  const draai = (stand: LlmState, modelIndex?: number) => keten(
    [modelIndex === undefined ? aanbieder : { ...aanbieder, modellen: [modellen[modelIndex]] }],
    stand, verzoek, () => {}, wacht,
  );
  antwoord = () => ok();
  verzoeken.length = 0;
  // Gelijktijdige aanroepen met verschillende modellen delen ook hun lopende reserveringen.
  const minuut = await Promise.allSettled(Array.from({ length: 21 }, (_, i) => draai(state, i % 3)));
  assert.equal(minuut.filter((r) => r.status === "fulfilled").length, 20);
  assert.equal(verzoeken.length, 20);
  nu += 60_000;
  for (let i = 0; i < 20; i++) await draai(state, i % 3);
  assert.equal(verzoeken.length, 40);
  nu = Date.UTC(2027, 0, 1);
  // Middernacht opent de daglimiet, maar het voorgaande minuutvenster blijft meetellen.
  await assert.rejects(draai(state), /uitgeput/);
  assert.equal(verzoeken.length, 40);

  for (let i = 0; i < 50; i++) {
    nu += 61_000;
    await draai(state, i % 3);
  }
  assert.equal(verzoeken.length, 90);
  assert.equal(ruimteVoor([aanbieder], state, verzoek, nu), false);
  await assert.rejects(draai(state), /uitgeput/);
  assert.equal(verzoeken.length, 90);
  nu += 86_400_000;
  assert.equal(ruimteVoor([aanbieder], state, verzoek, nu), true);
  await draai(state);

  // Een losse 429 koelt alleen dat model af, ook bij een uitgeput minuutvenster van de aanbieder.
  {
    const stand: LlmState = {};
    let keren = 0;
    antwoord = (_url, model) => model === modellen[0] && keren++ === 0
      ? new Response(null, { status: 429, headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String((nu + 30_000) / 1000) } })
      : ok();
    verzoeken.length = 0;
    await draai(stand);
    await draai(stand);
    assert.deepEqual(verzoeken, [modellen[0], modellen[1], modellen[1]]);
    nu += 60_000;
    await draai(stand);
    assert.equal(verzoeken.at(-1), modellen[0]);
  }

  for (const fout of [
    () => new Response(null, { status: 429 }),
    () => Response.json({ error: { code: 429 } }),
  ]) {
    const stand: LlmState = {};
    usage.llm = { openrouterSleutel: sleutel, mistralSleutel: "voorbeeld-mistral", state: stand, wacht };
    antwoord = (url) => url === urlOpenRouter ? fout() : ok("mistral");
    verzoeken.length = 0;
    assert.equal(await vraag(), "mistral");
    assert.equal(ruimteVoor([aanbieder], stand, verzoek, nu), false);
    assert.equal(await vraag(), "mistral");
    assert.deepEqual(verzoeken, [...modellen, urlMistral, urlMistral]);
    nu += 60_000;
    antwoord = () => ok();
    assert.equal(ruimteVoor([aanbieder], stand, verzoek, nu), true);
    assert.equal(await vraag(), "antwoord");
    assert.equal(verzoeken.at(-1), modellen[0]);
  }

  for (const fout of [
    () => Response.json({ error: { code: 429, message: "Limiet free-models-per-day" } }, { status: 429 }),
    () => new Response(null, { status: 429, headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String((Math.floor(nu / 86_400_000) + 1) * 86_400_000) } }),
  ]) {
    const stand: LlmState = {};
    usage.llm = { openrouterSleutel: sleutel, mistralSleutel: "voorbeeld-mistral", state: stand, wacht };
    antwoord = (url) => url === urlOpenRouter ? fout() : ok("mistral");
    verzoeken.length = 0;
    assert.equal(await vraag(), "mistral");
    assert.equal(ruimteVoor([aanbieder], stand, verzoek, nu), false);
    // De dagblokkade blijft behouden wanneer de Runner alleen het verschil van een afgebroken run opslaat.
    usage.llm.state = telOp({}, verschilStand({}, kopieStand(stand)));
    assert.equal(await vraag(), "mistral");
    assert.deepEqual(verzoeken, [modellen[0], urlMistral, urlMistral]);
    nu = (Math.floor(nu / 86_400_000) + 1) * 86_400_000;
    antwoord = () => ok();
    assert.equal(await vraag(), "antwoord");
    assert.equal(verzoeken.at(-1), modellen[0]);
  }

  {
    const stand: LlmState = {};
    antwoord = (_url, model) => model === modellen[0]
      ? Response.json({ choices: [{ error: { code: 402 }, finish_reason: "error", message: { content: "gedeeltelijk antwoord" } }] })
      : ok();
    verzoeken.length = 0;
    assert.equal(await draai(stand), "antwoord");
    assert.deepEqual(verzoeken, modellen.slice(0, 2));
  }

  for (const tijdelijkeFout of [true, false]) {
    let bewaard: Teller | undefined, schrijfpogingen = 0;
    usage.llm = {
      openrouterSleutel: sleutel, mistralSleutel: "voorbeeld-mistral", state: {}, wacht,
      openrouterOpslag: async (wijzig) => {
        if (!wijzig) return structuredClone(bewaard);
        const nieuw = wijzig(structuredClone(bewaard));
        if (nieuw?.dagOp && (++schrijfpogingen === 1 || !tijdelijkeFout)) throw new Error("Opslagfout");
        if (nieuw) bewaard = nieuw;
        return nieuw;
      },
    };
    antwoord = (url) => url === urlOpenRouter
      ? Response.json({ error: { message: "free-models-per-day" } }, { status: 429 }) : ok("mistral");
    verzoeken.length = 0;
    assert.equal(await vraag(), "mistral");
    assert.deepEqual(verzoeken, [modellen[0], urlMistral]);
    assert.equal(schrijfpogingen, 2);
    assert.equal(bewaard?.calls, 1);
    assert.equal(bewaard?.dagOp, tijdelijkeFout ? true : undefined);

    // Na herstel blokkeert ook een nieuwe ketenstand; bij aanhoudende uitval blokkeert de lokale stand.
    if (tijdelijkeFout) usage.llm.state = {};
    assert.equal(await vraag(), "mistral");
    assert.deepEqual(verzoeken, [modellen[0], urlMistral, urlMistral]);
    nu += 86_400_000;
    antwoord = () => ok();
    assert.equal(await vraag(), "antwoord");
    assert.equal(verzoeken.at(-1), modellen[0]);
  }
} finally {
  globalThis.fetch = origineel;
  console.error = foutlog;
}
console.log("openrouter-tests geslaagd");
