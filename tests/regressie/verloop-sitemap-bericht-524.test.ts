// #524 (T3/S1b): "verloop = de volgende dag opgeschoond". Acceptatiecriteria (besluit Dev Lead 05-12, afgestemd op het huidige gedrag):
//  1. Een bericht leeft tot 06:00 (Amsterdam) de volgende ochtend, zolang zijn dataset de actieve is; daarna 301 naar / en weg uit de sitemap.
//  2. Een nieuwe dataset vóór 06:00 vervangt de oude: sitemap toont alleen nieuwe paden, de oude bericht-URL geeft dan 503 (nog geen 301).
//  3. De sitemap toont alleen indexeerbare items (geen ruw/politiek/zonder t); de berichtroute kent elk item in de dagdata.
// Sitemap en berichtroute lezen dezelfde dagdata en dezelfde artikelPad():
// elke sitemap-URL moet door de berichtroute als geldig worden geaccepteerd en bij verloop verdwijnen beide op hetzelfde moment.
// Vaste klok, lokale KV-/ASSETS-doubles, geen cache, geen netwerk. Dagen: winter, zomer en beide DST-wisselingen (Amsterdam).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { artikelPad, linkId } from "../../src/artikelid";
import { ams } from "../../src/tijd";
import { onRequestGet as bericht } from "../../functions/bericht/[[pad]]";
import { onRequestGet as sitemap, nieuwsSitemap } from "../../functions/sitemap-nieuws.xml";

const origineel = Date.now, vorigeCache = Object.getOwnPropertyDescriptor(globalThis, "caches");
const sjabloon = readFileSync("index.html", "utf8");
let nu = 0;
Date.now = () => nu;
Reflect.deleteProperty(globalThis, "caches"); // geen cache: elk antwoord komt vers uit de dagdata
type Item = Record<string, unknown>;
// t = publicatietijd (ms), gen = gegenereerd (ISO); hrefs bevatten `sleutel` zodat datasets onderscheidbaar zijn.
const maak = (sleutel: string, t: number, tijd = "10:00"): Item[] => {
  const basis = { cat: "nl", t, tijd };
  return [
    { ...basis, kop: "Verdachten aangehouden", ai: "Samenvatting een", bronnen: [{ site: "NOS", href: `https://nos.nl/${sleutel}/a` }] },
    { ...basis, kop: "Brand in loods", ai: "Samenvatting twee", id: linkId(`https://anker.nl/${sleutel}/som`), bronnen: [{ site: "NU.nl", href: `https://www.nu.nl/${sleutel}/b` }] },
  ];
};
const dag9 = (dag: string) => maak(dag, Date.parse(`${dag}T09:00:00Z`));
// Aparte bronnen: data-vooraf (KV), statische ASSETS data.json en KV `uur`; ontbrekend = leeg/onbruikbaar.
type Dataset = { gen: string; items: Item[] };
const env = (o: { vooraf?: [string, Dataset]; asset?: Dataset; uur?: Dataset }) => ({
  ASSETS: { fetch: async (r: Request | string) => String((r as Request).url ?? r).endsWith("/data.json") ? Response.json(o.asset ? { gegenereerd: o.asset.gen, items: o.asset.items } : { items: [] }) : new Response(sjabloon, { headers: { "Content-Type": "text/html; charset=utf-8" } }) },
  NIEUWS: { get: async (k: string) => k === "data-vooraf" && o.vooraf ? `${o.vooraf[0]}\ntag\n${JSON.stringify({ gegenereerd: o.vooraf[1].gen, items: o.vooraf[1].items })}` : k === "uur" && o.uur ? { gegenereerd: o.uur.gen, items: o.uur.items } : null },
});
const dagEnv = (dag: string, items: Item[]) => env({ vooraf: [dag, { gen: `${dag}T09:00:00Z`, items }] });
// Verse dataset op moment `nu`: één minuut oud, items twee minuten oud (dus gepubliceerd en van vandaag).
const vers = (moment: number, sleutel: string): Dataset => ({ gen: new Date(moment - 60e3).toISOString(), items: maak(sleutel, moment - 120e3) });
const padenVan = (items: Item[], dag: string) => items.map((i) => artikelPad(i as never, dag)).sort();
const vraag = (route: typeof bericht, e: unknown, pad: string) => route({ request: new Request(`https://nieuwsinkort.nl${pad}`), env: e as never, waitUntil: () => {} });
const locs = async (e: unknown) => [...(await (await vraag(sitemap, e, "/sitemap-nieuws.xml")).text()).matchAll(/<loc>https:\/\/nieuwsinkort\.nl([^<]+)<\/loc>/g)].map((m) => m[1]).sort();

try {
  // [datasetdag, laatste ms dat hij leeft, eerste moment verlopen, label]: grens 06:00 Amsterdam de volgende ochtend
  const grenzen: [string, string, string, string][] = [
    ["2026-11-04", "2026-11-05T04:59:59Z", "2026-11-05T05:00:00Z", "winter"],
    ["2026-07-05", "2026-07-06T03:59:59Z", "2026-07-06T04:00:00Z", "zomer"],
    ["2026-10-24", "2026-10-25T04:59:59Z", "2026-10-25T05:00:00Z", "DST-einde: 06:00 op de dag van 25 uur"],
    ["2026-10-25", "2026-10-26T04:59:59Z", "2026-10-26T05:00:00Z", "dag zelf met 25 uur"],
    ["2026-03-28", "2026-03-29T03:59:59Z", "2026-03-29T04:00:00Z", "DST-begin: 06:00 CEST"],
    ["2026-03-29", "2026-03-30T03:59:59Z", "2026-03-30T04:00:00Z", "dag zelf met 23 uur"],
  ];
  for (const [dag, leeft, verlopen, label] of grenzen) {
    const items = dag9(dag), e = dagEnv(dag, items), paden = padenVan(items, dag);
    // tot en met de laatste milliseconde vóór 06:00: elke sitemap-URL is geldig voor de berichtroute
    for (const moment of [`${dag}T12:00:00Z`, leeft]) {
      nu = Date.parse(moment);
      assert.deepEqual(await locs(e), paden, `${label} ${moment}: sitemap bevat exact de berichtpaden`);
      for (const p of paden) assert.equal((await vraag(bericht, e, p)).status, 200, `${label} ${moment}: sitemap-URL ${p} geldig voor de berichtroute`);
    }
    // 06:00: het bericht is weg = 301 naar / zonder KV-read
    nu = Date.parse(verlopen);
    let reads = 0;
    const zonderKv = { ...e, NIEUWS: { get: async () => { reads++; return null; } } };
    for (const p of paden) {
      const r = await vraag(bericht, zonderKv, p);
      assert.equal(r.status, 301, `${label}: ${p} verlopen`);
      assert.equal(r.headers.get("location"), "/");
      assert.equal(r.headers.get("cache-control"), "public, max-age=86400");
    }
    assert.equal(reads, 0, `${label}: verlopen afhandelen zonder KV-read`);
    // Bevinding: staat er om 06:00 alleen nog verlopen dagdata (vooraf van gisteren, lege ASSETS), dan is de sitemap
    // bewust geen lege 200 maar een tijdelijke 503 (lege urlset, geen cache, Retry-After); dit gedrag leggen we vast.
    const stale = await vraag(sitemap, e, "/sitemap-nieuws.xml");
    assert.equal(stale.status, 503, `${label}: sitemap op verlopen dagdata = 503`);
    assert.equal(stale.headers.get("cache-control"), "no-store");
    assert.equal(stale.headers.get("retry-after"), "60");
    assert.ok(!(await stale.text()).includes("<url>"));
    // Met geldige nieuwe dagdata (fallback via ASSETS of via `uur`) is de sitemap een echte 200: nieuwe paden, geen oud pad,
    // en elke sitemap-URL is een geldige berichtpagina. Het oude pad blijft 301.
    const nieuweDag = ams(nu).iso, v = vers(nu, `vers-${label}`), vPaden = padenVan(v.items, nieuweDag);
    assert.notDeepEqual(vPaden, paden);
    for (const [naam, f] of [["ASSETS", env({ vooraf: [dag, { gen: `${dag}T09:00:00Z`, items }], asset: v })], ["uur", env({ vooraf: [dag, { gen: `${dag}T09:00:00Z`, items }], asset: { gen: `${dag}T09:00:00Z`, items }, uur: v })]] as const) {
      const r = await vraag(sitemap, f, "/sitemap-nieuws.xml");
      assert.equal(r.status, 200, `${label}: sitemap met vers ${naam}`);
      const xml = await r.text();
      assert.deepEqual(await locs(f), vPaden, `${label} ${naam}: sitemap = nieuwe berichtpaden`);
      for (const p of paden) { assert.ok(!xml.includes(p), `${label} ${naam}: oud pad ${p} opgeschoond`); assert.equal((await vraag(bericht, f, p)).status, 301); }
      for (const p of vPaden) assert.equal((await vraag(bericht, f, p)).status, 200, `${label} ${naam}: ${p} geldig voor de berichtroute`);
    }
    // later op de dag geen herleving van het oude bericht
    nu = Date.parse(verlopen) + 20 * 3600e3;
    const laat = env({ asset: vers(nu, `laat-${label}`) });
    assert.equal((await vraag(bericht, e, paden[0])).status, 301);
    assert.equal((await vraag(sitemap, laat, "/sitemap-nieuws.xml")).status, 200);
    assert.ok(!(await locs(laat)).some((p) => paden.includes(p)));
  }

  // middernacht (Amsterdam): vlak voor en na 00:00 op D+1 leven beide nog (gisteren < 06:00)
  for (const [dag, voor, na] of [["2026-11-04", "2026-11-04T22:59:59Z", "2026-11-04T23:00:00Z"], ["2026-03-28", "2026-03-28T22:59:59Z", "2026-03-28T23:00:00Z"], ["2026-10-24", "2026-10-24T21:59:59Z", "2026-10-24T22:00:00Z"]] as const) {
    const items = dag9(dag), e = dagEnv(dag, items), paden = padenVan(items, dag);
    for (const moment of [voor, na]) {
      nu = Date.parse(moment);
      assert.deepEqual(await locs(e), paden, `${dag} ${moment}: sitemap`);
      assert.equal((await vraag(bericht, e, paden[0])).status, 200, `${dag} ${moment}: bericht`);
    }
  }

  // andersom: verdwijnt een item uit de dagdata, dan uit beide; "vandaag maar onbekend" is 302 (tijdelijk), nooit een permanente 301
  const dag = "2026-11-04", items = dag9(dag), pad = artikelPad(items[0] as never, dag);
  nu = Date.parse("2026-11-04T12:00:00Z");
  const zonder = dagEnv(dag, [items[1]]);
  assert.ok(!(await locs(zonder)).includes(pad));
  const weg = await vraag(bericht, zonder, pad);
  assert.equal(weg.status, 302);
  assert.equal(weg.headers.get("cache-control"), "no-store");
  assert.equal(weg.headers.get("x-robots-tag"), "noindex");

  // Datasetwissel vóór 06:00 (bevinding): tot 06:00 leeft het oude bericht, maar zodra data-vooraf van de nieuwe dag er staat
  // wint die voor beide routes. De sitemap toont dan alleen nieuwe paden en de oude bericht-URL (nog niet 301) geeft 503.
  {
    const dag = "2026-11-04", oud = dag9(dag), oudPaden = padenVan(oud, dag);
    nu = Date.parse("2026-11-05T00:30:00Z"); // 01:30 Amsterdam, dag D+1
    const nieuweDag = ams(nu).iso, v = vers(nu, "wissel"), vPaden = padenVan(v.items, nieuweDag);
    assert.equal(nieuweDag, "2026-11-05");
    const wissel = env({ vooraf: [nieuweDag, v], asset: { gen: `${dag}T09:00:00Z`, items: oud } });
    assert.deepEqual(await locs(wissel), vPaden, "wissel: sitemap alleen nieuwe paden");
    for (const p of vPaden) assert.equal((await vraag(bericht, wissel, p)).status, 200, "wissel: nieuw pad geldig");
    for (const p of oudPaden) assert.equal((await vraag(bericht, wissel, p)).status, 503, "wissel: oud pad vóór 06:00 = 503 (datasetdag wijkt af)");
    // Blijft de oude dataset de actieve (vooraf van gisteren, h < 6), dan blijft het oude bericht leven en is het nieuwe pad nog onbekend.
    const oudActief = env({ vooraf: [dag, { gen: `${dag}T09:00:00Z`, items: oud }], asset: v });
    assert.deepEqual(await locs(oudActief), oudPaden, "oud actief: sitemap = oude paden");
    for (const p of oudPaden) assert.equal((await vraag(bericht, oudActief, p)).status, 200);
    for (const p of vPaden) assert.equal((await vraag(bericht, oudActief, p)).status, 503, "oud actief: nieuw pad 503 (andere datasetdag)");
  }

  // Sitemapfilters: ruw, politiek, zonder t, toekomstige t, zonder id/bron en te oud komen er niet in; de berichtroute is ruimer
  // (die kent elk item in de dagdata) en dat verschil leggen we vast.
  {
    const dag = "2026-11-04", t = Date.parse(`${dag}T09:00:00Z`), basis = (n: string) => ({ cat: "nl", kop: `Kop ${n}`, bronnen: [{ site: "NOS", href: `https://nos.nl/${dag}/${n}` }] });
    nu = Date.parse(`${dag}T12:00:00Z`);
    const goed = { ...basis("goed"), t }, ruw = { ...basis("ruw"), t, ruw: true }, politiek = { ...basis("pol"), t, cat: "politiek" };
    const zonderT = { ...basis("zondert"), tijd: "10:00" }, toekomst = { ...basis("toekomst"), t: nu + 10 * 60e3 };
    const items = [goed, ruw, politiek, zonderT, toekomst, { cat: "nl", kop: "Zonder bron", t }];
    const e = dagEnv(dag, items);
    assert.deepEqual(await locs(e), padenVan([goed], dag), "filters: alleen het goede item staat in de sitemap");
    for (const i of [goed, ruw, politiek, zonderT, toekomst]) assert.equal((await vraag(bericht, e, artikelPad(i, dag))).status, 200, `filters: ${i.kop} bestaat als berichtpagina`);
    // Leeftijdsgrens 48 uur (absolute tijd): precies 48 uur oud telt nog mee, een milliseconde ouder niet; ook niet op DST-dagen.
    for (const eind of [nu, Date.parse("2026-10-26T12:00:00Z"), Date.parse("2026-03-30T12:00:00Z")]) {
      const rand = { ...basis("rand"), t: eind - 48 * 3600e3 }, te_oud = { ...basis("oud"), t: eind - 48 * 3600e3 - 1 };
      const xml = nieuwsSitemap([rand, te_oud], dag, eind);
      assert.ok(xml.includes(artikelPad(rand, dag)) && !xml.includes(artikelPad(te_oud, dag)), `48 uur-grens bij ${eind}`);
    }
  }
} finally {
  Date.now = origineel;
  if (vorigeCache) Object.defineProperty(globalThis, "caches", vorigeCache);
}
