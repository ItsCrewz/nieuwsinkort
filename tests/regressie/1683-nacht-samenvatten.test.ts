import assert from "node:assert/strict";
import worker, { Runner } from "../../worker/src/index";
import { readFileSync } from "node:fs";
import { onRequestGet as lijst } from "../../functions/data.json";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad, linkId } from "../../src/artikelid";
import { maakControleTerugval } from "../../src/controle-terugval";
import { merge } from "../../src/dagdata";
import { normLink } from "../../worker/src/cluster";
import { leesState, schrijfState } from "../../worker/src/opslag";
import { cronSoort } from "../../worker/src/samenvat-wachtrij";
import { ARTIKEL_SEO, type ArtikelSeo } from "../../worker/src/artikel-seo";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

const nu = Date.UTC(2026, 11, 31, 0), uurMs = 3600e3;
assert.equal(cronSoort(nu - 15 * 60e3), "pauze");
assert.equal(cronSoort(nu), "nacht");
assert.equal(cronSoort(nu + 5 * uurMs), "dag");
assert.equal(cronSoort(Date.UTC(2026, 6, 1, 23)), "pauze");
assert.equal(cronSoort(Date.UTC(2026, 6, 2, 0)), "nacht");
assert.equal(cronSoort(Date.UTC(2026, 6, 2, 4)), "dag");

const eersteBron = heeswijk.bronnen[0];
const sleutel = normLink(eersteBron.href), id = linkId(sleutel);
const t = nu - 3 * uurMs;
const alleenLink = maakControleTerugval({ id, cat: "nl", tijd: "22:00", t, bronnen: [eersteBron] }, heeswijk.kop);
const bestaandeKaart = { ...heeswijk, id: "andere01", t, geverifieerd: true };
const routineKaarten = [
  { ...heeswijk, id: "routine1", t: t - 60e3, bronnen: [heeswijk.bronnen[1]] },
  { ...heeswijk, id: "routine2", t: t - 60e3, bronnen: [heeswijk.bronnen[2]], kop: "Minderjarige opgepakt na ontruiming in Heeswijk-Dinther" },
];
const herzieneKop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
const feed = "https://nos.nl/voorbeeld.rss";
const artikel = `${heeswijk.kop}. ${heeswijk.ai} ${heeswijk.samenvatting} ${heeswijk.punten.join(" ")}`;
const correctie = "De EOD bevestigt dat het voorwerp geen explosief was.";
const rss = artikel.replace("Onderzoek door de Explosieven Opruimingsdienst Defensie (EOD) toonde aan dat er geen explosief was.", "Het voorwerp is onderzocht.") + " " + correctie;
assert.ok(rss.indexOf(correctie) > 300 && !artikel.includes(correctie));
const uur = {
  gegenereerd: new Date(t).toISOString(),
  items: [alleenLink, bestaandeKaart], weer: { versie: "bewaard" }, filmpjes: [{ id: "bewaard" }],
  linkkaartBronnen: { [id]: [{ ...eersteBron, t: heeswijk.kop, s: rss, d: t }] },
};
const oudeFoto = heeswijk.beelden[0];
const nieuweFoto = "https://images.cdn.nos.nl/nieuwe-foto.webp";
const oudeSom = "De politie onderzoekt of het voorwerp in de schuur een explosief is.";
const routine = { ...heeswijk, t, kop: herzieneKop, samenvatting: oudeSom, beeld: oudeFoto, bronnen: heeswijk.bronnen.slice(0, 2) };
const promotie = { ...heeswijk, t, kop: herzieneKop, beelden: [nieuweFoto], bronnen: [eersteBron], nachtPromotie: true };
const { items: gepromoveerd } = merge(
  { gegenereerd: new Date(t - 60e3).toISOString(), items: [routine] },
  { ...uur, items: [promotie] }, nu,
);
assert.equal(gepromoveerd.length, 1);
assert.equal(gepromoveerd[0].samenvatting, heeswijk.samenvatting);
assert.deepEqual(gepromoveerd[0].beelden, [nieuweFoto]);
assert.equal(gepromoveerd[0].beeld, undefined);
assert.deepEqual(gepromoveerd[0].bronnen, routine.bronnen);

const sjabloon = readFileSync("index.html", "utf8");
const stand = {
  datum: "2026-12-30", neuronDag: "2026-12-30", neurons: 9000, calls: 40, runs: 40, sums: {}, links: {}, hashes: {},
  somAfgekeurd: { [sleutel]: nu - 7 * uurMs },
  art: { [sleutel]: [artikel] },
  artAt: { [sleutel]: nu - 10 * 60e3 },
};

for (const oordeel of ["goedgekeurd", "afgekeurd", "uitval", "overdracht", "kvstandfout"]) {
  const kvstandfout = oordeel === "kvstandfout";
  const overdracht = oordeel === "overdracht" || kvstandfout;
  const metRoutine = oordeel === "goedgekeurd";
  const goedgekeurd = metRoutine || overdracht;
  let klok = nu;
  let beschrijving = rss;
  let voorafFout = false;
  let kvstandFoutGemeld = false;
  let verificatieBeschikbaar = oordeel !== "uitval";
  const waarden = new Map<string, unknown>();
  // De dagrun koppelde twee routinekaarten via bronlinks buiten de RSS-invoer.
  const beginUur = metRoutine ? { ...uur, items: [{ ...alleenLink, bronnen: heeswijk.bronnen }] } : uur;
  const kv = new Map<string, string>([["uur", JSON.stringify(beginUur)]]);
  const writes: string[] = [], prompts: string[] = [], geplandeRuns: string[] = [];
  const opslag = {
    get: async <T>(k: string) => structuredClone(waarden.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => {
      if (kvstandfout && !kvstandFoutGemeld && k === "kvstand" && klok === nu && JSON.parse(kv.get("uur")!).items[0].geverifieerd) {
        kvstandFoutGemeld = true;
        throw new Error("test: kvstand schrijven na uur mislukt");
      }
      waarden.set(k, structuredClone(v));
    },
    delete: async (k: string) => waarden.delete(k),
    getAlarm: async () => null,
    setAlarm: async () => {},
  };
  await schrijfState(opslag as any, structuredClone(stand), {});
  const env = {
    SITE: "https://nieuwsinkort.example", MODEL: "model",
    NIEUWS: {
      get: async (key: string, soort?: string) => kv.has(key) ? soort === "json" ? JSON.parse(kv.get(key)!) : kv.get(key) : null,
      put: async (key: string, waarde: string) => {
        if (key === "data-vooraf" && voorafFout) throw new Error("test: data-vooraf schrijven mislukt");
        writes.push(key);
        kv.set(key, waarde);
      },
    },
    AI: { run: async (_model: string, o: { messages: { content: string }[] }) => {
      const prompt = o.messages[1].content;
      if (prompt.includes("Te controleren:\n")) {
        prompts.push(prompt);
        const items = verificatieBeschikbaar ? [{ id: 1, ok: goedgekeurd, reden: "feit afgekeurd" }] : [];
        return { response: JSON.stringify({ items }) };
      }
      if (!prompt.includes("Vat elk bericht samen")) return { response: "{}" };
      prompts.push(prompt);
      assert.ok(prompt.includes(heeswijk.kop));
      return { response: JSON.stringify({ items: [{ id: 1, kop: metRoutine ? herzieneKop : heeswijk.kop, ai: heeswijk.ai, samenvatting: heeswijk.samenvatting, punten: [] }] }) };
    } },
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_url: string, init: RequestInit) => {
      const { jobs } = JSON.parse(String(init.body)) as { jobs: { url: string; kind: string }[] };
      return Response.json(jobs.map(({ url, kind }) => {
        if (url === feed) return { url, ok: true, status: 200, total: 1, entries: [{ t: heeswijk.kop, s: beschrijving, l: eersteBron.href, d: klok - 10 * 60e3 }] };
        if (url === eersteBron.href && kind === "og") return { url, ok: true, status: 200, text: heeswijk.beelden[0] };
        if (url === eersteBron.href && ["art", "artj"].includes(kind)) return { url, ok: true, status: 200, json: [artikel] };
        return { url, ok: true, status: 200, entries: [], videos: [] };
      }));
    } }) },
    RUNNER: { idFromName: (x: string) => x, get: () => ({ fetch: (url: string) => {
      geplandeRuns.push(url);
      return runner.fetch(new Request(url));
    } }) },
  };
  const ctx = { storage: opslag, blockConcurrencyWhile: (fn: () => unknown) => fn() };
  let runner = new Runner(ctx as any, env as any);
  const echteKlok = Date.now, echteFetch = globalThis.fetch;
  try {
    Date.now = () => klok;
    globalThis.fetch = async (input) => {
      const pad = new URL(String(input)).pathname;
      if (pad === "/bronnen.json") {
        const id = klok >= nu + 5 * uurMs ? "haarlem" : "nl";
        return Response.json({ groepen: [{ id, bronnen: [{ id: "nos", naam: "NOS", feeds: [{ url: feed }] }] }] });
      }
      if (pad === "/data.json") return metRoutine
        ? Response.json({ gegenereerd: new Date(t - 60e3).toISOString(), items: routineKaarten, filmpjes: [] })
        : Response.json({ gegenereerd: uur.gegenereerd, items: [], filmpjes: [] });
      return new Response(null, { status: 404 });
    };
    let oudeVooraf: string | undefined;
    if (overdracht) {
      klok = t + 15 * 60e3;
      const res = await runner.fetch(new Request("https://do/run?force=1"));
      assert.equal(res.status, 200);
      const dag = JSON.parse(kv.get("uur")!);
      assert.equal(dag.items[0].alleenLink, true);
      assert.equal(dag.linkkaartBronnen[id][0].s, rss, "de dagrun bewaart de oorspronkelijke RSS-tekst");
      assert.deepEqual(dag.items[0].bronnen, [eersteBron]);
      oudeVooraf = kv.get("data-vooraf");
      assert.equal(JSON.parse(oudeVooraf!.split("\n").at(-1)!).linkkaartBronnen, undefined);
      voorafFout = !kvstandfout;
      assert.deepEqual(prompts, []);
      klok = nu;
    }
    await worker.scheduled({ scheduledTime: nu } as any, env as any, {} as any);
    assert.deepEqual(geplandeRuns, [`https://do/run?gepland=${nu}`]);
    if (oordeel !== "uitval") assert.equal(prompts.length, 2, "alleen de linkkaart gaat naar de samenvatter en feitencontrole");
    if (goedgekeurd) assert.ok(prompts.every((prompt) => prompt.includes(correctie)), "de RSS-correctie staat in de samenvattingsprompt en de feitencontrole");
    const opgeslagen = (await leesState(opslag as any))!.st;
    assert.equal(opgeslagen.neuronDag, "2026-12-31", "het budget reset bij 00:00 UTC");
    assert.ok(opgeslagen.neurons < 9000);
    if (!overdracht) assert.equal(waarden.has("vooraf"), false, "de nachtrun plant geen video-alarm");
    const uit = JSON.parse(kv.get("uur")!);
    if (goedgekeurd) {
      assert.equal(uit.items[0].geverifieerd, true);
      assert.equal(uit.items[0].alleenLink, undefined);
      assert.equal(uit.items[0].id, id);
      assert.equal(uit.items[0].gepubliceerd, uit.items[0].t);
      const seo = waarden.get(ARTIKEL_SEO) as ArtikelSeo;
      assert.equal(seo.versies[id].gepubliceerd, uit.items[0].t);
      assert.equal(uit.items[0].gewijzigd, undefined);
      assert.equal(uit.items[0].samenvatting, heeswijk.samenvatting);
      assert.deepEqual(uit.items[0].beelden, [heeswijk.beelden[0]]);
      assert.ok(writes.includes("data-vooraf"));
    } else {
      assert.equal(writes.includes("uur"), false);
      assert.deepEqual(uit.items[0], alleenLink);
      assert.equal(opgeslagen.somHerkansd?.[sleutel], oordeel === "afgekeurd" ? true : undefined);
    }
    if (overdracht) {
      assert.equal(kvstandFoutGemeld, kvstandfout);
      assert.equal(kv.get("data-vooraf"), oudeVooraf, "de mislukte run laat de oude dagcache staan");
      assert.equal(uit.items.some((i: { alleenLink?: boolean }) => i.alleenLink), false);
      const aantalUur = writes.filter((k) => k === "uur").length;
      voorafFout = false;
      runner = new Runner(ctx as any, env as any);
      klok += 15 * 60e3;
      await worker.scheduled({ scheduledTime: klok } as any, env as any, {} as any);
      assert.equal(writes.filter((k) => k === "uur").length, aantalUur, "herstel schrijft alleen data-vooraf opnieuw");
      assert.equal(prompts.length, 2, "herstel gebruikt geen AI");
      assert.notEqual(kv.get("data-vooraf"), oudeVooraf);
      const context = (pad: string) => ({
        request: new Request(`https://nieuwsinkort.example${pad}`),
        env: {
          NIEUWS: { get: (k: string, opt: { type: string }) => env.NIEUWS.get(k, opt.type) },
          ASSETS: { fetch: async () => new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
        },
        waitUntil: () => {},
      });
      const gepubliceerd = (await (await lijst(context("/data.json"))).json()).items[0];
      assert.equal(gepubliceerd.samenvatting, heeswijk.samenvatting);
      assert.deepEqual(gepubliceerd.beelden, [heeswijk.beelden[0]]);
      const pagina = await detail(context(artikelPad(gepubliceerd, "2026-12-30")));
      assert.equal(pagina.status, 200);
      const html = await pagina.text();
      assert.ok(html.includes(heeswijk.samenvatting));
      assert.ok(html.includes(heeswijk.beelden[0]));
      if (kvstandfout) continue;
      klok = nu + 5 * uurMs;
      await worker.scheduled({ scheduledTime: klok } as any, env as any, {} as any);
      const ochtend = JSON.parse(kv.get("uur")!);
      assert.equal((await leesState(opslag as any))!.st.datum, "2026-12-31");
      assert.equal(ochtend.items[0].cat, "haarlem");
      assert.equal(ochtend.items[0].id, id);
      assert.equal(ochtend.items[0].samenvatting, heeswijk.samenvatting);
      assert.equal(ochtend.items[0].geverifieerd, true);
      assert.equal(prompts.length, 2, "de ochtendrun gebruikt de nachtcache via de bronlink");
      klok += 15 * 60e3;
      beschrijving = rss.slice(0, 360) + " De gemeente trekt alle eerdere mededelingen over de ontruiming in.";
      const res = await runner.fetch(new Request("https://do/run?force=1"));
      assert.equal(res.status, 200);
      assert.ok(prompts.slice(2).some((prompt) => prompt.includes("trekt alle eerdere mededelingen")), "een echte wijziging voorbij 300 tekens gaat opnieuw naar de AI");
      continue;
    }
    if (metRoutine) {
      const { items } = JSON.parse(kv.get("data-vooraf")!.split("\n").at(-1)!);
      assert.equal(items.length, 1, "de nachtrun vervangt beide routinekaarten via de behouden links");
      assert.equal(items[0].id, id, "de gepromoveerde kaart behoudt haar eigen id");
      assert.equal(items[0].kop, herzieneKop);
      assert.equal(items[0].geverifieerd, true);
      assert.equal(items[0].nachtPromotie, undefined);
      assert.deepEqual(uit.items[0].bronnen.map((b: { href: string }) => b.href), heeswijk.bronnen.map((b) => b.href));
      klok += 60e3;
      const res = await runner.fetch(new Request("https://do/run?force=1"));
      assert.equal(res.status, 429, "ook na een nachtrun geldt de tienminutenrem");
    } else {
      assert.deepEqual(uit.items[1], goedgekeurd ? { ...bestaandeKaart, gepubliceerd: t } : bestaandeKaart);
    }
    assert.equal(uit.gegenereerd, uur.gegenereerd);
    assert.deepEqual(uit.filmpjes, uur.filmpjes);
    assert.deepEqual(uit.weer, uur.weer);
    assert.equal(writes.includes("meer"), false);
    if (oordeel === "uitval") {
      klok += 15 * 60e3;
      verificatieBeschikbaar = true;
      await worker.scheduled({ scheduledTime: klok } as any, env as any, {} as any);
      assert.equal((await leesState(opslag as any))!.st.somHerkansd?.[sleutel], true, "de kans telt zodra de feitencontrole een oordeel geeft");
    }
  } finally { Date.now = echteKlok; globalThis.fetch = echteFetch; }
}
console.log("✓ #1683: de nachtrun verwerkt alleen de linkwachtrij met het nieuwe UTC-budget");
