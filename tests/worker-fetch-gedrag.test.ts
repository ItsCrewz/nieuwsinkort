// #565 punt 21: legt per uitgaande fetch van de Worker de headers, methode, redirect-modus en timeout vast (gedrag vóór en ná de
// `haal()`-helper moet gelijk blijven). Alleen fetch-mocks; AbortSignal.timeout wordt vervangen om de waarde te kunnen lezen (geen klok).
import assert from "node:assert/strict";
import { Runner } from "../worker/src/index";
import { get, igGet, runArt, runArtJ, runJob, runOg } from "../worker/src/ophalen";
import { voorbereiden } from "../worker/src/run-voorbereiden";
import { vooraf } from "../worker/src/vooraf";
import { xFx, xSyndication } from "../worker/src/x";
import { BR_UA, BR_UA_X, IG_UA, UA, UA_VOORAF } from "../worker/src/ua";
import { nepWachttijd } from "./hulp/nepwachttijd";
// De vaste retry-pauze van 1,5 s is nagebootst (de retry zelf loopt echt); bovenaan de test wordt gecontroleerd dat hij gevraagd is.
const pauze = nepWachttijd(1500);

type Opname = { url: string; method: string; headers: Record<string, string>; timeout: number | null; redirect: string | null; body: string | null };
const opnames: Opname[] = [];
let antwoord: (url: string) => Response = () => new Response("", { headers: { "content-type": "text/html" } });
const oudeFetch = globalThis.fetch, oudeTimeout = AbortSignal.timeout, oudeNow = Date.now;
const NU = Date.parse("2026-10-30T12:00:00Z");
AbortSignal.timeout = (ms: number) => { const c = new AbortController(); (c.signal as any).ms = ms; return c.signal; };
globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
  const url = String(input);
  opnames.push({ url, method: init.method || "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), timeout: (init.signal as any)?.ms ?? null, redirect: init.redirect ?? null, body: (init.body as string) ?? null });
  return antwoord(url);
}) as typeof fetch;
Date.now = () => NU;

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { opnames.length = 0; antwoord = () => new Response("", { headers: { "content-type": "text/html" } }); await fn(); n++; console.log("✓", naam); };
const slik = async (p: Promise<unknown>) => { try { await p; } catch { /* alleen de uitgaande aanroep telt */ } };
const lang = "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5";
const taal = "nl-NL,nl;q=0.9,en;q=0.8";
const kv = { get: async () => null, put: async () => {}, delete: async () => {} };

try {
  await t("get(): standaard UA, brede Accept, 15 s, redirect follow", async () => {
    await get("https://nieuws.nl/rss");
    assert.deepEqual(opnames, [{ url: "https://nieuws.nl/rss", method: "GET", headers: { "user-agent": UA, accept: lang, "accept-language": taal }, timeout: 15000, redirect: "follow", body: null }]);
  });
  await t("get(): lege UA blijft leeg; weggelaten UA krijgt de standaard", async () => {
    await get("https://nieuws.nl/rss", 15000, "");
    await get("https://nieuws.nl/rss");
    assert.deepEqual(opnames.map((o) => o.headers["user-agent"]), ["", UA]);
  });
  await t("get(): SRU vraagt alleen XML; ORI-zoekpad krijgt query; eigen timeout, UA en extra headers (extra wint)", async () => {
    await get("https://zoek.officielebekendmakingen.nl/sru?query=x", 20000, BR_UA, { Referer: "https://a.nl/" });
    await get("https://id.openraadsinformatie.nl/api/_search", 15000, UA, { Accept: "application/json" });
    assert.deepEqual(opnames.map((o) => [o.url, o.headers, o.timeout, o.redirect]), [
      ["https://zoek.officielebekendmakingen.nl/sru?query=x", { "user-agent": BR_UA, accept: "application/xml, text/xml", "accept-language": taal, referer: "https://a.nl/" }, 20000, "follow"],
      ["https://id.openraadsinformatie.nl/api/_search?size=50&sort=start_date:desc&_source=name,start_date,last_discussed_at,date_modified,@type", { "user-agent": UA, accept: "application/json", "accept-language": taal }, 15000, "follow"],
    ]);
  });
  await t("igGet(): iPhone-UA, Accept text/html, nl-NL, 15 s, geen redirect-optie", async () => {
    await igGet("https://www.instagram.com/x/embed/");
    assert.deepEqual(opnames, [{ url: "https://www.instagram.com/x/embed/", method: "GET", headers: { "user-agent": IG_UA, accept: "text/html", "accept-language": "nl-NL,nl;q=0.9" }, timeout: 15000, redirect: null, body: null }]);
  });
  await t("runOg (externeFetch): UA + text/html, 8 s, redirect manual", async () => {
    await runOg({ url: "https://nieuws.nl/a", kind: "og" } as any, NU);
    assert.deepEqual(opnames, [{ url: "https://nieuws.nl/a", method: "GET", headers: { "user-agent": UA, accept: "text/html" }, timeout: 8000, redirect: "manual", body: null }]);
  });
  await t("runArt (externeFetch): browser-UA, Accept en taal, 10 s, redirect manual", async () => {
    await runArt({ url: "https://nieuws.nl/b", kind: "art" } as any, NU);
    assert.deepEqual(opnames, [{ url: "https://nieuws.nl/b", method: "GET", headers: { "user-agent": BR_UA, accept: "text/html,application/xhtml+xml", "accept-language": taal }, timeout: 10000, redirect: "manual", body: null }]);
  });
  await t("externeFetch: redirect wordt per hop opnieuw gecontroleerd en krijgt dezelfde init", async () => {
    antwoord = (url) => url.endsWith("/a") ? new Response(null, { status: 302, headers: { location: "/b" } }) : new Response("<html></html>", { headers: { "content-type": "text/html" } });
    await runOg({ url: "https://nieuws.nl/a", kind: "og" } as any, NU);
    assert.deepEqual(opnames.map((o) => [o.url, o.headers["user-agent"], o.timeout, o.redirect]), [["https://nieuws.nl/a", UA, 8000, "manual"], ["https://nieuws.nl/b", UA, 8000, "manual"]]);
  });
  await t("runArtJ (Jina): geen UA, Accept text/plain, markdown, X-Timeout 15, 25 s, geen redirect-optie", async () => {
    await runArtJ({ url: "https://nieuws.nl/c", kind: "artj" } as any, NU);
    assert.deepEqual(opnames, [{ url: "https://r.jina.ai/https://nieuws.nl/c", method: "GET", headers: { accept: "text/plain", "x-return-format": "markdown", "x-timeout": "15" }, timeout: 25000, redirect: null, body: null }]);
  });
  await t("ytembed/ytoembed: alleen Referer (geen UA), 5 s, redirect manual; consent geeft tweede aanroep met Cookie", async () => {
    await runJob({ url: "https://www.youtube.com/embed/dQw4w9WgXcQ", kind: "ytoembed" } as any, 0);
    const basis = { method: "GET", timeout: 5000, redirect: "manual", body: null };
    assert.deepEqual(opnames, [{ url: "https://www.youtube.com/embed/dQw4w9WgXcQ", ...basis, headers: { referer: "https://nieuwsinkort.nl/" } }]);
    opnames.length = 0;
    let i = 0;
    antwoord = () => new Response(i++ === 0 ? "<title>Voordat je verdergaat consent</title>" : "<html></html>", { headers: { "content-type": "text/html" } });
    await runJob({ url: "https://www.youtube.com/embed/dQw4w9WgXcQ", kind: "ytembed" } as any, 0);
    assert.deepEqual(opnames.map((o) => [o.headers, o.timeout, o.redirect]), [
      [{ referer: "https://nieuwsinkort.nl/" }, 5000, "manual"],
      [{ referer: "https://nieuwsinkort.nl/", cookie: "CONSENT=YES+; SOCS=CAI" }, 5000, "manual"],
    ]);
  });
  await t("runJob feed: 1x opnieuw na netwerkfout met 20 s; 403 -> browser-UA met hostHeaders", async () => {
    let i = 0;
    antwoord = () => { if (i++ === 0) throw new Error("netwerk"); return new Response("<rss/>"); };
    await runJob({ url: "https://nieuws.nl/rss", kind: "feed" } as any, 0);
    assert.deepEqual(opnames.map((o) => [o.headers["user-agent"], o.timeout]), [[UA, 15000], [UA, 20000]]);
    opnames.length = 0;
    antwoord = (url) => url.includes("bleepingcomputer") && opnames.length === 1 ? new Response("", { status: 403 }) : new Response("<rss/>");
    await runJob({ url: "https://www.bleepingcomputer.com/feed/", kind: "feed" } as any, 0);
    assert.equal(opnames.length, 2);
    assert.deepEqual(opnames[1].headers, { "user-agent": BR_UA, accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5", "accept-language": taal, referer: "https://www.bleepingcomputer.com/" });
    assert.equal(opnames[1].timeout, 15000);
  });
  await t("X: fxtwitter met UA en 12 s; syndication met X-browser-UA, text/html en 12 s", async () => {
    antwoord = () => new Response("", { status: 500 });
    await slik(xFx("jan"));
    await slik(xSyndication("jan"));
    assert.deepEqual(opnames, [
      { url: "https://api.fxtwitter.com/2/profile/jan/statuses", method: "GET", headers: { "user-agent": UA }, timeout: 12000, redirect: null, body: null },
      { url: "https://syndication.twitter.com/srv/timeline-profile/screen-name/jan", method: "GET", headers: { "user-agent": BR_UA_X, accept: "text/html" }, timeout: 12000, redirect: null, body: null },
    ]);
  });
  await t("vooraf: data.json zonder headers (15 s); samenvatting-POST met JSON-header, UA_VOORAF, body en 90 s", async () => {
    antwoord = (url) => url.includes("/data.json") ? Response.json({ filmpjes: [{ titel: "T", href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", embed: "https://www.youtube.com/embed/dQw4w9WgXcQ" }] }) : Response.json({ ok: false, code: "bezig" });
    await vooraf({ NIEUWS: kv, SITE: "https://site.test" } as any, 500, null);
    assert.equal(opnames.length, 2);
    assert.deepEqual(opnames[0], { url: `https://site.test/data.json?vooraf=${NU}`, method: "GET", headers: {}, timeout: 15000, redirect: null, body: null });
    assert.equal(opnames[1].url, "https://site.test/samenvatting");
    assert.deepEqual([opnames[1].method, opnames[1].headers, opnames[1].timeout, opnames[1].redirect], ["POST", { "content-type": "application/json", "user-agent": UA_VOORAF }, 90000, null]);
    assert.match(String(opnames[1].body), /"pre":true/);
  });
  await t("voorbereiden: bronnen.json en statische data.json met UA en 15 s", async () => {
    const stuk = async () => { throw new Error("stop na de fetches"); };
    const c: any = { tel: { kv, opslag: { get: stuk, put: stuk } }, runner: { env: { SITE: "https://site.test/", NIEUWS: kv } } };
    await slik(voorbereiden(c));
    assert.deepEqual(opnames.map((o) => [o.url, o.headers, o.timeout, o.redirect]), [
      [`https://site.test/bronnen.json?t=${NU}`, { "user-agent": UA }, 15000, null],
      [`https://site.test/data.json?statisch=1&t=${NU}`, { "user-agent": UA }, 15000, null],
    ]);
  });
  await t("Runner-alarm: statische data.json (na vooraf) met alleen UA en zonder timeout", async () => {
    antwoord = (url) => url.includes("vooraf=") ? Response.json({}) : new Response("", { status: 503 });
    const opslag = new Map<string, unknown>();
    const ctx: any = { storage: { get: async (k: string) => opslag.get(k), put: async (k: string, v: unknown) => { opslag.set(k, v); }, delete: async () => {}, setAlarm: async () => {}, getAlarm: async () => null }, blockConcurrencyWhile: async (fn: () => Promise<unknown>) => fn() };
    await slik(new Runner(ctx, { NIEUWS: kv, SITE: "https://site.test/" } as any).alarm());
    assert.deepEqual(opnames.map((o) => [o.url, o.headers, o.timeout, o.redirect]), [
      [`https://site.test//data.json?vooraf=${NU}`, {}, 15000, null], // vooraf() knipt de slash niet af (bestaand gedrag)
      ["https://site.test/data.json?statisch=1", { "user-agent": UA }, null, null],
    ]);
  });
} finally {
  globalThis.fetch = oudeFetch;
  AbortSignal.timeout = oudeTimeout;
  Date.now = oudeNow;
}
console.log(`\n${n} Worker-fetchgedrag-tests geslaagd`);
pauze.herstel();
assert.ok(pauze.gevraagd.length > 0 && pauze.gevraagd.every((ms) => ms === 1500), "de retry-pauze van 1500 ms is gevraagd");
