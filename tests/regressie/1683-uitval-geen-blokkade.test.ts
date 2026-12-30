// #1683: technische uitval van de herpoging is geen afkeuring (geen blokkade van 24 uur), en de maandteller van de externe keten mag niet verdubbelen.
import assert from "node:assert/strict";
import { summarizeMetVerificatie, type In, type Usage } from "../../worker/src/ai";
import { keten, kopieStand, mistral, ruimteVoor, telOp, verschilStand, type LlmState } from "../../worker/src/llm";
import kaart from "./fixtures/1683-uitval-nibc.json";

// Echte kaart uit data.json van 30-12; de samenvatting dient ook als brontekst.
const invoer: In[] = [{ id: 1, cat: kaart.cat, bronnen: [kaart.bronnen[0].site], titels: [kaart.kop], tekst: `${kaart.ai} ${kaart.samenvatting}` }];
const som = { id: 1, kop: kaart.kop, ai: kaart.ai, samenvatting: kaart.samenvatting, punten: [] };

/** Cloudflare-double: eerste controle keurt af; de herpoging loopt via `herpoging`. */
async function draai(herpoging: "uitval" | "onleesbaar" | "afgekeurd") {
  let sommen = 0, controles = 0;
  const ai: any = {
    run: async (_m: string, o: any) => {
      if (String(o.messages[1].content).includes("Te controleren:\n")) {
        controles++;
        return { response: JSON.stringify({ items: [{ id: 1, ok: false, reden: "toeschrijving ontbreekt" }] }) };
      }
      if (++sommen === 1) return { response: JSON.stringify({ items: [som] }) };
      if (herpoging === "uitval") throw new Error("AiError: 3040: capaciteit tijdelijk op");
      return { response: herpoging === "onleesbaar" ? "geen json" : JSON.stringify({ items: [som] }) };
    },
  };
  const u: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 };
  const afgekeurd = new Set<number>(), controleUitval = new Set<number>();
  const goed = await summarizeMetVerificatie(ai, "@cf/google/gemma-4-26b-a4b-it", invoer, u, { afgekeurd, controleUitval });
  assert.equal(goed.size, 0, "nooit publiceren zonder goedkeuring");
  assert.equal(sommen, 2, "precies één herpoging");
  assert.ok(controles >= 1);
  return { afgekeurd: [...afgekeurd], controleUitval: [...controleUitval] };
}

for (const soort of ["uitval", "onleesbaar"] as const) {
  assert.deepEqual(await draai(soort), { afgekeurd: [], controleUitval: [1] }, `herpoging ${soort}: volgende run opnieuw`);
}
assert.deepEqual(await draai("afgekeurd"), { afgekeurd: [1], controleUitval: [] }, "twee keer inhoudelijk afgekeurd blijft geblokkeerd");

// Maandtotaal over een dagwissel: de eigen state krijgt alleen het verschil.
{
  const sleutel = "mistral:mistral-small-latest";
  const stand: LlmState = { [sleutel]: { dag: "2026-12-29", calls: 1, tokens: 100, venster: [], maand: "2026-12:v2", maandTokens: 5000 } };
  const voor = kopieStand(stand);
  const na: LlmState = { [sleutel]: { dag: "2026-12-30", calls: 1, tokens: 200, venster: [], maand: "2026-12:v2", maandTokens: 5200 } };
  telOp(stand, verschilStand(voor, na));
  assert.equal(stand[sleutel].maandTokens, 5200);
}

// Een verdubbelde stand boven de limiet mag de terugval niet blokkeren tot januari.
{
  const sleutel = "mistral:mistral-small-latest";
  const stand: LlmState = { [sleutel]: { dag: "2026-12-30", calls: 1, tokens: 5, venster: [], maand: "2026-12", maandTokens: 24 } };
  const aanbieder = mistral("voorbeeld", "22", "0")!;
  aanbieder.call = async () => ({ tekst: "antwoord", inTok: 1, outTok: 10 });
  const verzoek = { sys: "s", user: "u", maxTokens: 10, json: false };
  const nu = Date.UTC(2026, 11, 30, 12);
  for (const maandTokens of [11, 22]) {
    const na = kopieStand(stand);
    assert.ok(ruimteVoor([aanbieder], na, verzoek, nu));
    assert.equal(await keten([aanbieder], na, verzoek, () => {}, { totaal: 0, nu: () => nu }), "antwoord");
    telOp(stand, verschilStand(stand, na));
    assert.equal(stand[sleutel].maandTokens, maandTokens);
  }
  assert.equal(stand[sleutel].calls, 3);
  assert.equal(stand[sleutel].tokens, 27);
  assert.equal(ruimteVoor([aanbieder], stand, verzoek, nu), false);
}
console.log("✓ #1683: uitval is geen afkeuring, Mistral-maandteller herstelt en verdubbelt niet");
