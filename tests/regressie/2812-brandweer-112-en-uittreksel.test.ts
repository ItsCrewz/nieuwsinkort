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
import { etag } from "../../src/dagdata";
import { artikelPad } from "../../src/artikelid";
import { uitgebreidAlineas, uitgebreidOntdubbeld } from "../../src/uitgebreid";
import { normLink } from "../../worker/src/cluster";
import { leesVerder } from "../../worker/src/run-uitleg";

const fx = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8"));
const nu = Date.now();
const item = { ...fx.item, t: nu - 60e3, tijd: "10:15", uur: true };
const dagIso = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dagIso, dag_samenvatting: fx.dag_samenvatting, tab_samenvatting: { haarlem: "Brandweer vraagt 0900-0904 te bellen in plaats van 112." }, items: [item], filmpjes: [], dumpert: [] };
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
  const ander = { kop: "x", ai: "Bel 112.", bronnen: [{ site: "NOS", href: "https://nos.nl/1" }] };
  assert.equal(corrigeerItem(ander), ander);
  const schoon = { items: [ander], dag_samenvatting: "Rustige dag." };
  assert.equal(corrigeerData(schoon), schoon);
});

const dagTekst = (body: string, tag = "W/\"" + "a".repeat(40) + "\"") => `${dagIso}\n${tag}\n${body}`;
const vraagData = (nieuweKv: Record<string, any>) => dataGet({ request: new Request("https://nieuwsinkort.nl/data.json?_=" + Math.random()), env: { ASSETS: { fetch: async () => Response.json({ items: [], filmpjes: [], dumpert: [], gegenereerd: "2020-01-01T00:00:00Z" }) }, NIEUWS: { get: async (k: string) => nieuweKv[k] ?? null } }, waitUntil: () => {} });
await t("data.json: bestaande uur-data in KV wordt direct gecorrigeerd", async () => {
  const body = await (await vraagData({ uur: data })).text();
  assert.ok(!FOUT.test(body)); assert.ok(body.includes(BRAND_AI));
  const j = JSON.parse(body);
  assert.ok(j.hoofdselectie.items.some((i: any) => i.ai === BRAND_AI));
  assert.ok(ALLES_GOED(j.dag_samenvatting));
});
await t("data.json: kant-en-klare data-vooraf (klaar=) wordt gecorrigeerd met nieuwe ETag", async () => {
  const fout = JSON.stringify({ ...data, hoofdselectie: { items: [item], tekort: 0 } });
  const tag = `W/"${"b".repeat(40)}"`;
  const r = await vraagData({ "data-vooraf": `${dagIso}\n${tag} klaar=${Date.now() + 600e3}\n${fout}` });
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
  const i: any = { cat: "nl", kop: "Kop", ai: "", samenvatting: "", punten: [], tijd: "1", bronnen: [] };
  assert.ok(!JSON.stringify([uitgebreidAlineas(i, alleenOud as any), uitgebreidOntdubbeld(i, alleenOud as any)]).includes("LETTERLIJKE"));
});
await t("worker leesVerder: zonder AI-uitleg wordt geen uittreksel opgeslagen", async () => {
  const href = "https://www.voorbeeld.nl/nieuws/1";
  const tekst = "Een lange alinea van de uitgever. ".repeat(20);
  const it: any = { kop: "Kop", ai: "a", samenvatting: "b", bronnen: [{ site: "V", href }], tijd: "10:00" };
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
console.log(`${n} tests ok`);
