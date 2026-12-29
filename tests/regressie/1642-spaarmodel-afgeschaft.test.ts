// #1642: het spaarmodel @cf/meta/llama-3.2-1b-instruct is afgeschaft. Nep-Workers AI, geen netwerk en geen echte AI.
import assert from "node:assert/strict";
import { chat, type Usage } from "../../worker/src/ai";
import { MODEL_HOOFD, MODEL_KLEIN, RATES, isKleinModel, isModelWeg } from "../../src/modellen";

const OUD = "@cf/meta/llama-3.2-1b-instruct";
const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
const logs: string[] = [];
const echteFout = console.error;
console.error = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); };

const weg = (bericht = "5028: Model deprecated", extra: Record<string, unknown> = {}) => Object.assign(new Error(bericht), extra);
const usage = (extra: Partial<Usage> = {}): Usage => ({ neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, kleinModel: MODEL_KLEIN, magKlein: () => true, llm: { state: {}, cloudflare: true }, ...extra });

try {
  assert.equal(MODEL_KLEIN, GRANITE, "spaarmodel is Granite 4.0 H Micro");
  assert.notEqual(MODEL_KLEIN, OUD);
  assert.deepEqual(RATES[GRANITE], [1542, 10158], "tarief Granite volgens de Cloudflare-prijspagina");
  assert.ok(RATES[GRANITE][0] <= 2457 && RATES[GRANITE][1] <= 18252, "niet duurder dan het oude spaarmodel");
  assert.ok(isKleinModel(GRANITE) && isKleinModel(OUD) && !isKleinModel(MODEL_HOOFD));
  for (const e of [weg(), weg("gone", { status: 410 }), weg("AiError: 5028: model gone"), weg("This model has been deprecated"), weg("No such model @cf/x/y"), weg("Model not found")]) assert.ok(isModelWeg(e), String((e as Error).message));
  for (const e of [new Error("Leeg AI-antwoord"), new Error("AI-aanbieder HTTP 500"), weg("4006: used up your daily free allocation"), new Error("timeout")]) assert.ok(!isModelWeg(e), String((e as Error).message));
  console.log("✓ #1642 spaarmodel vervangen, goedkoper tarief, herkenning afgeschaft/onbekend");

  // Budgetstand >70%: het spaarmodel is het gekozen model. Is het afgeschaft, dan logt de Worker dat en valt door naar het nieuwe spaarmodel.
  {
    const gezien: string[] = [];
    const ai = { run: async (m: string) => { gezien.push(m); if (m === OUD) throw weg(); return { response: "Samenvatting." }; } };
    logs.length = 0;
    const u = usage({ kleinModel: OUD });
    assert.equal(await chat(ai as any, OUD, "s", "u", 50, u), "Samenvatting.");
    assert.deepEqual(gezien, [OUD, GRANITE]);
    assert.ok(logs.some((l) => l.includes("model afgeschaft of onbekend") && l.includes(OUD)), logs.join("\n"));
    console.log("✓ #1642 afgeschaft spaarmodel: duidelijke log en terugval naar volgend model");
  }

  // Onbekend model als spaarmodel: zelfde gedrag.
  {
    const gezien: string[] = [];
    const ai = { run: async (m: string) => { gezien.push(m); if (m === "@cf/x/bestaat-niet") throw weg("No such model @cf/x/bestaat-niet"); return { response: "Ok." }; } };
    assert.equal(await chat(ai as any, "@cf/x/bestaat-niet", "s", "u", 50, usage()), "Ok.");
    assert.deepEqual(gezien, ["@cf/x/bestaat-niet", GRANITE]);
    console.log("✓ #1642 onbekend model valt door naar het spaarmodel");
  }

  // Hoofdmodel afgeschaft: eerst het spaarmodel.
  {
    const gezien: string[] = [];
    const ai = { run: async (m: string) => { gezien.push(m); if (m === MODEL_HOOFD) throw weg(); return { response: "Ok." }; } };
    assert.equal(await chat(ai as any, MODEL_HOOFD, "s", "u", 50, usage()), "Ok.");
    assert.deepEqual(gezien, [MODEL_HOOFD, GRANITE]);
    console.log("✓ #1642 afgeschaft hoofdmodel valt door naar het spaarmodel");
  }

  // Gewone fout (geen afschaffing) op het spaarmodel: geen extra Workers AI-model.
  {
    const gezien: string[] = [];
    const ai = { run: async (m: string) => { gezien.push(m); throw new Error("iets anders"); } };
    await assert.rejects(chat(ai as any, GRANITE, "s", "u", 50, usage()));
    assert.deepEqual(gezien, [GRANITE]);
    console.log("✓ #1642 gewone fout geeft geen extra modelpoging");
  }

  // Budget op: geen extra Workers AI-poging.
  {
    const gezien: string[] = [];
    const ai = { run: async (m: string) => { gezien.push(m); throw weg(); } };
    await assert.rejects(chat(ai as any, OUD, "s", "u", 50, usage({ kleinModel: OUD, magKlein: () => false })));
    assert.deepEqual(gezien, [OUD]);
    console.log("✓ #1642 bij op budget geen extra Workers AI-poging");
  }
} finally { console.error = echteFout; }
