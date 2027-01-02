import { overzichtMerk } from "../../src/overzicht-merk";
// Hotfix #2812: (1) brandweerbericht 0900-0904 mag nooit "in plaats van 112" zeggen, ook niet uit bestaande KV-data;
// (2) letterlijke uitgeversuittreksels worden nooit opgeslagen, teruggegeven of getoond, ook niet uit oude cache.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet as dataGet } from "../../functions/data.json";
import { onRequestGet as meerGet } from "../../functions/meer";
import { onRequestGet as berichtGet } from "../../functions/bericht/[[pad]]";
import { BRAND_AI, BRAND_SAMENVATTING, corrigeerData, corrigeerItem } from "../../src/correcties";
import { leesBewaard, BEWAARD_SLEUTEL } from "../../src/bewaard";
import { leesOffline, bewaarOffline } from "../../src/offline-data";
import { herstelMeer } from "../../src/afkap";
import { prefetchMeer } from "../../src/meer";
import { laadData } from "../../src/vroeg";
import { onRequestGet as indexGet } from "../../functions/index";
import { onRequestGet as vandaagGet } from "../../functions/vandaag";
import { etag, merge } from "../../src/dagdata";
import { artikelPad } from "../../src/artikelid";
import { sitemap } from "../../functions/sitemap.xml";
import { berichtHtml } from "../../src/berichthtml";
import type { Item } from "../../src/types";
import { uitgebreidAlineas, uitgebreidOntdubbeld } from "../../src/uitgebreid";
import { normLink } from "../../worker/src/cluster";
import { leesVerder } from "../../worker/src/run-uitleg";

const fx = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8"));
const nu = Date.now();
const item = { ...fx.item, geverifieerd: true, t: nu - 60e3, tijd: "10:15", uur: true };
const dagIso = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dagIso, dag_samenvatting: fx.dag_samenvatting, tab_samenvatting: { haarlem: "Brandweer vraagt 0900-0904 te bellen in plaats van 112." }, items: [item], filmpjes: [] };
const ALLES_GOED = (s: string) => /0900-0904/.test(s) && /niet-spoed/.test(s) && /brand, gewonden of direct gevaar/.test(s) && /112/.test(s) && !/in plaats van 112/.test(s);
const FOUT = /in plaats van 112/;
let n = 0;
const t = async (naam: string, f: () => Promise<void> | void) => { await f(); n++; console.log("ok -", naam); };

await t("corrigeerItem/-Data: ai, samenvatting, dag- en tabsamenvatting, hoofdselectie", () => {
  const c = corrigeerItem(item);
  assert.equal(c.ai, BRAND_AI); assert.equal(c.samenvatting, BRAND_SAMENVATTING);
  assert.ok(ALLES_GOED(c.ai) && ALLES_GOED(c.samenvatting));
  const d: any = corrigeerData({ ...data, hoofdselectie: { items: [item], tekort: 0 } });
  assert.ok(ALLES_GOED(d.items[0].ai) && ALLES_GOED(d.hoofdselectie.items[0].ai));
  assert.ok(ALLES_GOED(d.dag_samenvatting) && d.dag_samenvatting.includes("Apple brengt"));
  assert.ok(ALLES_GOED(d.tab_samenvatting.haarlem));
  assert.ok(!FOUT.test(JSON.stringify(d)));
});
await t("andere berichten en data zonder fout blijven dezelfde referentie", () => {
  const ander = { geverifieerd: true, kop: "x", ai: "Bel 112.", bronnen: [{ site: "NOS", href: "https://nos.nl/1" }] };
  assert.equal(corrigeerItem(ander), ander);
  const schoon = { items: [ander], dag_samenvatting: "Rustige dag." };
  assert.equal(corrigeerData(schoon), schoon);
});
await t("redactionele correctie krijgt een vaste wijzigingstijd in artikel en sitemap", () => {
  const dag = "2026-12-28";
  const gepubliceerd = Date.parse(`${dag}T08:00:00Z`);
  const correctie = "2026-12-28T09:52:15.000Z";
  const kaart: Item = { ...item, t: gepubliceerd, gepubliceerd };
  const uitgeven = (i: Item): Item => merge(null, { ...data, items: [i], gegenereerd: correctie }, Date.parse(correctie)).items[0];
  const gecorrigeerd = uitgeven(kaart);
  assert.equal(gecorrigeerd.gewijzigd, Date.parse(correctie));
  assert.equal(gecorrigeerd.gepubliceerd, gepubliceerd);
  assert.equal(corrigeerItem(gecorrigeerd), gecorrigeerd);
  const later = gepubliceerd + 3 * 3600e3;
  assert.equal(uitgeven({ ...kaart, gewijzigd: later }).gewijzigd, later);
  assert.ok(berichtHtml(readFileSync("index.html", "utf8"), gecorrigeerd, dag).includes(`"dateModified":"${correctie}"`));
  assert.ok(sitemap([gecorrigeerd], dag).includes(`<lastmod>${correctie}</lastmod>`));
});

const dagTekst = (body: string, tag = "W/\"" + "a".repeat(40) + "\"") => `${dagIso}\n${tag}\n${body}`;
const vraagData = (nieuweKv: Record<string, any>) => dataGet({ request: new Request("https://nieuwsinkort.nl/data.json?_=" + Math.random()), env: { ASSETS: { fetch: async () => Response.json({ items: [], filmpjes: [], gegenereerd: "2020-01-01T00:00:00Z" }) }, NIEUWS: { get: async (k: string) => nieuweKv[k] ?? null } }, waitUntil: () => {} });
await t("data.json: bestaande uur-data in KV wordt direct gecorrigeerd", async () => {
  const gecontroleerd = { ...data, dag_samenvatting_geverifieerd: overzichtMerk(data.dag_samenvatting) };
  const body = await (await vraagData({ uur: gecontroleerd })).text();
  assert.ok(!FOUT.test(body)); assert.ok(body.includes(BRAND_AI));
  const j = JSON.parse(body);
  assert.ok(j.hoofdselectie.items.some((i: any) => i.ai === BRAND_AI));
});
await t("data.json: kant-en-klare data-vooraf (klaar=) wordt gecorrigeerd met nieuwe ETag", async () => {
  const fout = JSON.stringify({ ...data, hoofdselectie: { items: [item], tekort: 0 } });
  const tag = `W/"${"b".repeat(40)}"`;
  const r = await vraagData({ "data-vooraf": `${dagIso}\n${tag} klaar=${Date.now() + 600e3} rubriek=2\n${fout}` });
  const body = await r.text();
  assert.ok(!FOUT.test(body)); assert.ok(body.includes(BRAND_AI));
  assert.notEqual(r.headers.get("ETag"), tag);
  assert.equal(r.headers.get("ETag"), await etag(body));
});
await t("data.json: data-vooraf zonder klaar= (oud formaat) wordt gecorrigeerd", async () => {
  const body = await (await vraagData({ "data-vooraf": dagTekst(JSON.stringify(data)) })).text();
  assert.ok(!FOUT.test(body)); assert.ok(body.includes(BRAND_AI));
});
await t("SSR /bericht/: pagina en metadata bevatten de gecorrigeerde tekst", async () => {
  const sjabloon = "<!doctype html><html lang=\"nl\"><head><title>x</title><meta name=\"description\" content=\"\"></head><body><div id=\"root\"></div><noscript></noscript></body></html>";
  const r = await berichtGet({ request: new Request(`https://nieuwsinkort.nl${artikelPad(item as any, dagIso)}`), env: { ASSETS: { fetch: async () => new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) }, NIEUWS: { get: async (k: string) => (k === "uur" ? data : null) } }, waitUntil: () => {} } as any);
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.ok(!FOUT.test(html)); assert.ok(html.includes("niet-spoedeisende")); assert.ok(html.includes("altijd 112"));
  const meta = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
  assert.equal(meta, BRAND_AI);
  assert.ok(ALLES_GOED(meta));
});
await t("lokale kopieën: bewaard en offline worden bij het lezen gecorrigeerd", () => {
  const opslag: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => opslag[k] ?? null, setItem: (k: string, v: string) => { opslag[k] = v; }, removeItem: (k: string) => { delete opslag[k]; } };
  try {
    const b = leesBewaard({ getItem: () => JSON.stringify([{ item, dag: dagIso }]) });
    assert.equal(b.length, 1); assert.ok(ALLES_GOED(b[0].item.ai) && ALLES_GOED(b[0].item.samenvatting));
    bewaarOffline(data, Date.now() - 1000);
    const o: any = leesOffline();
    assert.ok(!FOUT.test(JSON.stringify(o.data))); assert.ok(ALLES_GOED(o.data.dag_samenvatting));
  } finally { delete (globalThis as any).localStorage; }
  assert.ok(BEWAARD_SLEUTEL);
});

// ---- 2: geen letterlijke uittreksels
const OUD = { uitleg: ["AI-uitleg blijft."], perBron: [{ site: "NOS", href: "https://nos.nl/1", punten: ["Een punt."] }], uittreksel: [{ site: "NOS", href: "https://nos.nl/1", alineas: ["LETTERLIJKE UITGEVERSTEKST."] }] };
const alleenOud = { uittreksel: OUD.uittreksel };
await t("herstelMeer strip uittreksel en laat AI-uitleg intact", () => {
  const m: any = herstelMeer(OUD as any);
  assert.ok(!("uittreksel" in m)); assert.deepEqual(m.uitleg, OUD.uitleg); assert.deepEqual(m.perBron, OUD.perBron);
});
await t("/meer: oude KV-entry met uittreksel + uitleg geeft alleen uitleg", async () => {
  const r = await meerGet({ request: new Request("https://nieuwsinkort.nl/meer?k=a"), env: { NIEUWS: { get: async () => ({ items: { a: OUD } }) } } } as any);
  const tekst = await r.text();
  assert.equal(r.status, 200); assert.ok(!tekst.includes("LETTERLIJKE") && !tekst.includes("uittreksel")); assert.ok(tekst.includes("AI-uitleg blijft."));
});
await t("/meer: entry met alleen uittreksel geeft 404", async () => {
  const r = await meerGet({ request: new Request("https://nieuwsinkort.nl/meer?k=b"), env: { NIEUWS: { get: async () => ({ items: { b: alleenOud } }) } } } as any);
  assert.equal(r.status, 404); assert.ok(!(await r.text()).includes("LETTERLIJKE"));
});
await t("frontend: oud antwoord met uittreksel wordt gestript of is 'geen verdieping'", async () => {
  const echt = globalThis.fetch;
  try {
    globalThis.fetch = (async (u: any) => new Response(JSON.stringify(String(u).includes("k=c1") ? OUD : alleenOud))) as typeof fetch;
    const m: any = await prefetchMeer({ ...item, meer: "c1" });
    assert.ok(!JSON.stringify(m).includes("LETTERLIJKE")); assert.deepEqual(m.uitleg, OUD.uitleg);
    assert.equal(await prefetchMeer({ ...item, meer: "c2" }), null);
  } finally { globalThis.fetch = echt; }
});
await t("uitgebreid: uittreksel wordt nooit tekst onder Uitgebreid", () => {
  const i: any = { geverifieerd: true, cat: "nl", kop: "Kop", ai: "", samenvatting: "", punten: [], tijd: "1", bronnen: [] };
  assert.ok(!JSON.stringify([uitgebreidAlineas(i, alleenOud as any), uitgebreidOntdubbeld(i, alleenOud as any)]).includes("LETTERLIJKE"));
});
await t("worker leesVerder: zonder AI-uitleg wordt geen uittreksel opgeslagen", async () => {
  const href = "https://www.voorbeeld.nl/nieuws/1";
  const tekst = "Een lange alinea van de uitgever. ".repeat(20);
  const it: any = { geverifieerd: true, kop: "Kop", ai: "a", samenvatting: "b", bronnen: [{ site: "V", href }], tijd: "10:00" };
  const st: any = { art: { [normLink(href)]: [tekst] }, diep: {}, artJ: {} };
  const c: any = {
    A: { iso: dagIso }, BUDGET: 9000, aiFoutAf: async () => {}, cfStand: async () => {}, interval: 15, items: [it], statItems: [], leesVid: async () => 0, model: "m", modelsUsed: new Set(), now: Date.now(), runsLeft: 1, since: 0, st,
    tier: () => 2, usage: { neurons: 0, llm: {} }, used: () => 0, verwerkYt: () => {}, voegYtToe: () => {}, env: { FETCHER: { idFromName: () => "x", get: () => ({ fetch: async () => Response.json([]) }) }, FETCHER_: null }, ytControles: true,
  };
  await leesVerder(c);
  assert.ok(!JSON.stringify(c.meer).includes("uitgever"), "geen brontekst in meer");
  assert.equal(Object.keys(c.meer).length, 0);
  assert.equal(it.meer, undefined);
});

// Rework 1: oude edge-cache-antwoorden (van vóór de deploy, onder de oude sleutels) mogen na deploy nooit meer worden teruggegeven.
const oudeCache = new Map<string, Response>();
(globalThis as any).caches = { default: { match: async (r: Request) => oudeCache.get(r.url)?.clone(), put: async (r: Request, res: Response) => { oudeCache.set(r.url, res.clone()); } } };
const oud = (url: string, body: string, h: Record<string, string> = {}) => oudeCache.set(url, new Response(body, { headers: { "Cache-Control": "public, max-age=600", ...h } }));
const ASSETS = { fetch: async (r: any) => String(r?.url ?? r).endsWith("/data.json") ? Response.json({ items: [], filmpjes: [], gegenereerd: "2020-01-01T00:00:00Z" }) : new Response("<!doctype html><html><body><noscript>x</noscript></body></html>", { headers: { "content-type": "text/html" } }) };
await t("oude edge-hit /meer (ook met If-None-Match) met uittreksel wordt niet meer geserveerd", async () => {
  const tag = `W/"oud"`;
  oud("https://nieuwsinkort.nl/meer?k=abc", JSON.stringify({ uittreksel: "LETTERLIJK UITTREKSEL", uitleg: ["x."] }), { ETag: tag });
  const kv = { get: async () => ({ items: { abc: { uitleg: ["Eigen uitleg."], uittreksel: "LETTERLIJK UITTREKSEL" } } }) };
  for (const kop of [{} as Record<string, string>, { "If-None-Match": tag }]) {
    const r = await meerGet({ request: new Request("https://nieuwsinkort.nl/meer?k=abc", { headers: kop }), env: { NIEUWS: kv }, waitUntil: () => {} } as any);
    assert.equal(r.status, 200); const b = await r.text();
    assert.ok(!b.includes("LETTERLIJK") && b.includes("Eigen uitleg"));
  }
});
await t("oude edge-hit /data.json (v. voor de deploy) met foute brandweertekst wordt niet geserveerd", async () => {
  const nu2 = Date.now(), dag = new Date(nu2).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
  for (const v of ["live", "statisch"]) for (const zv of ["", "-zv"]) oud(`https://nieuwsinkort.nl/data.json?_ec=${v}-${dag}${zv}`, JSON.stringify({ ...data, hoofdselectie: { items: [item], tekort: 0 } }), { "X-Edge-Tot": String(nu2 + 600e3), "X-Edge-Hard": String(nu2 + 900e3), "X-Edge-Cc": "public, max-age=0, s-maxage=120" });
  const r = await dataGet({ request: new Request("https://nieuwsinkort.nl/data.json"), env: { ASSETS, NIEUWS: { get: async (k: string) => (k === "uur" ? data : null) } }, waitUntil: () => {} } as any);
  assert.ok(!FOUT.test(await r.text()));
});
await t("oude edge-hits van / , /vandaag en /bericht/* onder de oude sleutels worden genegeerd", async () => {
  oud("https://nieuwsinkort.nl/", "OUDE-HTML in plaats van 112");
  oud("https://nieuwsinkort.nl/vandaag", "OUDE-HTML in plaats van 112");
  const bPad = artikelPad(item as any, dagIso);
  oud(`https://nieuwsinkort.nl${bPad}?versie=3`, "OUDE-HTML in plaats van 112");
  oud(`https://nieuwsinkort.nl${bPad}?versie=2812`, "OUDE-HTML in plaats van 112");
  oud(`https://nieuwsinkort.nl${bPad}`, "OUDE-HTML in plaats van 112");
  const env = { ASSETS, NIEUWS: { get: async (k: string) => (k === "uur" ? data : null) } };
  for (const [naam, f, pad] of [["index", indexGet, "/"], ["vandaag", vandaagGet, "/vandaag"], ["bericht", berichtGet, bPad]] as const) {
    const sjabloon = '<!doctype html><html lang="nl"><head><title>x</title><meta name="description" content=""></head><body><div id="root"></div><noscript></noscript></body></html>';
    const e = naam === "bericht" ? { ...env, ASSETS: { fetch: async (q: any) => String(q?.url ?? q).endsWith("/data.json") ? ASSETS.fetch(q) : new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) } } : env;
    const r = await (f as any)({ request: new Request("https://nieuwsinkort.nl" + pad), env: e, waitUntil: () => {}, params: { pad: pad.split("/").slice(2) } });
    const b = await r.text();
    assert.ok(!b.includes("OUDE-HTML"), naam);
    if (naam === "bericht") { assert.equal(r.status, 200); assert.ok(!FOUT.test(b)); assert.ok(b.includes("altijd 112")); }
  }
});
await t("dagsamenvatting uit echte live-data: zinscheiding blijft behouden", () => {
  const live = { dag_samenvatting: fx.dag_samenvatting_live };
  const uit = corrigeerData(live).dag_samenvatting as string;
  assert.ok(!FOUT.test(uit)); assert.ok(uit.includes("scheepswerf. In Haarlem"), uit); assert.ok(!uit.includes("scheepswerf.In"));
  assert.ok(uit.includes("112. Apple"), uit);
});
await t("frontend: laadData corrigeert binnenkomende /data.json (oude browser-/edgecache)", async () => {
  const r = await laadData(null, (async () => Response.json({ ...data, hoofdselectie: { items: [item], tekort: 0 } })) as any);
  assert.ok(!FOUT.test(JSON.stringify(r))); assert.equal(r.items[0].ai, BRAND_AI);
});
console.log(`${n} tests ok`);
