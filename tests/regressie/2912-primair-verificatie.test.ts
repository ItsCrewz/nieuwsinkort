import assert from "node:assert/strict";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { cluster, type Cand } from "../../worker/src/cluster";
import { summarizeMetVerificatie, type Sum, type Usage } from "../../worker/src/ai";
import { isGeverifieerd, verificatieMerk } from "../../worker/src/verificatie";
import { pasRegelsToe } from "../../worker/src/primair-regels";

// Regressie PR #1585: oude caches controleren, ontkenningen herkennen en bestaande artikelteksten verversen.

function maakCtx(cands: Cand[], aiRun: (m: string, o: any) => Promise<any>, opts: { now: number; st?: any }) {
  const st = opts.st || { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} };
  const clusters = cluster([...cands]);
  const env: any = {
    NIEUWS: { get: async () => null, put: async () => {} },
    FETCHER: {
      idFromName: (x: string) => x,
      get: () => ({
        fetch: async (_u: string, init: any) => {
          const js = JSON.parse(init.body).jobs as { url: string; kind: string }[];
          return Response.json(js.map((j) => ({ url: j.url, ok: true, status: 200, ms: 1, text: "", json: [] })));
        },
      }),
    },
    AI: { run: aiRun },
  };
  const c: any = {
    U: "2026-12-28", A: { iso: "2026-12-28" }, BUDGET: 9000, CAP: 20, env, force: true, interval: 60, model: "m", now: opts.now, since: opts.now - 3600e3, st,
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    clusters, cands, statItems: [], buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} },
    ytControles: true, verwerkYt: () => {}, voegYtToe: () => {},
  };
  return c;
}

async function draai(c: any) {
  await samenvattingen(c);
  await voorafArtikels(c);
  await budget(c);
  await items(c);
  await fotos(c);
}


const t0 = Date.parse("2026-12-28T10:00:00Z");
const url = "https://www.cbs.nl/nl-nl/nieuws/2026/53/economie";
const artikel = "De Nederlandse economie groeide in het derde kwartaal met 0,7 procent ten opzichte van het vorige kwartaal. Huishoudens gaven meer geld uit in het derde kwartaal. Ook de export van goederen en diensten nam toe.";
const goedeSom: Sum = {
  kop: "Nederlandse economie groeit in derde kwartaal",
  ai: "Volgens het CBS groeide de Nederlandse economie in het derde kwartaal met 0,7 procent.",
  samenvatting: "Huishoudens gaven meer geld uit in het derde kwartaal.",
  punten: [],
};

for (const modus of ["nieuw", "herpoging", "bestaand", "afgekeurd"] as const) {
  const controles: any[] = [];
  const prompts: string[] = [];
  const ai = { run: async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) {
      const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16));
      controles.push(...arr);
      const ok = modus !== "afgekeurd" && !(modus === "herpoging" && controles.length === 1);
      return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok, reden: "opnieuw formuleren" })) }) };
    }
    prompts.push(user);
    return { response: JSON.stringify({ items: [{ id: 1, ...goedeSom }] }) };
  } };
  const u: Usage = { neurons: 0, calls: 0, fails: 0 } as Usage;
  const res = await summarizeMetVerificatie(ai as any, "m", [{ id: 1, cat: "nl", bronnen: ["CBS"], titels: ["Economie groeit"], tekst: artikel, url, artikel: [artikel], origineel: artikel }], u,
    modus === "bestaand" ? { bestaand: new Map([[1, { ...goedeSom }]]) } : undefined);
  const verwacht = modus === "herpoging" || modus === "afgekeurd" ? 2 : 1;
  assert.equal(controles.length, verwacht, modus);
  for (const c of controles) assert.ok(JSON.stringify(c).includes("Het CBS meldt: Huishoudens"), modus + ": " + JSON.stringify(c));
  for (const p of prompts) assert.ok(p.includes("Schrijf een eigen samenvatting"), modus);
  if (modus === "afgekeurd") assert.equal(res.get(1), undefined);
  else {
    const s = res.get(1);
    assert.ok(s, modus);
    const bewaard = { ...s!, geverifieerd: verificatieMerk(s!) };
    const uit = pasRegelsToe(bewaard, url, artikel, [artikel], "Economie groeit");
    assert.ok(uit && isGeverifieerd(uit), modus);
  }
}
console.log("✓ primaire regels gelden vóór iedere feitencontrole en goedgekeurde tekst blijft niet gewijzigd");

{
  const controles: any[] = [];
  const cand = { cat: "nl", site: "Openbaar Ministerie", href: "https://www.om.nl/actueel/nieuws/2026/12/28/fraude", t: "OM vervolgt Piet Pietersen wegens fraude", s: "Het Openbaar Ministerie vervolgt Piet Pietersen wegens fraude met bouwprojecten in Haarlem.", d: t0 } as Cand;
  const tekst = cand.s + " Piet Pietersen zou valse facturen hebben ingediend bij de gemeente Haarlem. De zaak wordt in januari behandeld door de rechtbank Noord-Holland.";
  const ai = async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) {
      const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16));
      controles.push(...arr);
      return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: true })) }) };
    }
    if (!user.includes("Vat elk bericht samen")) return { response: JSON.stringify({ items: [] }) };
    return { response: JSON.stringify({ items: [{ id: 1,
      kop: "Verdachte vervolgd wegens fraude bij bouwprojecten Haarlem",
      ai: "Het Openbaar Ministerie vervolgt Piet Pietersen wegens fraude met bouwprojecten in Haarlem.",
      samenvatting: "Piet Pietersen zou valse facturen hebben ingediend bij de gemeente Haarlem.",
      punten: [],
    }] }) };
  };
  let st: any;
  for (const min of [0, 15]) {
    const c = maakCtx([{ ...cand }], ai, { now: t0 + min * 60e3, st });
    c.runsLeft = 10;
    c.env.FETCHER.get = () => ({ fetch: async (_u: string, init: any) => Response.json(JSON.parse(init.body).jobs.map((j: any) => ({ url: j.url, ok: true, status: 200, ms: 1, text: "", json: j.kind === "art" ? [tekst] : [] }))) });
    await draai(c);
    assert.equal(c.items.length, 1, "publicatie na " + min + " minuten: " + JSON.stringify(c.items));
    assert.ok(!c.items[0].alleenLink, JSON.stringify(c.items[0]));
    assert.ok(!/Piet|Pietersen/.test(JSON.stringify(c.items[0])), JSON.stringify(c.items[0]));
    assert.match(c.items[0].samenvatting, /^Het Openbaar Ministerie meldt: /);
    st = JSON.parse(JSON.stringify(c.st));
  }
  assert.equal(controles.length, 1);
  assert.ok(JSON.stringify(controles[0]).includes("Het Openbaar Ministerie meldt: "));
  assert.ok(!/Piet|Pietersen/.test(JSON.stringify(controles[0])));
  console.log("✓ Worker publiceert gecontroleerde primaire samenvatting en hergebruikt de cache");
}
