// Regressie #2512: lege RSS-tekst bereikt Jina, hergebruikt artikelcache en bereikt AI-samenvatting.
import assert from "node:assert/strict";
import { bruikbareInvoer } from "../../worker/src/weigering";
import { jinaTekst } from "../../worker/src/artikel";
import { samenvattingen, voorafArtikels, budget } from "../../worker/src/run-samenvatten";
import type { RunCtx } from "../../worker/src/run-ctx";

const jinaMd = `Minister presenteert klimaatplan
Markdown Content:

De minister presenteerde vandaag in Den Haag het nieuwe klimaatplan dat gericht is op het verminderen van de CO2-uitstoot in Nederland met vijftig procent voor 2030.

Het plan omvat meer windenergie op zee, elektrische voertuigen en strengere isolatienormen voor woningen. Milieuorganisaties vinden dat het kabinet te langzaam handelt.`;

const jinaAlineas = jinaTekst(jinaMd);
assert.ok(jinaAlineas.length >= 2, "Jina levert bruikbare alinea's");
assert.equal(bruikbareInvoer([{ t: "Volkskrant: Minister presenteert nieuw klimaatplan", s: "" }]), false, "lege RSS zonder Jina is niet bruikbaar");

// Integratietest: samenvattingen() -> voorafArtikels() -> budget() met lege RSS + Jina-respons + cache + niet-Jina host
const now = Date.parse("2026-12-25T12:00:00Z");
const jinaAangeroepen: string[] = [];
const aiPrompts: string[] = [];

const vkUrl = "https://www.volkskrant.nl/nieuws/klimaatplan-2030";
const trouwUrl = "https://www.trouw.nl/binnenland/cached-artikel";
const anderUrl = "https://onbekende-bron.example/geen-rss";

const st: any = {
  datum: "2026-12-25", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {},
  art: {
    "trouw.nl/binnenland/cached-artikel": [
      "De gemeenteraad van Haarlem bespreekt vanavond een nieuw plan voor betaalbare huurwoningen in het centrum van de stad. Volgens de wethouder komen er vierhonderd extra woningen bij in de komende drie jaar en investeren woningcorporaties samen met de gemeente in duurzame nieuwbouw voor starters en gezinnen in de regio.",
    ],
  },
  artJ: {},
};

const env: any = {
  NIEUWS: { get: async () => null, put: async () => {} },
  FETCHER: {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: async (_u: string, init: any) => {
        const jobs = JSON.parse(init.body).jobs as { url: string; kind: string }[];
        for (const j of jobs) jinaAangeroepen.push(j.url);
        return Response.json(jobs.map((j) => ({ url: j.url, ok: true, status: 200, ms: 10, json: j.url === vkUrl ? jinaAlineas : [] })));
      },
    }),
  },
  AI: {
    run: async (_m: string, opts: any) => {
      const user = String(opts?.messages?.[1]?.content || "");
      if (user.includes("Te controleren:\n")) { const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16)); return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: true })) }) }; }
      aiPrompts.push(user);
      const m = user.match(/Berichten:\n(\[[\s\S]*\])/);
      const lijst = JSON.parse(m![1]) as { id: number; titel: string; tekst: string }[];
      return {
        response: JSON.stringify({
          items: lijst.map((x) => x.titel.includes("klimaatplan")
            ? { id: x.id, kop: "Minister presenteert nieuw klimaatplan voor 2030", ai: "De minister presenteerde in Den Haag plannen om de CO2-uitstoot met vijftig procent te verlagen voor 2030.", samenvatting: "Het klimaatplan omvat meer windenergie op zee, elektrische voertuigen en strengere isolatienormen voor woningen.", punten: [] }
            : { id: x.id, kop: "Haarlem bespreekt plan voor vierhonderd huurwoningen", ai: "De gemeenteraad van Haarlem bespreekt vanavond een plan voor vierhonderd extra betaalbare huurwoningen in het centrum.", samenvatting: "De wethouder wil de woningen binnen drie jaar realiseren in het centrum van Haarlem.", punten: [] }),
        }),
      };
    },
  },
};

const c: any = {
  U: "2026-12-25", BUDGET: 9000, CAP: 20, env, force: true, interval: 60, model: "m", now, since: now - 3600e3, st,
  tel: { opslag: {}, kv: {} },
  runner: { bewaarLlmDo: async () => {} },
  clusters: [
    { key: "k-vk", cat: "nl", tok: new Set(["klimaatplan"]), c: [{ cat: "nl", site: "Volkskrant", href: vkUrl, t: "Minister presenteert nieuw klimaatplan", s: "", d: now }] },
    { key: "k-trouw", cat: "haarlem", tok: new Set(["haarlem"]), c: [{ cat: "haarlem", site: "Trouw", href: trouwUrl, t: "Haarlem bespreekt nieuw woonplan", s: "", d: now }] },
    { key: "k-ander", cat: "nl", tok: new Set(["onbekend"]), c: [{ cat: "nl", site: "Onbekend", href: anderUrl, t: "Korte kop zonder tekst", s: "", d: now }] },
  ],
};

await samenvattingen(c as RunCtx);
assert.equal(c.todo.length, 3, "alle lege-RSS-clusters bereiken de Jina-fase vóór bruikbareInvoer()");

await voorafArtikels(c as RunCtx);
assert.deepEqual(jinaAangeroepen, [vkUrl, trouwUrl, trouwUrl], "nieuw artikel via Jina; bestaande cache periodiek ververst, bij mislukking via Jina");
assert.equal(c.jinaGebruikt, 2, "gedeelde Jina-teller bijgewerkt");
assert.ok((c.artVooraf.get("volkskrant.nl/nieuws/klimaatplan-2030") || "").includes("CO2-uitstoot"), "Jina-tekst staat in artVooraf");
assert.ok((c.artVooraf.get("trouw.nl/binnenland/cached-artikel") || "").includes("huurwoningen"), "bestaande artikelcache staat in artVooraf");

await budget(c as RunCtx);
assert.equal(aiPrompts.length, 1, "AI wordt aangeroepen voor de verrijkte clusters");
assert.ok(aiPrompts[0].includes("CO2-uitstoot"), "Jina-tekst is meegegeven aan de AI-prompt");
assert.ok(aiPrompts[0].includes("huurwoningen"), "gecachete artikeltekst is meegegeven aan de AI-prompt");
assert.ok(!aiPrompts[0].includes("Korte kop zonder tekst"), "lege RSS zonder Jina bereikt AI niet");
assert.ok(st.sums["k-vk"], "Volkskrant-cluster heeft nu een geverifieerde AI-samenvatting");
assert.ok(st.sums["k-trouw"], "gecachet Trouw-cluster heeft nu een geverifieerde AI-samenvatting");
assert.equal(st.sums["k-ander"], undefined, "cluster zonder bruikbare invoer krijgt geen samenvatting");

console.log("✓ 2512 jina-lege-rss (integratie: Jina + cache + AI-selectie)");

// Echte leesVerder-fase, gevolgd door voorafArtikels met nieuwe én vervuilde oude cache.
{
  const { leesVerder } = await import("../../worker/src/run-uitleg");
  const url = "https://www.volkskrant.nl/nieuws/test-null-element";
  const sleutel = "volkskrant.nl/nieuws/test-null-element";
  const langeTekst = jinaAlineas.join(" ");
  const st: any = { art: { [sleutel]: [] }, artJ: {}, diep: {} };
  let fetches = 0;
  const ctx: any = {
    A: { iso: "2026-12-25" }, BUDGET: 9000, now, since: 0, st,
    items: [{ kop: "Klimaatplan", ai: "Nieuwe plannen", bronnen: [{ site: "Volkskrant", href: url }] }],
    statItems: [], ytControles: true, verwerkYt: () => {},
    env: { FETCHER: {
      idFromName: () => "id",
      get: () => ({ fetch: async () => {
        fetches++;
        return Response.json([{ url, ok: true, status: 200, json: [null, 42, false, {}, "", langeTekst] }]);
      } }),
    } },
    usage: { neurons: 0, llm: {} }, tier: () => 2, used: () => 0,
    runsLeft: 1, interval: 15, leesVid: async () => 0,
    todo: [{ c: [{ href: url, s: "" }] }],
  };
  await leesVerder(ctx);
  assert.equal(fetches, 1, "leesVerder heeft de Jina-fetch echt uitgevoerd");
  assert.equal(ctx.artJina, 1);
  assert.deepEqual(st.art[sleutel], [langeTekst], "Jina-cache bevat uitsluitend tekst");
  await voorafArtikels(ctx);
  assert.equal(ctx.artVooraf.get(sleutel), langeTekst);
  st.art[sleutel] = [null, 42, false, {}, "", langeTekst];
  await voorafArtikels(ctx);
  assert.deepEqual(st.art[sleutel], [langeTekst], "oude cache wordt vóór lezen gezuiverd");
  assert.equal(ctx.artVooraf.get(sleutel), langeTekst);
  assert.equal(fetches, 1, "beide cache-leespaden hergebruiken de tekst zonder fetch");
}
console.log("✓ 2512 leesVerder en voorafArtikels filteren ongeldige alinea's");
