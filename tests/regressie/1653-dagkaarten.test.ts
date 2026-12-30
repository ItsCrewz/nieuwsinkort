import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { maakControleTerugval } from "../../src/controle-terugval";
import { berekenBody } from "../../src/dagdata";
import { bronMerk } from "../../src/bronintrekking";
import { dagVergelijker } from "../../src/dagontdubbel";
import { magPubliceren } from "../../src/publicatie";
import { ams } from "../../src/tijd";
import type { Item, Video } from "../../src/types";
import { zelfdeVerhaal } from "../../src/verhaaldubbel";
import { begrensDagstand, herstelDagkaarten, leesDagsignalen, registreer410, schrijfDagkaarten, type Dagstand } from "../../worker/src/dagkaarten";
import { runJob, type Job, type Res } from "../../worker/src/ophalen";
import { REM_HARTSLAG } from "../../worker/src/opslag";
import { parseFeed } from "../../worker/src/parse";
import { fotos } from "../../worker/src/run-media";
import { budget, items, kandidaten, routine, samenvattingen } from "../../worker/src/run-samenvatten";
import type { RunCtx } from "../../worker/src/run-ctx";
import { kvOpslaan, wegschrijven } from "../../worker/src/run-opslaan";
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
    run: async (algemeen: Partial<Res> = {}, rubriek: Partial<Res> = {}, tweede: Partial<Res> = {}, CAP = 20, gepubliceerd = true) => {
      now += 5 * 60_000;
      const groep = (naam: string, urls: string[]) => ({ g: "nl", s: { id: naam, naam, feeds: [] }, urls });
      const c = {
        A: ams(now), U: ams(now).iso, now, since: now - 3600e3, BUDGET: 9000, CAP, interval: 60, force: true, model: "testmodel",
        st: structuredClone(st), opslag, srcFeeds: [groep(echt.bronnen[0].site, [feed, rubriekfeed]), groep(echt.bronnen[1].site, [tweedeFeed])],
        routineClusters: [], R: new Map([[feed, algemeen], [rubriekfeed, rubriek], [tweedeFeed, tweede]]), statItems: [], meer: {},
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
      await routine(c);
      await samenvattingen(c);
      await budget(c);
      await items(c);
      await fotos(c);
      herstelDagkaarten(c);
      await schrijfDagkaarten(c, gepubliceerd);
      st = structuredClone(c.st);
      return c;
    },
  };
}

const actief = { entries: [brontekst] };
const correctie = { entries: [{ ...brontekst, s: brontekst.s.replace("25", "15") }] };
const extra = (aantal: number) => ({
  ...brontekst, feedTekst: `Volgens de bemiddelaars zijn er ${aantal} krijgsgevangenen over de grens gebracht. Hun familie is vlak voor de uitwisseling op de hoogte gebracht. Een hulporganisatie begeleidde de terugkeer en biedt de vrijgelaten mensen medische hulp. De begeleiders wachten bij de grens op de bussen met de vrijgelaten mensen.`,
});

test("een gepubliceerde gecontroleerde kaart behoudt tekst, bronnen, tijd en foto's zonder AI", async () => {
  const { run, prompts } = nieuwsRuns();
  const eerste = await run(actief);
  assert.equal(eerste.items[0]?.geverifieerd, true);
  assert.equal(prompts.length, 2);
  assert.deepEqual((await run()).items, eerste.items);
  assert.equal(prompts.length, 2);
});

test("een uitgestelde publicatie bewaart geen nieuwe kaart en laat de ongewijzigde gepubliceerde versie staan", async () => {
  const { run } = nieuwsRuns();
  assert.equal((await run(actief, {}, {}, 20, false)).items.length, 1);
  assert.equal((await run()).items.length, 0);
  const eerste = await run(actief);
  await run(actief, {}, {}, 20, false);
  assert.deepEqual((await run()).items, eerste.items);
});

function replayRun() {
  let stand: Dagstand | undefined;
  return async (items: Item[], now: number, wijzigen?: (c: RunCtx) => void) => {
    const opslag = {
      get: async () => structuredClone(stand),
      put: async (_: string, v: Dagstand) => { stand = structuredClone(v); },
    };
    const c = { items: structuredClone(items), now, A: ams(now), opslag,
      clusters: [], cands: [], routineClusters: [], st: { sums: {}, links: {} }, meer: {} } as unknown as RunCtx;
    await leesDagsignalen(c);
    wijzigen?.(c);
    herstelDagkaarten(c);
    await schrijfDagkaarten(c, true);
    return c;
  };
}

test("1 · replay 29 december behoudt verdwenen kaarten en geeft één bankstoring plus het Centric-vervolg", async (t) => {
  t.mock.method(Date, "now", () => t1);
  const run = replayRun();
  await run(ochtend.items, t0);
  const later = await run(middag.items, t1);
  const { items }: { items: Item[] } = JSON.parse(await berekenBody(null, { ...middag, items: later.items }, null, t1));
  assert.equal(items.filter((i) => i.id === "47rnyg36" || i.id === "4emnoqdw").length, 1);
  assert(items.some((i) => i.id === "3ydx2kp5"));
  for (const id of ["ddqe0nge", "7qcp9j8e", "0iw27jcf"]) {
    assert(!middag.items.some((i) => i.id === id));
    assert.equal(items.find((i) => i.id === id)?.samenvatting, ochtend.items.find((i) => i.id === id)?.samenvatting);
  }
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  const nieuw = new Set(middag.items.map((i) => i.id));
  const eerder = new Set(ochtend.items.map((i) => i.id));
  const terug = items.filter((i) => !nieuw.has(i.id) && eerder.has(i.id));
  const vergelijk = dagVergelijker(items);
  for (const oud of terug) assert(!items.some((i) => i !== oud && vergelijk(oud, i) >= 0.9), oud.id);
  t.diagnostic(`${terug.length} verdwenen kaarten hersteld in de publieke replay`);
  const aanwezig = new Set(items.map((i) => i.id));
  const verklaren = ochtend.items.filter((i) => !aanwezig.has(i.id));
  const profielen = dagVergelijker([...ochtend.items, ...middag.items, ...items]);
  for (const i of verklaren) {
    const linkset = new Set(i.bronnen.map((b) => bronMerk(b.href)));
    const opties = [...items, ...middag.items];
    const vervanger = opties.find((n) => n.id === i.id) || opties.find((n) => profielen(i, n) >= 0.9)
      || opties.find((n) => n.bronnen.some((b) => linkset.has(bronMerk(b.href))));
    assert(vanOpnameUitgesloten(i) || !i.geverifieerd || vervanger, `Onverklaard verlies van gecontroleerde kaart ${i.id}`);
    t.diagnostic(`${i.id} ${vervanger ? `vervangen door ${vervanger.id}` : i.geverifieerd ? "buiten dagselectie" : "zonder gecontroleerde samenvatting"}`);
  }
});

function vanOpnameUitgesloten(i: Item) { return !i.t || ams(i.t).iso !== ams(t1).iso || !magPubliceren(i); }

test("gedeelde betaalstandaarden maken twee bankaanvallen geen dubbel verhaal", () => {
  const tekst = "Betalingen via SWIFT en SEPA zijn geraakt.";
  assert.equal(zelfdeVerhaal(
    { kop: "Bank meldt inlogproblemen na cyberaanval", tekst: `ING is getroffen. ${tekst}`, tijd: t0 },
    { kop: "Bank kampt met storing door cyberincident", tekst: `NIBC is getroffen. ${tekst}`, tijd: t0 },
  ), false);
});

// 9 · Dit ontwerp start geen statusbatches na feeduitval. Geval 5 test de verwerking van bekende 410-antwoorden.
// 15 · Invalidatie van bestaande edgecaches valt buiten dit ontwerp. Gevallen 8 en 13 testen het publicatiemoment van data-vooraf.

test("2 · een tweede datum uit een rubriekfeed verdringt een verse vermelding van vandaag niet", async () => {
  const { run, prompts } = nieuwsRuns();
  await run(actief);
  const c = await run(actief, { uitgesloten: [href] });
  assert.equal(c.items.length, 1);
  assert.equal(c.items[0].geverifieerd, true);
  assert.equal(prompts.length, 2);
});

test("3 en 6 · verse linkterugval wint bij ongewijzigde invoer of een correctie via een andere feed", async () => {
  const viaDezelfdeFeed = replayRun();
  await viaDezelfdeFeed([echt], t0);
  const terugval = maakControleTerugval(echt, echt.kop);
  assert.deepEqual((await viaDezelfdeFeed([terugval], t1)).items, [terugval]);
  const { run } = nieuwsRuns();
  await run(actief);
  const c = await run({}, correctie, {}, 0, false);
  assert.equal(c.items.length, 1);
  assert.equal(c.items[0].alleenLink, true);
  assert.equal((await run()).items.length, 0, "ongeldige dagkopie keert ook na uitgestelde publicatie niet terug");
});

test("4 · RSS-intrekking geldt ook voor een routinekaart met ander ID en trackinglink", async (t) => {
  t.mock.method(Date, "now", () => t1);
  const xml = `<rss><channel><item><title>[Ingetrokken] Artikel</title><link>${href}</link></item></channel></rss>`;
  const ingetrokken = parseFeed(xml, feed);
  assert.equal(ingetrokken[0]?.ingetrokken, true);
  const { run } = nieuwsRuns();
  await run(actief);
  const c = await run({ intrekkingen: ingetrokken });
  assert.equal(c.items.length, 0);
  const stat = { ...ochtend, items: [{ ...echt, id: "routine1", bronnen: [{ ...echt.bronnen[0], href: href + "?utm_source=test" }] }] };
  const uur = { ...middag, items: c.items, bronintrekking: { bronnen: [...c.dagsignalen!.weg], routine: [] } };
  assert.deepEqual(JSON.parse(await berekenBody(stat, uur, null, t1)).items, []);
});

test("5 · een vastgestelde 410 blokkeert de bewaarde kaart na feeduitval", async () => {
  const run = replayRun();
  await run([echt], t0);
  assert.equal((await run([], t1, (c) => registreer410(c, { url: href, status: 404 }))).items.length, 1);
  assert.equal((await run([], t1, (c) => registreer410(c, { url: href, status: 410 }))).items.length, 0);
  assert.equal((await run([], t1)).items.length, 0);
});

test("7 en 10 · ingetrokken B verdwijnt uit de bundel en uit de bronversie van dezelfde kaart met alleen A", async () => {
  const { run, prompts } = nieuwsRuns();
  const b = { ...brontekst, l: echt.bronnen[1].href, feedId: "urn:nieuws:nevenbron" };
  const eerste = await run(actief, {}, { entries: [b] });
  assert.equal(eerste.items[0]?.bronnen.length, 2);
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:at="http://purl.org/atompub/tombstones/1.0"><at:deleted-entry ref="${b.feedId}" /></feed>`;
  const tweede = await run(correctie, {}, { intrekkingen: parseFeed(atom, "https://ander.test/rss") });
  assert.equal(tweede.items[0]?.id, eerste.items[0]?.id);
  assert.deepEqual(tweede.items[0]?.bronnen.map((bron: Item["bronnen"][number]) => bron.href), [href]);
  assert.match(tweede.items[0].ai, /15 krijgsgevangenen/);
  assert.deepEqual(Object.keys(Object.values(tweede.st.sums)[0].bronVersie!.rss), [bronMerk(href)]);
  assert.match((await run()).items[0]?.ai || "", /15 krijgsgevangenen/);
  assert.equal(prompts.length, 4);
});

test("11 · tegenstrijdige feeds blokkeren de oude versie ook als de correctiefeed uitvalt", async () => {
  const { run, prompts } = nieuwsRuns();
  await run(actief);
  for (const [a, b] of [[actief, correctie], [actief, correctie], [actief, {}]]) {
    const c = await run(a, b);
    assert(!c.items.some((i) => i.geverifieerd));
  }
  assert.equal(prompts.length, 2);
  const c = await run({}, correctie);
  assert.match(c.items[0]?.ai || "", /15 krijgsgevangenen/);
});

test("12, 14 en 18 · toegevoegde en gecorrigeerde feedtekst gaat naar samenvatting, feitencontrole en broncache", async () => {
  const { run, prompts } = nieuwsRuns();
  await run(actief);
  const lang = { entries: [extra(25)] };
  const toegevoegd = await run(lang);
  assert(Object.values(toegevoegd.st.sums)[0].bronVersie?.extra?.[bronMerk(href)]);
  assert.equal(prompts.length, 4);
  for (const prompt of prompts.slice(2)) assert.match(prompt, /25 krijgsgevangenen over de grens/);
  const aangepast = { entries: [extra(15)] };
  await run(lang, aangepast);
  assert(!(await run(lang)).items.some((i) => i.geverifieerd));
  const nieuw = await run({}, aangepast);
  for (const prompt of prompts.slice(4)) assert.match(prompt, /15 krijgsgevangenen over de grens/);
  assert.match(nieuw.items[0]?.ai || "", /15 krijgsgevangenen/);
  assert.equal(prompts.length, 6);
  assert.match((await run({}, aangepast)).items[0]?.ai || "", /15 krijgsgevangenen/);
  assert.equal(prompts.length, 6);
});

test("16 · een gecorrigeerde datum van gisteren verwijdert de kaart direct en blijvend voor die dag", async (t) => {
  t.mock.method(Date, "now", () => t0);
  const gisteren = new Date(t0 - 86400e3).toUTCString();
  const xml = `<rss><channel><item><title>${brontekst.t}</title><link>${href}</link><pubDate>${gisteren}</pubDate></item></channel></rss>`;
  t.mock.method(globalThis, "fetch", async () => new Response(xml));
  const uitgesloten = await runJob({ url: feed, kind: "feed" }, t0 - 3600e3);
  assert.deepEqual(uitgesloten.uitgesloten, [href]);
  const { run } = nieuwsRuns();
  await run(actief);
  assert.equal((await run(uitgesloten)).items.length, 0);
  assert.equal((await run()).items.length, 0);
});

test("dagstand vervalt om Amsterdamse middernacht en bewaart maximaal 800 kaarten en 1,2 MB", async () => {
  const run = replayRun();
  await run([echt], t0);
  assert.equal((await run([], Date.parse("2026-12-29T23:00:00Z"))).items.length, 0);
  const kaarten = Array.from({ length: 801 }, () => ({ kaart: echt, bronnen: [bronMerk(href)] }));
  const stand = { dag: ams(t0).iso, kaarten, weg: [], buitenDag: [], oud: [], routine: [] };
  assert.equal(begrensDagstand({ ...stand, kaarten: kaarten.map((b) => ({ ...b, kaart: { ...b.kaart, samenvatting: "" } })) }).kaarten.length, 800);
  const zwaar = begrensDagstand({ ...stand, kaarten: kaarten.map((b) => ({ ...b, kaart: { ...b.kaart, samenvatting: "ë".repeat(3000) } })) });
  assert(zwaar.kaarten.length > 0 && zwaar.kaarten.length < 800);
  assert(Buffer.byteLength(JSON.stringify(zwaar)) <= 1_200_000);
});

test("een leesfout in de dagstand breekt de nieuwsselectie af", async () => {
  const c = { opslag: { get: async () => { throw new Error("Tijdelijke opslagfout"); } } } as unknown as RunCtx;
  await assert.rejects(kandidaten(c), /Dagkaarten lezen mislukt/);
  assert.equal(c.dagsignalen, undefined);
});

test("de uuruitvoer bevat vóór 10:00 het videomoment van gisteren", async () => {
  const { filmpjes: [film] } = JSON.parse(readFileSync("tests/fixtures/filmpjes-live-31-10.json", "utf8")) as { filmpjes: Video[] };
  const now = Date.parse("2026-11-01T09:59:00+01:00");
  const c = {
    now, U: ams(now).iso, T0: now, T1: now, W: {}, env: { NIEUWS: { get: async () => null } },
    opslag: { get: async (k: string) => k === "video-moment:filmpjes" ? { dag: "2026-10-31", lijst: [film] } : undefined },
    st: { neurons: 0, calls: 0, llm: {}, somAfgekeurd: {}, sums: {}, hashes: {}, links: {} },
    ketenVoor: {}, ketenStand: {}, usage: { neurons: 0, calls: 0, inTok: 0, outTok: 0 },
    items: [], fOut: [], clusters: [], cands: [], gehaaldYt: [], ogLinks: [], ogOnbekend: [], meerKeys: [],
    mc: [], nodig: [], jLinks: [], results: [], modelsUsed: new Set(), dF: { groups: [] }, fg: {}, vd: {}, bundel: {},
    tier: () => 1, ytToegestaan: () => true,
  } as unknown as RunCtx;
  await wegschrijven(c);
  assert.deepEqual(c.out.filmpjes, [{ ...film, gisteren: true }]);
  assert.equal(c.out.bronintrekking, undefined);
});

for (const tijdelijk of [false, true]) test(tijdelijk
  ? "13 · mislukte vooraf-write wordt gemeld en bij de volgende run hersteld"
  : "8 en 17 · intrekking omzeilt de publicatierem en actuele vooraf werkt zelfstandig", async (t) => {
  let nu = t0;
  let voorafFout = false, uurLeesFout = false, meerFout = false;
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
      if (k === "uur" && uurLeesFout) throw new Error("Tijdelijke KV-leesfout");
      const waarde = waarden.get(k);
      return waarde && (type === "json" || (typeof type === "object" && type.type === "json")) ? JSON.parse(waarde) : waarde ?? null;
    },
    put: async (k: string, v: string) => {
      writes.push(k);
      if (k === "data-vooraf" && voorafFout) throw new Error("Tijdelijke KV-fout");
      if (k === "meer" && meerFout) throw new Error("Tijdelijke KV-fout");
      waarden.set(k, v);
    },
  };
  const stat = { ...ochtend, items: [echt] };
  const A = ams(t0);
  const publiceer = async (minuten: number, ingetrokken = false) => {
    nu = t0 + minuten * 60_000;
    writes.length = 0;
    const out = { ...stat, gegenereerd: new Date(nu).toISOString(), items: ingetrokken ? [] : [echt], filmpjes: [], meta: {},
      ...(ingetrokken ? { bronintrekking: { bronnen: [bronMerk(href)], routine: [] } } : {}) };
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
  waarden.set("data-vooraf", voorafTekst(A.iso, await etag(body), body, nu));
  const ks = opslagWaarden.get("kvstand") as Record<string, { at: number }>;
  ks["data-vooraf"].at = nu;
  opslagWaarden.set("kvDag", { dag: A.iso, n: REM_HARTSLAG + 1 });
  const voor = await vraag();
  assert.equal((await voor.json()).items[0].id, echt.id);
  const tag = voor.headers.get("etag")!;
  assert.equal((await vraag(tag)).status, 304);
  voorafFout = tijdelijk;
  if (tijdelijk) {
    await assert.rejects(publiceer(5, true), /nog niet gepubliceerd/);
    assert.deepEqual(writes, ["uur", "data-vooraf"]);
    assert.equal((await vraag(tag)).status, 304, "vooraf is het publicatiemoment van de kant-en-klare respons");
    voorafFout = false;
    const stand = opslagWaarden.get("kvstand") as Record<string, { h: string }>;
    stand.meer.h = "oude-inhoud";
    meerFout = true;
    await assert.rejects(publiceer(10, true), /nog niet gepubliceerd/);
    assert.deepEqual(writes, ["meer"]);
    meerFout = false;
    assert.deepEqual(await publiceer(15, true), ["meer", "data-vooraf"]);
  } else assert.deepEqual(await publiceer(5, true), ["uur", "data-vooraf"]);
  uurLeesFout = true;
  const na = await vraag(tag);
  assert.equal(na.status, 200);
  assert.notEqual(na.headers.get("etag"), tag);
  assert.deepEqual((await na.json()).items, []);
});
