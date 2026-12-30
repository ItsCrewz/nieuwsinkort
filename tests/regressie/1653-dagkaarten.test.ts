import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ams } from "../../src/tijd";
import type { Item } from "../../src/types";
import { DAGKAARTEN, MAX_DAGKAARTEN, begrensDagstand, herstelDagkaarten, schrijfDagkaarten, type Dagstand } from "../../worker/src/dagkaarten";
import type { Res } from "../../worker/src/ophalen";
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
const invoer = { l: href, t: echt.bronnen[0].ft || echt.kop, s: "In het grensgebied zijn 25 krijgsgevangenen uitgewisseld.", d: echt.t!, feedId: "urn:nieuws:voorbeeld" };

function runner() {
  let stand: Dagstand | undefined;
  let writes = 0;
  const opslag = {
    get: async (sleutel: string) => { assert.equal(sleutel, DAGKAARTEN); return structuredClone(stand); },
    put: async (sleutel: string, v: Dagstand) => { assert.equal(sleutel, DAGKAARTEN); stand = structuredClone(v); writes++; },
  };
  return async (items: Item[], now: number, res: Partial<Res> = {}, gepubliceerd = true, stat?: unknown) => {
    const srcFeeds = [...echt.bronnen.map((b) => b.site), "Andere uitgever"].map((naam) => ({ s: { naam }, urls: [feed] }));
    const c = { items: structuredClone(items), now, A: ams(now), opslag, srcFeeds, stat, R: new Map([[feed, res]]),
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
