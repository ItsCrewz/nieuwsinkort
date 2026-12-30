import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { maakControleTerugval } from "../../src/controle-terugval";
import { berekenBody } from "../../src/dagdata";
import { normLink } from "../../src/linknorm";
import { ams } from "../../src/tijd";
import type { Item } from "../../src/types";
import { meetVandaag, type VandaagHistorie } from "../../src/vandaagmeting";
import { DAGKAARTEN, MAX_DAGKAARTEN, begrensDagstand, herstelDagkaarten, schrijfDagkaarten, type Dagstand } from "../../worker/src/dagkaarten";
import { Fetcher, runJob, type Job, type Res } from "../../worker/src/ophalen";
import { DEEL_MAX } from "../../worker/src/opslag";
import { parseFeed } from "../../worker/src/parse";
import type { RunCtx } from "../../worker/src/run-ctx";

const opname = (tijd: string): { gegenereerd: string; items: Item[] } =>
  JSON.parse(readFileSync(`tests/fixtures/1616/respons-2912-${tijd}.json`, "utf8"));
const ochtend = opname("1130"), middag = opname("1745");
const t0 = Date.parse(ochtend.gegenereerd), t1 = Date.parse(middag.gegenereerd);
const echt = ochtend.items.find((i) => i.id === "ddqe0nge")!;
const href = echt.bronnen[0].href;
const feed = "https://voorbeeld.test/rss";
const rubriekfeed = "https://voorbeeld.test/rubriek/rss";
const invoer = { l: href, t: echt.bronnen[0].ft || echt.kop, s: "In het grensgebied zijn 25 krijgsgevangenen uitgewisseld.", d: echt.t!, feedId: "urn:nieuws:voorbeeld" };

function runner(env?: RunCtx["env"]) {
  let stand: Dagstand | undefined;
  let writes = 0;
  const opslag = {
    get: async (sleutel: string) => { assert.equal(sleutel, DAGKAARTEN); return structuredClone(stand); },
    put: async (sleutel: string, v: Dagstand) => { assert.equal(sleutel, DAGKAARTEN); stand = structuredClone(v); writes++; },
  };
  const sites = new Set([...ochtend.items, ...middag.items].flatMap((i) => i.bronnen.map((b) => b.site)));
  sites.add("Andere uitgever");
  return async (items: Item[], now: number, res: Partial<Res> = {}, gepubliceerd = true, stat?: unknown, rubriek: Partial<Res> = {}) => {
    const srcFeeds = [...sites].map((naam) => ({ s: { naam }, urls: [feed, rubriekfeed] }));
    const c = { items: structuredClone(items), now, A: ams(now), opslag, srcFeeds, stat, env, R: new Map([[feed, res], [rubriekfeed, rubriek]]),
      st: { sums: {}, links: {} }, meer: {} } as unknown as RunCtx;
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

test("Pages trekt ook het afwijkende routine-ID voor dezelfde bronlink in", async (t) => {
  t.mock.method(Date, "now", () => t1);
  const run = runner();
  await run([echt], t0, { entries: [invoer] });
  const later = await run([], t1, { ingetrokkenLinks: [href] });
  const routine = { ...echt, id: "routine1", bronnen: [{ ...echt.bronnen[0], href: href + "?utm_medium=test" }] };
  const body = JSON.parse(await berekenBody({ ...ochtend, items: [routine] }, {
    ...middag, items: later.items, ingetrokken: later.stand!.ingetrokken, ingetrokkenBronmerken: later.stand!.links,
  }, null, t1));
  assert.deepEqual(body.items, []);
  assert.deepEqual(body.ingetrokken, [echt.id, routine.id]);
  assert.equal(body.ingetrokkenBronmerken, undefined);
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
  assert.deepEqual(batches.map((b) => b.length), [16, 16]);
  assert(batches.flat().every((j) => j.kind === "artstatus"));
  assert.equal(new Set(bezoeken).size, kandidaten.length);
  assert(!bezoeken.some((u) => u.includes("127.0.0.1")));
  assert.deepEqual(tweede.items.map((i) => i.id).sort(), kandidaten.slice(0, -1).map((i) => i.id));
  assert.deepEqual(tweede.stand?.ingetrokken, [kandidaten.at(-1)!.id]);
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
