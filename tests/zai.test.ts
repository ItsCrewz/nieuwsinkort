import assert from "node:assert/strict";
import { chat, type Usage } from "../worker/src/ai";
import { keten, zai } from "../worker/src/llm";

assert.equal(zai(), undefined);
const aanbieder = zai("voorbeeld-zai")!;
const [eerste, tweede] = aanbieder.modellen;
assert.deepEqual(aanbieder.modellen, ["glm-4.7-flash", "glm-4.5-flash"]);
assert.equal(aanbieder.limieten.rpm, 20);
const verzoek = { sys: "systeem", user: "vraag", maxTokens: 100, json: true };
const verwacht = "https://api.z.ai/api/paas/v4/chat/completions";
const groq = "https://api.groq.com/openai/v1/chat/completions";
const router = "https://openrouter.ai/api/v1/chat/completions";
const geldig = (content: string | null = "antwoord") => Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 2, completion_tokens: 3 } });
const overbelast = () => Response.json({ error: { code: 1305 } }, { status: 429 });
const echt = globalThis.fetch, foutlog = console.error;
let nu = Date.UTC(2026, 11, 31, 12);
const wacht = { totaal: 0, nu: () => nu, slaap: async (ms: number) => { nu += ms; } };
const gezien: { model: string; tijd: number }[] = [];
let antwoord: (model: string) => Response | Promise<Response>;
console.error = () => {};
try {
  globalThis.fetch = async (input, init) => {
    const url = String(input), body = JSON.parse(String(init?.body));
    if (url === groq) { gezien.push({ model: groq, tijd: nu }); return overbelast(); }
    if (url === router) { gezien.push({ model: router, tijd: nu }); return geldig("openrouter"); }
    assert.equal(url, verwacht);
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer voorbeeld-zai");
    assert.deepEqual(body.thinking, { type: "disabled" });
    assert.ok(aanbieder.modellen.includes(body.model));
    gezien.push({ model: body.model, tijd: nu });
    return antwoord(body.model);
  };
  const vraag = (u: Usage) => chat(undefined as unknown as Parameters<typeof chat>[0], "cf", verzoek.sys, verzoek.user, verzoek.maxTokens, u, true, true);
  const u: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: {
    sleutel: "voorbeeld-groq", zaiSleutel: "voorbeeld-zai", openrouterSleutel: "voorbeeld-router", state: {}, wacht,
  } };
  antwoord = (model) => model === eerste ? overbelast() : geldig();
  assert.equal(await vraag(u), "antwoord");
  assert.equal(u.laatsteBron, "zai");
  assert.deepEqual(u.aanbieders?.zai, { inTok: 2, outTok: 3 });
  assert.deepEqual(gezien.map((x) => x.model), [groq, groq, groq, eerste, tweede]);
  assert.ok(gezien[4].tijd - gezien[3].tijd >= 3000);

  u.llm!.sleutel = undefined;
  antwoord = () => overbelast();
  assert.equal(await vraag(u), "openrouter");
  assert.deepEqual(gezien.slice(-2).map((x) => x.model), [tweede, router]);
  antwoord = () => geldig();
  nu += 60_000;
  assert.equal(await vraag(u), "antwoord");
  assert.equal(gezien.at(-1)?.model, eerste, "na tijdelijke overbelasting komt Z.AI dezelfde dag terug");

  for (const inhoud of [null, "", "  "]) {
    antwoord = (model) => geldig(model === eerste ? inhoud : "antwoord");
    assert.equal(await keten([aanbieder], {}, verzoek, () => {}, wacht), "antwoord");
    assert.deepEqual(gezien.slice(-2).map((x) => x.model), [eerste, tweede]);
  }

  let vrij!: (res: Response) => void;
  antwoord = () => new Promise<Response>((resolve) => { vrij = resolve; });
  const lopend = aanbieder.call(eerste, verzoek);
  await assert.rejects(zai("voorbeeld-zai")!.call(tweede, verzoek), /bezig/);
  vrij(geldig());
  await lopend;
} finally {
  console.error = foutlog;
  globalThis.fetch = echt;
}
console.log("✓ Z.AI past de volgorde, afkoeling en verzoeklimiet toe");
