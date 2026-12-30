import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { maakControleTerugval } from "../../src/controle-terugval";
import { berekenBody } from "../../src/dagdata";
import { normLink } from "../../src/linknorm";
import { tekstHash } from "../../src/teksthash";
import { ams } from "../../src/tijd";
import type { Item } from "../../src/types";
import { meetVandaag, type VandaagHistorie } from "../../src/vandaagmeting";
import { DAGKAARTEN, MAX_DAGKAARTEN, begrensDagstand, herstelDagkaarten, schrijfDagkaarten, type Dagstand } from "../../worker/src/dagkaarten";
import { Fetcher, runJob, type Job, type Res } from "../../worker/src/ophalen";
import { DEEL_MAX, REM_HARTSLAG } from "../../worker/src/opslag";
import { parseFeed } from "../../worker/src/parse";
import { fotos } from "../../worker/src/run-media";
import { budget, items, kandidaten, samenvattingen } from "../../worker/src/run-samenvatten";
import type { RunCtx } from "../../worker/src/run-ctx";
import { kvOpslaan } from "../../worker/src/run-opslaan";
import { etag, onRequestGet, voorafTekst } from "../../functions/data.json";

const opname = (tijd: string): { gegenereerd: string; items: Item[] } =>
  JSON.parse(readFileSync(`tests/fixtures/1616/respons-2912-${tijd}.json`, "utf8"));
const ochtend = opname("1130"), middag = opname("1745");
const t0 = Date.parse(ochtend.gegenereerd), t1 = Date.parse(middag.gegenereerd);
const echt = ochtend.items.find((i) => i.id === "ddqe0nge")!;
const href = echt.bronnen[0].href;
const feed = "https://voorbeeld.test/rss";
const rubriekfeed = "https://voorbeeld.test/rubriek/rss";
const invoer = { l: href, t: echt.bronnen[0].ft || echt.kop, s: "In het grensgebied zijn 25 krijgsgevangenen uitgewisseld.", d: echt.t!, feedId: "urn:nieuws:voorbeeld" };
const brontekst = { ...invoer, s: "Oekraïne en Rusland hebben in het grensgebied 25 krijgsgevangenen uitgewisseld. De twee landen bereikten een akkoord na gesprekken met bemiddelaars." };

function nieuwsRuns() {
  const waarden = new Map<string, unknown>();
  const opslag = {
    get: async (k: string) => structuredClone(waarden.get(k)),
    put: async (k: string, v: unknown) => { waarden.set(k, structuredClone(v)); },
  };
  let st = { datum: ams(t0).iso, neurons: 0, calls: 0, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} } as RunCtx["st"];
  const prompts: string[] = [];
  let now = t0 - 5 * 60_000;
  const tweedeFeed = "https://ander.test/rss";
  return {
    prompts,
    run: async (algemeen: Partial<Res> = {}, rubriek: Partial<Res> = {}, tweede: Partial<Res> = {}, CAP = 20) => {
      now += 5 * 60_000;
      const groep = (naam: string, urls: string[]) => ({ g: "nl", s: { id: naam, naam, feeds: [] }, urls });
      const c = {
        A: ams(now), U: ams(now).iso, now, since: now - 3600e3, BUDGET: 9000, CAP, interval: 60, force: true, model: "testmodel",
        st: structuredClone(st), opslag, srcFeeds: [groep(echt.bronnen[0].site, [feed, rubriekfeed]), groep(echt.bronnen[1].site, [tweedeFeed])],
        R: new Map([[feed, algemeen], [rubriekfeed, rubriek], [tweedeFeed, tweede]]), statItems: [], meer: {},
        tel: { opslag, kv: {} }, runner: { bewaarLlmDo: async () => {} }, voegYtToe: () => {}, verwerkYt: () => {},
        env: {
          NIEUWS: { get: async () => null, put: async () => {} },
          FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_url: string, init: RequestInit) =>
            Response.json((JSON.parse(String(init.body)).jobs as Job[]).map(({ url }) => ({ url, ok: true, status: 200, text: "" }))) }) },
          AI: { run: async (_model: string, o: { messages: { content: string }[] }) => {
            const prompt = o.messages[1].content;
            prompts.push(prompt);
            if (prompt.includes("Te controleren:")) return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) };
            const aantal = prompt.includes("15 krijgsgevangenen") ? 15 : 25;
            return { response: JSON.stringify({ items: [{ id: 1, kop: "Oekraïne en Rusland ruilen krijgsgevangenen",
              ai: `Volgens de betrokken landen zijn ${aantal} krijgsgevangenen in het grensgebied uitgewisseld.`,
              samenvatting: "De twee landen bereikten hierover een akkoord na gesprekken met bemiddelaars.", punten: [] }] }) };
          } },
        },
      } as unknown as RunCtx;
      await kandidaten(c);
      await samenvattingen(c);
      await budget(c);
      await items(c);
      await fotos(c);
      await herstelDagkaarten(c);
      await schrijfDagkaarten(c, true);
      st = structuredClone(c.st);
      return c;
    },
  };
}

test("een herziening met alleen bron A erft de ingetrokken bron B niet", async () => {
  const { run, prompts } = nieuwsRuns();
  const b = { ...brontekst, l: echt.bronnen[1].href };
  const eerste = await run({ entries: [brontekst] }, {}, { entries: [b] });
  assert.equal(eerste.items[0]?.bronnen.length, 2);
  const correctie = { ...brontekst, s: brontekst.s.replace("25", "15") };
  const tweede = await run({ entries: [correctie] }, {}, { ingetrokkenLinks: [b.l] });
  assert.deepEqual(tweede.items[0]?.bronnen.map((bron: Item["bronnen"][number]) => bron.href), [href]);
  assert.match(tweede.items[0].ai, /15 krijgsgevangenen/);
  assert.deepEqual(Object.keys(Object.values(tweede.st.sums)[0].bronVersie!.rss), [tekstHash(normLink(href))]);
  const achtergeblevenFeed = await run({ entries: [correctie] }, {}, { entries: [b] });
  assert.deepEqual(achtergeblevenFeed.items[0]?.bronnen.map((bron: Item["bronnen"][number]) => bron.href), [href]);
  assert.match((await run()).items[0]?.ai || "", /15 krijgsgevangenen/);
  assert.equal(prompts.length, 4);
});

test("een oude algemene feed verdringt de correctie uit de rubriekfeed ook in latere runs niet", async () => {
  const { run, prompts } = nieuwsRuns();
  const algemeen = { entries: [brontekst] };
  const correctie = { entries: [{ ...brontekst, t: "Oekraïne en Rusland stellen aantal krijgsgevangenen bij", s: brontekst.s.replace("25", "15") }] };
  assert.match((await run(algemeen, algemeen)).items[0]?.ai || "", /25 krijgsgevangenen/);
  for (let n = 0; n < 2; n++) {
    const c = await run(algemeen, correctie, {}, 0);
    assert.deepEqual(c.items.map((i) => [i.kop, i.alleenLink]), [[correctie.entries[0].t, true]]);
  }
  assert.equal(prompts.length, 2);
  for (let n = 0; n < 2; n++) assert.match((await run(algemeen, correctie)).items[0]?.ai || "", /15 krijgsgevangenen/);
  assert.match((await run(algemeen)).items[0]?.ai || "", /15 krijgsgevangenen/, "uitval van de rubriekfeed activeert de oude tekst niet");
  assert.equal(prompts.length, 4);
});

test("later toegevoegde extra feedtekst start pas bij wijziging een herziening", async () => {
  const { run, prompts } = nieuwsRuns();
  await run({ entries: [brontekst] });
  const lang = { ...brontekst, feedTekst: "Volgens de bemiddelaars zijn er 25 krijgsgevangenen over de grens gebracht. Hun familie is vlak voor de uitwisseling op de hoogte gebracht. Een hulporganisatie begeleidde de terugkeer en biedt de vrijgelaten mensen medische hulp." };
  const toegevoegd = await run({ entries: [lang] });
  assert(Object.values(toegevoegd.st.sums)[0].bronVersie?.extra?.[tekstHash(normLink(href))]);
  await run({ entries: [brontekst] });
  assert.equal(prompts.length, 2);
  const correctie = { entries: [{ ...lang, feedTekst: lang.feedTekst.replace("25", "15") }] };
  await run(correctie);
  assert.equal(prompts.length, 4);
  for (const prompt of prompts.slice(2)) assert.match(prompt, /15 krijgsgevangenen over de grens/);
  await run(correctie);
  assert.equal(prompts.length, 4);
});

function runner(env?: RunCtx["env"]) {
  let stand: Dagstand | undefined;
  let writes = 0;
  const opslag = {
    get: async (sleutel: string) => { assert.equal(sleutel, DAGKAARTEN); return structuredClone(stand); },
    put: async (sleutel: string, v: Dagstand) => { assert.equal(sleutel, DAGKAARTEN); stand = structuredClone(v); writes++; },
  };
  const sites = new Set([...ochtend.items, ...middag.items].flatMap((i) => i.bronnen.map((b) => b.site)));
  sites.add("Andere uitgever");
  sites.add("ProRail");
  return async (items: Item[], now: number, res: Partial<Res> = {}, gepubliceerd = true, stat?: unknown, rubriek: Partial<Res> = {}, st: Partial<RunCtx["st"]> = {}) => {
    const srcFeeds = [...sites].map((naam) => ({ s: { naam }, urls: [feed, rubriekfeed] }));
    const c = { items: structuredClone(items), now, A: ams(now), opslag, srcFeeds, stat, env, R: new Map([[feed, res], [rubriekfeed, rubriek]]),
      st: { sums: {}, links: {}, ...st }, meer: {} } as unknown as RunCtx;
    await herstelDagkaarten(c);
    await schrijfDagkaarten(c, gepubliceerd);
    return { items: c.items as Item[], stand, writes };
  };
}

test("echte kaart van 29 december blijft in de middagopname staan", async () => {
  const run = runner();
  const eerste = await run([echt], t0, { entries: [invoer] });
  assert.equal(eerste.stand?.kaarten[0].kaart.id, echt.id);
  assert(!middag.items.some((i) => i.id === echt.id), "kaart ontbrak in de latere opname");
  const later = await run(middag.items, t1);
  const terug = later.items.find((i) => i.id === echt.id);
  assert.equal(terug?.samenvatting, echt.samenvatting);
  assert.deepEqual(terug?.beelden, echt.beelden);
  assert.deepEqual(terug?.bronnen, echt.bronnen);
  assert.equal(terug?.t, echt.t);
  assert.equal(terug?.geverifieerd, true);
});

test("replay van 29 december bundelt de bankstoring met behoud van bronlinks en de aparte Centric-kaart", async (t) => {
  const klok = t.mock.method(Date, "now", () => t0);
  const run = runner();
  const historie: VandaagHistorie = [];
  const meet = async (opname: typeof ochtend, tijd: number) => {
    klok.mock.mockImplementation(() => tijd);
    const { items } = await run(opname.items, tijd);
    const body = JSON.parse(await berekenBody(null, { ...opname, items }, null, tijd));
    const meting = meetVandaag(opname.gegenereerd, tijd, body, {}, body.items, historie, new Map());
    return { items: body.items as Item[], meting };
  };
  const vroeg = await meet(ochtend, t0);
  const laat = await meet(middag, t1);
  const bank = laat.items.filter((i) => i.id === "47rnyg36" || i.id === "4emnoqdw");
  assert.equal(bank.length, 1);
  assert(laat.items.some((i) => i.id === "3ydx2kp5"));
  const links = new Set(bank[0].bronnen.map((b) => normLink(b.href)));
  const eerder = vroeg.items.find((i) => i.id === "47rnyg36")!;
  assert([...eerder.bronnen, ...middag.items.find((i) => i.id === "4emnoqdw")!.bronnen].every((b) => links.has(normLink(b.href))));
  const gecontroleerdeIds = new Set(vroeg.items.filter((i) => i.geverifieerd).map((i) => i.id));
  assert.deepEqual(laat.meting.sindsVorige?.respons.verschillen.filter((v) => v.soort === "onverklaard" && gecontroleerdeIds.has(v.id)), []);
});

test("alleen geslaagde publicaties met gecontroleerde tekst komen in de dagstand", async () => {
  const run = runner();
  assert.equal((await run([echt], t0, {}, false)).writes, 0);
  assert.equal((await run([], t1)).items.length, 0);
  const ruw = { ...echt, ruw: true };
  const onbevestigd = { ...echt, geverifieerd: false };
  assert.equal((await run([ruw, onbevestigd, { ...echt, alleenLink: true }], t1)).writes, 0);
});

test("bronlink met tracking en nieuw artikel over hetzelfde feit worden gebundeld", async () => {
  for (const zelfdeLink of [true, false]) {
    const run = runner();
    await run([echt], t0, { entries: [invoer] });
    const nieuw = { ...echt, id: "nieuw165", bronnen: [{ site: "Andere uitgever", href: zelfdeLink ? href + "?utm_source=test" : "https://ander.test/gevangenenruil" }] };
    const tweede = await run([nieuw], t1);
    assert.deepEqual(tweede.items.map((i) => i.id), [nieuw.id]);
    assert.equal(tweede.items[0].bronnen.length, echt.bronnen.length + Number(!zelfdeLink));
    assert.equal((await run([], t1)).items[0].id, nieuw.id);
  }
});

test("een gewijzigde RSS-tekst, uitgesloten bronkaart of expliciete intrekking vervangt de dagkopie", async () => {
  for (const res of [
    { entries: [{ ...invoer, s: invoer.s.replace("25", "15") }] },
    { uitgeslotenLinks: [href] },
    { ingetrokkenLinks: [href] },
    { ingetrokkenRefs: [invoer.feedId] },
  ]) {
    const run = runner();
    await run([echt], t0, { entries: [invoer] });
    assert.equal((await run([], t1, res, false)).items.length, 0);
    assert.equal((await run([], t1)).items.length, 0, "ook na een overgeslagen publicatie komt de oude tekst niet terug");
  }
  const run = runner();
  await run([echt], t0, { entries: [invoer] });
  const stat = { ingetrokken: [{ id: echt.id, dag: ams(t0).iso }] };
  const tweede = await run([], t1, {}, true, stat);
  assert.equal(tweede.items.length, 0);
  assert.deepEqual(tweede.stand?.ingetrokken, [echt.id]);
});

test("de algemene RSS-feed bevestigt de kaart ondanks een afwijkende datum in de rubriekfeed", async (t) => {
  t.mock.method(Date, "now", () => t1);
  const xml = (d: number) => `<rss><channel><item><title>${invoer.t}</title><link>${href}</link><pubDate>${new Date(d).toUTCString()}</pubDate><description>${invoer.s}</description></item></channel></rss>`;
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(xml(String(url) === rubriekfeed ? invoer.d - 86_400_000 : invoer.d)));
  const algemeen = await runJob({ url: feed, kind: "feed" }, t0);
  const rubriek = await runJob({ url: rubriekfeed, kind: "feed" }, t0);
  assert.equal(algemeen.entries?.[0]?.l, href);
  assert.deepEqual(rubriek.afwijkendeDatumLinks, [href]);
  assert.equal(rubriek.uitgeslotenLinks, undefined);
  const run = runner();
  await run([echt], t0, algemeen);
  assert.equal((await run([], t1, algemeen, true, undefined, rubriek)).items[0]?.id, echt.id);
  assert.equal((await run([], t1, {}, true, undefined, rubriek)).items[0]?.id, echt.id);
  assert.equal((await run([], t1, algemeen, true, undefined, { ...rubriek, ingetrokkenLinks: [href] })).items.length, 0);
});

test("een verse linkterugval behoudt de gecontroleerde tekst totdat de bron de inhoud corrigeert", async () => {
  const run = runner();
  await run([echt], t0, { entries: [invoer] });
  const terugval = maakControleTerugval({ ...echt, id: "terugval" }, invoer.t);
  const later = await run([terugval], t1, { entries: [invoer] });
  assert.deepEqual(later.items.map((i) => [i.id, i.samenvatting]), [[echt.id, echt.samenvatting]]);
  assert.equal(later.stand?.kaarten[0].kaart.geverifieerd, true);
  const gewijzigd = await run([terugval], t1, { entries: [{ ...invoer, t: "Uitwisseling van 15 krijgsgevangenen" }] });
  assert.deepEqual(gewijzigd.items.map((i) => i.id), [terugval.id]);
  assert.equal(gewijzigd.stand?.kaarten.length, 0);
});

test("een correctie in een andere feed vervangt de oude samenvatting door de linkterugval", async () => {
  const run = runner();
  await run([echt], t0, { entries: [invoer] });
  const terugval = maakControleTerugval(echt, "Uitwisseling van 15 krijgsgevangenen");
  const rubriek = { entries: [{ ...invoer, t: terugval.kop, s: invoer.s.replace("25", "15") }] };
  for (const [tijd, gepubliceerd] of [[t1, false], [t1 + 60_000, true]] as const) {
    const later = await run([terugval], tijd, {}, gepubliceerd, undefined, rubriek);
    assert.deepEqual(later.items.map((i) => [i.kop, i.alleenLink]), [[terugval.kop, true]]);
    assert.equal(later.stand?.kaarten.length, 0);
  }
});

test("een ingetrokken nevenbron blokkeert geen gecontroleerde vervanger met hetzelfde ID", async (t) => {
  const klok = t.mock.method(Date, "now", () => t1);
  const run = runner();
  const nevenbron = { site: "Andere uitgever", href: "https://ander.test/gevangenenruil" };
  const bundel = { ...echt, bronnen: [echt.bronnen[0], nevenbron] };
  const vervanger = { ...echt, bronnen: [echt.bronnen[0]], ai: "De twee landen hebben gevangenen geruild." };
  await run([bundel], t0, { entries: [invoer] });
  // De cache kan nog dezelfde tekst leveren waarvan de tweede link uit de feed is verdwenen.
  const oudMerk = tekstHash(normLink(nevenbron.href));
  const st = { links: { [normLink(href)]: "bundel" }, sums: {
    bundel: { kop: bundel.kop, ai: bundel.ai, samenvatting: bundel.samenvatting, punten: bundel.punten,
      at: t0, bronVersie: { rss: { [oudMerk]: "oud" }, art: {} } },
  } };
  const later = await run([{ ...bundel, bronnen: vervanger.bronnen }], t1, { ingetrokkenLinks: [nevenbron.href] }, true, undefined, {}, st);
  assert.deepEqual(later.items, []);
  assert.deepEqual(later.stand?.ingetrokken, []);
  klok.mock.mockImplementation(() => t1 + 5 * 60_000);
  const nieuw = await run([vervanger, { ...bundel, id: "andereid" }], Date.now());
  assert.deepEqual(nieuw.items, [vervanger]);
  const body = JSON.parse(await berekenBody({ ...middag, items: [bundel] }, {
    ...middag, gegenereerd: new Date(Date.now()).toISOString(), items: nieuw.items,
    ingetrokkenBronmerken: nieuw.stand!.links, ingetrokkenBronIds: nieuw.stand!.bronIds,
  }, null));
  assert.deepEqual(body.items.map((i: Item) => [i.id, i.ai, i.bronnen.map((b) => b.href)]), [[echt.id, vervanger.ai, [href]]]);
  assert(!body.ingetrokken.includes(echt.id));
  assert.deepEqual((await run([], Date.now())).items, [vervanger]);
  const expliciet = { ingetrokken: [{ id: echt.id, dag: ams(t0).iso }] };
  assert.deepEqual((await run([vervanger], Date.now(), {}, true, expliciet)).items, []);
  assert.deepEqual((await run([vervanger], Date.now())).items, []);
});

test("Pages trekt ook het afwijkende routine-ID voor dezelfde bronlink in", async (t) => {
  t.mock.method(Date, "now", () => t1);
  const run = runner();
  await run([echt], t0, { entries: [invoer] });
  const later = await run([], t1, { ingetrokkenLinks: [href] });
  const routine = { ...echt, id: "routine1", bronnen: [{ ...echt.bronnen[0], href: href + "?utm_medium=test" }] };
  const body = JSON.parse(await berekenBody({ ...ochtend, items: [routine] }, {
    ...middag, items: later.items, ingetrokken: later.stand!.ingetrokken,
    ingetrokkenBronmerken: later.stand!.links, ingetrokkenBronIds: later.stand!.bronIds,
  }, null, t1));
  assert.deepEqual(body.items, []);
  assert.deepEqual(body.ingetrokken, [echt.id, routine.id]);
  assert.equal(body.ingetrokkenBronmerken, undefined);
  assert.equal(body.ingetrokkenBronIds, undefined);
});

for (const tijdelijk of [false, true]) test(tijdelijk
  ? "een mislukte vooraf-write kan de ingetrokken kaart niet tonen en wordt opnieuw geprobeerd"
  : "intrekking omzeilt de rem op uur en data-vooraf en maakt de oude ETag ongeldig", async (t) => {
  let nu = t0;
  let voorafFout = false;
  t.mock.method(Date, "now", () => nu);
  const opslagWaarden = new Map<string, unknown>();
  const opslag = {
    get: async (k: string) => opslagWaarden.get(k),
    put: async (k: string, v: unknown) => { opslagWaarden.set(k, v); },
    delete: async (k: string) => { opslagWaarden.delete(k); },
    getAlarm: async () => null, setAlarm: async () => {},
  };
  const waarden = new Map<string, string>(), writes: string[] = [];
  const NIEUWS = {
    get: async (k: string, type?: string | { type: string }) => {
      const waarde = waarden.get(k);
      return waarde && (type === "json" || (typeof type === "object" && type.type === "json")) ? JSON.parse(waarde) : waarde ?? null;
    },
    put: async (k: string, v: string) => {
      writes.push(k);
      if (k === "data-vooraf" && voorafFout) throw new Error("Tijdelijke KV-fout");
      waarden.set(k, v);
    },
  };
  const stat = { ...ochtend, items: [echt] };
  const A = ams(t0);
  const publiceer = async (minuten: number, ingetrokken = false) => {
    nu = t0 + minuten * 60_000;
    writes.length = 0;
    const out = { ...stat, gegenereerd: new Date(nu).toISOString(), items: ingetrokken ? [] : [echt], filmpjes: [], meta: {},
      ...(ingetrokken ? { ingetrokkenBronmerken: [tekstHash(normLink(href))] } : {}) };
    const c = { A, U: A.iso, now: nu, out, stat, opslag, meer: {}, momenten: [], st: {}, vorigeDelen: {},
      env: { NIEUWS }, runner: { ctx: { storage: opslag } }, tel: { kvN: () => writes.length, kvSleutels: () => [...writes], doN: () => 0 },
    } as unknown as RunCtx;
    await kvOpslaan(c);
    return [...writes];
  };
  const vraag = (tag?: string) => onRequestGet({
    request: new Request("https://voorbeeld.test/data.json", { headers: tag ? { "If-None-Match": tag } : {} }),
    env: { NIEUWS, ASSETS: { fetch: async () => Response.json(stat) } },
  } as Parameters<typeof onRequestGet>[0]);
  await publiceer(0);
  nu += 5 * 60_000;
  const uur = JSON.parse(waarden.get("uur")!);
  const body = await berekenBody(stat, uur, { klaar: {} });
  // Het video-alarm heeft data-vooraf recenter geschreven dan uur.
  waarden.set("data-vooraf", voorafTekst(A.iso, await etag(body), body, nu, uur));
  const ks = opslagWaarden.get("kvstand") as Record<string, { at: number }>;
  ks["data-vooraf"].at = nu;
  opslagWaarden.set("kvDag", { dag: A.iso, n: REM_HARTSLAG + 1 });
  const voor = await vraag();
  assert.equal((await voor.json()).items[0].id, echt.id);
  const tag = voor.headers.get("etag")!;
  assert.equal((await vraag(tag)).status, 304);
  voorafFout = tijdelijk;
  assert.deepEqual(await publiceer(5, true), ["uur", "data-vooraf"]);
  if (tijdelijk) assert.doesNotMatch(waarden.get("data-vooraf")!, /intrekking=/);
  const na = await vraag(tag);
  assert.equal(na.status, 200);
  assert.notEqual(na.headers.get("etag"), tag);
  assert.deepEqual((await na.json()).items, []);
  assert.deepEqual((await (await vraag()).json()).items, []);
  voorafFout = false;
  assert.deepEqual(await publiceer(10, true), tijdelijk ? ["data-vooraf"] : []);
  assert.match(waarden.get("data-vooraf")!, /intrekking=[0-9a-f]{16}/);
  assert.deepEqual(await publiceer(15, true), []);
  assert.deepEqual((await (await vraag(tag)).json()).items, []);
});

test("de Fetcher roteert na feeduitval en trekt alleen HTTP 410 in", async (t) => {
  const kandidaten = Array.from({ length: 19 }, (_, n) => ({
    ...echt, id: `kaart${String(n).padStart(3, "0")}`, bronnen: [{ ...echt.bronnen[0], href: `https://voorbeeld.test/artikel/${String(n).padStart(2, "0")}` }],
  }));
  const batches: Job[][] = [];
  const fetcher = new Fetcher({} as never, {} as never);
  const env = { FETCHER: {
    idFromName: (naam: string) => naam, get: () => ({ fetch: async (url: string, init: RequestInit) => {
      batches.push(JSON.parse(String(init.body)).jobs);
      return fetcher.fetch(new Request(url, init));
    } }),
  } } as unknown as RunCtx["env"];
  const bezoeken: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    bezoeken.push(url);
    if (url.endsWith("/18")) return new Response(null, { status: 410 });
    if (url.endsWith("/00")) return new Response(null, { status: 404 });
    if (url.endsWith("/01")) return new Response(null, { status: 503 });
    if (url.endsWith("/02")) throw new Error("tijdelijke transportfout");
    if (url.endsWith("/03")) return Response.redirect("https://127.0.0.1/artikel");
    return new Response(null, { status: 200 });
  });
  const run = runner(env);
  await run(kandidaten, t0);
  const eerste = await run([], t1);
  assert.equal(eerste.items.length, kandidaten.length);
  const tweede = await run([], t1 + 60_000);
  assert.deepEqual(batches.map((b) => b.length), [8, 8, 8, 8]);
  assert(batches.flat().every((j) => j.kind === "artstatus"));
  assert.equal(new Set(bezoeken).size, kandidaten.length);
  assert(!bezoeken.some((u) => u.includes("127.0.0.1")));
  assert.deepEqual(tweede.items.map((i) => i.id).sort(), kandidaten.slice(0, -1).map((i) => i.id));
  assert.deepEqual(tweede.stand?.ingetrokken, []);
  assert.deepEqual(tweede.stand?.bronIds, [kandidaten.at(-1)!.id]);
});

test("trage HEAD-controles behouden een ontvangen 410 en roteren na een deelbatchtimeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "error", () => {});
  const kandidaten = Array.from({ length: 19 }, (_, n) => ({
    ...echt, id: `kaart${String(n).padStart(3, "0")}`, bronnen: [{ site: "ProRail", href: `https://www.prorail.nl/nieuws/${String(n).padStart(2, "0")}` }],
  }));
  const bezoeken: string[] = [];
  let actief = 0, piek = 0, deelHangt = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.method, "HEAD");
    bezoeken.push(url);
    actief++;
    piek = Math.max(piek, actief);
    await new Promise<void>((klaar) => setTimeout(klaar, 2400));
    actief--;
    return new Response(null, { status: deelHangt && url.endsWith("/18") ? 410 : 200 });
  });
  const fetcher = new Fetcher({} as never, {} as never);
  const env = { FETCHER: {
    idFromName: (naam: string) => naam, get: (naam: string) => ({ fetch: async (url: string, init: RequestInit) => {
      if (deelHangt && naam === "artstatus1") return new Promise<Response>(() => {});
      return fetcher.fetch(new Request(url, init));
    } }),
  } } as unknown as RunCtx["env"];
  const run = runner(env);
  const stap = async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise<void>((klaar) => setImmediate(klaar));
  };
  await run(kandidaten, t0);
  let rond = false;
  const eerste = run([], t1).then((v) => { rond = true; return v; });
  await stap(0);
  for (let golf = 0; golf < 4; golf++) await stap(2400);
  assert(rond, "16 open-bronlinks zijn binnen vier golven gecontroleerd");
  assert.equal(piek, 4);
  assert.equal(bezoeken.length, 16);
  assert.equal((await eerste).items.length, 19);
  deelHangt = true;
  const tweede = run([], t1 + 60_000, {}, false);
  await stap(0);
  for (let golf = 0; golf < 4; golf++) await stap(2400);
  await stap(25_000 - 4 * 2400);
  const deels = await tweede;
  assert(deels.stand?.links.includes(tekstHash(normLink(kandidaten[18].bronnen[0].href))));
  assert(!deels.items.some((i) => i.id === kandidaten[18].id));
  assert.equal(deels.stand?.statusCursor, normLink(kandidaten[12].bronnen[0].href));
  deelHangt = false;
  const aantal = bezoeken.length;
  const derde = run([], t1 + 120_000);
  await stap(0);
  for (let golf = 0; golf < 4; golf++) await stap(2400);
  assert.equal(bezoeken[aantal], kandidaten[13].bronnen[0].href);
  assert.equal((await derde).items.length, 18);
});

test("Atom geeft een expliciete intrekking met opaak item-ID door", () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:at="http://purl.org/atompub/tombstones/1.0">
    <entry><title>Een bericht</title><link href="${href}"/><id>${invoer.feedId}</id></entry>
    <at:deleted-entry ref="${invoer.feedId}" when="2026-12-29T15:00:00Z"/></feed>`;
  const items = parseFeed(xml, feed);
  assert(items.some((i) => i.l === href && i.feedId === invoer.feedId && !i.ingetrokken));
  assert(items.some((i) => i.feedId === invoer.feedId && i.ingetrokken));
});

test("dagstand vervalt om Amsterdamse middernacht, ook op een klokwisseldag", async () => {
  for (const [laat, vroeg] of [
    ["2026-03-29T23:59:59+02:00", "2026-03-30T00:00:00+02:00"],
    ["2026-10-25T23:59:59+01:00", "2026-10-26T00:00:00+01:00"],
  ]) {
    const run = runner();
    const t = Date.parse(laat);
    assert.equal((await run([{ ...echt, t }], t)).stand?.kaarten.length, 1);
    const tweede = await run([], Date.parse(vroeg));
    assert.deepEqual(tweede.items, []);
    assert.deepEqual(tweede.stand?.kaarten, []);
  }
});

test("begrens aantal en UTF-8-omvang van één DO-waarde", () => {
  const kaart = { kaart: echt, rss: {}, art: {} };
  const onbegrensd = { dag: ams(t0).iso, links: [], ingetrokken: [], kaarten: Array(MAX_DAGKAARTEN + 1).fill(kaart) };
  const klein = { ...kaart, kaart: { ...echt, samenvatting: "Bekijk de bron." } };
  assert.equal(begrensDagstand({ ...onbegrensd, kaarten: Array(MAX_DAGKAARTEN + 1).fill(klein) }).kaarten.length, MAX_DAGKAARTEN);
  const groot = { ...kaart, kaart: { ...echt, samenvatting: "ë".repeat(25_000) } };
  const uit = begrensDagstand({ ...onbegrensd, kaarten: Array(MAX_DAGKAARTEN).fill(groot) });
  assert(uit.kaarten.length > 0 && uit.kaarten.length < MAX_DAGKAARTEN);
  assert(Buffer.byteLength(JSON.stringify(uit)) <= Math.min(DEEL_MAX, 1_200_000));
});
