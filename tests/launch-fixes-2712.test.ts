// Launch-fixes (#2712): edgecache /data.json, HEAD, dumpert-proxy, basisheaders, nette 404, /meer-404-cache, verouderde terugval, bearer.
import assert from "node:assert/strict";
import { onRequestGet, onRequestHead, berekenBody, etag } from "../functions/data.json";
import { onRequestGet as meerGet, onRequestHead as meerHead } from "../functions/meer";
import { onRequestGet as sitemapGet, onRequestHead as sitemapHead } from "../functions/sitemap.xml";
import { onRequest as dumpert, hotlink } from "../functions/media/dumpert/[[path]]";
import { metBasisHeaders } from "../functions/_middleware";
import { onRequestGet as bericht } from "../functions/bericht/[[pad]]";
import { bearerGeldig } from "../src/bearer";
import { dataVerouderd, isTerugval, laadData } from "../src/vroeg";

const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); console.log("✓", naam); };
const dag = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });

// ---- Cache API-mock
const winkel = new Map<string, Response>();
let puts = 0;
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: { match: async (r: Request) => winkel.get(r.url)?.clone(), put: async (r: Request, res: Response) => { puts++; winkel.set(r.url, res); } } } });

const nu = new Date().toISOString();
const S = { gegenereerd: nu, items: [], filmpjes: [], dumpert: [] };
const body = await berekenBody(S, S, null);
const tag = await etag(body);
let kvLezingen = 0;
const env = { ASSETS: { fetch: async () => Response.json(S) }, NIEUWS: { get: async (key: string) => { kvLezingen++; await new Promise((r) => setTimeout(r, 5)); if (key === "data-vooraf") return `${dag}\n${tag}\n${body}`; return null; } } };
const vraag = (pad = "/data.json", h: Record<string, string> = {}, e: any = env) => onRequestGet({ request: new Request(`https://nieuwsinkort.nl${pad}`, { headers: h }), env: e, waitUntil: () => {} });

await t("C1: gelijktijdige missers delen één berekening; daarna uit de edgecache zonder KV", async () => {
  const rs = await Promise.all(Array.from({ length: 10 }, () => vraag()));
  assert.ok(rs.every((r) => r.status === 200 && r.headers.get("etag") === tag));
  assert.equal(kvLezingen, 1, "één KV-lezing voor 10 gelijktijdige verzoeken");
  const voor = kvLezingen;
  for (let i = 0; i < 20; i++) assert.equal(await (await vraag(`/data.json?cb=${Math.random()}`)).text(), body, "willekeurige query deelt de cachesleutel");
  assert.equal(kvLezingen, voor, "geen KV-lezing bij een cachetreffer");
  assert.equal(puts, 1);
});
await t("C1: If-None-Match geeft 304 uit de cache, headers blijven", async () => {
  const r = await vraag("/data.json", { "If-None-Match": tag });
  assert.equal(r.status, 304); assert.equal(await r.text(), ""); assert.equal(r.headers.get("etag"), tag);
  assert.match(r.headers.get("cache-control") || "", /s-maxage=\d+/);
  assert.equal(kvLezingen, 1);
});
await t("C1: statisch is een aparte sleutel; een 503 wordt niet gecachet", async () => {
  winkel.clear(); puts = 0;
  const stuk = { ASSETS: { fetch: async () => new Response("nee", { status: 500 }) }, NIEUWS: { get: async () => null } };
  const err = console.error; console.error = () => {};
  try { const r = await vraag("/data.json", {}, stuk); assert.equal(r.status, 503); } finally { console.error = err; }
  assert.equal(puts, 0);
  assert.equal(winkel.size, 0);
  await vraag("/data.json?statisch=1"); await vraag("/data.json");
  assert.equal(puts, 2);
});
await t("H4: HEAD geeft dezelfde status en headers zonder body", async () => {
  const g = await vraag();
  const h = await onRequestHead({ request: new Request("https://nieuwsinkort.nl/data.json", { method: "HEAD" }), env, waitUntil: () => {} });
  assert.equal(h.status, g.status); assert.equal(h.headers.get("etag"), g.headers.get("etag")); assert.equal(h.headers.get("cache-control"), g.headers.get("cache-control"));
  assert.equal(await h.text(), "");
  const mh = await meerHead({ request: new Request("https://nieuwsinkort.nl/meer?k=x", { method: "HEAD" }), env: {} });
  assert.equal(mh.status, 400); assert.equal(await mh.text(), "");
  assert.equal(typeof sitemapHead, "function"); assert.equal(typeof sitemapGet, "function");
});

await t("H2: /meer-404 krijgt een korte s-maxage en wordt uit de edgecache bediend", async () => {
  winkel.clear();
  let lezingen = 0;
  const kv = { get: async () => { lezingen++; return { items: { a: { uitleg: ["Tekst."] } } }; } };
  const req = (k: string) => ({ request: new Request(`https://nieuwsinkort.nl/meer?k=${k}`), env: { NIEUWS: kv }, waitUntil: () => {} });
  const r1 = await meerGet(req("ontbreekt")); assert.equal(r1.status, 404); assert.match(r1.headers.get("cache-control") || "", /s-maxage=30/);
  const r2 = await meerGet(req("ontbreekt")); assert.equal(r2.status, 404);
  assert.equal(lezingen, 1, "tweede 404 uit edgecache");
  const ok = await meerGet(req("a")); assert.equal(ok.status, 200);
});

await t("M1: dumpert-proxy weigert hotlinks, vreemde redirects, verkeerde typen en te grote bestanden", async () => {
  const echt = globalThis.fetch;
  const pad = "dmp/media/video/ab12-cd/480/seg-1.ts";
  const vr = (h: Record<string, string> = {}) => dumpert({ request: new Request("https://nieuwsinkort.nl/media/dumpert/x", { headers: h }), params: { path: pad } });
  try {
    globalThis.fetch = (async () => new Response("bytes", { headers: { "content-type": "video/mp2t" } })) as any;
    assert.equal((await vr()).status, 200);
    assert.equal((await vr({ Referer: "https://nieuwsinkort.nl/" })).status, 200);
    assert.equal((await vr({ Referer: "https://evil.example/pagina" })).status, 403);
    assert.equal((await vr({ Origin: "https://evil.example" })).status, 403);
    assert.equal((await vr({ "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.equal(hotlink(new Request("https://nieuwsinkort.nl/media/dumpert/x", { headers: { Origin: "null" } })), false);
    const ok = await vr({ Origin: "https://nieuwsinkort.nl" });
    assert.equal(ok.headers.get("access-control-allow-origin"), "https://nieuwsinkort.nl");
    globalThis.fetch = (async () => new Response(null, { status: 302, headers: { Location: "https://evil.example/x.ts" } })) as any;
    assert.equal((await vr()).status, 502);
    let hops = 0;
    globalThis.fetch = (async () => { hops++; return hops === 1 ? new Response(null, { status: 302, headers: { Location: "https://media.dumpert.nl/ander/pad.ts" } }) : new Response("ok", { headers: { "content-type": "video/mp2t" } }); }) as any;
    assert.equal((await vr()).status, 200); assert.equal(hops, 2);
    globalThis.fetch = (async () => new Response("<html>", { headers: { "content-type": "text/html" } })) as any;
    assert.equal((await vr()).status, 502);
    globalThis.fetch = (async () => new Response("x", { headers: { "content-type": "video/mp2t", "content-length": String(400 << 20) } })) as any;
    assert.equal((await vr()).status, 502);
    // gestreamd: Content-Length ontbreekt, de stroom wordt afgebroken boven de limiet (speellijst 1 MB)
    globalThis.fetch = (async () => new Response(new Uint8Array(2 << 20), { headers: { "content-type": "application/vnd.apple.mpegurl" } })) as any;
    const lijst = await dumpert({ request: new Request("https://nieuwsinkort.nl/media/dumpert/x"), params: { path: "dmp/media/video/ab12-cd/480/index.m3u8" } });
    assert.equal(lijst.status, 200);
    await assert.rejects(lijst.arrayBuffer());
    globalThis.fetch = (async () => { throw new Error("time-out"); }) as any;
    assert.equal((await vr()).status, 502);
  } finally { globalThis.fetch = echt; }
});

await t("M5: basisheaders aanvullen zonder bestaande (strengere) headers te overschrijven en zonder te bufferen", async () => {
  const csp = "default-src 'none'; sandbox";
  const r = metBasisHeaders(new Response("x", { headers: { "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff" } }));
  assert.equal(r.headers.get("content-security-policy"), csp);
  assert.equal(r.headers.get("strict-transport-security"), "max-age=604800");
  assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  const eigen = new Response("x", { headers: { "Strict-Transport-Security": "max-age=1", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
  assert.equal(metBasisHeaders(eigen), eigen, "niets te doen: hetzelfde object");
  const stroom = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("a")); } });
  const s = metBasisHeaders(new Response(stroom));
  assert.equal(s.body, stroom, "body wordt doorgegeven, niet gebufferd");
});

await t("M4: nette HTML-404 op /bericht/* en redirect voor verlopen korte url's", async () => {
  const e: any = { ASSETS: { fetch: async () => new Response("") }, NIEUWS: { get: async () => null } };
  const bezoek = (p: string) => bericht({ request: new Request(`https://nieuwsinkort.nl${p}`), env: e, waitUntil: () => {} });
  const r = await bezoek("/bericht/invalid");
  assert.equal(r.status, 404); assert.match(r.headers.get("content-type") || "", /text\/html/);
  const h = await r.text(); assert.match(h, /<a href="\/">/); assert.match(h, /<title>[^<]+<\/title>/);
  for (const p of ["/bericht/2025-01-01/oud", "/bericht/2025-01-01", "/bericht/2025-01-01/"]) {
    const o = await bezoek(p); assert.equal(o.status, 301, p); assert.equal(o.headers.get("location"), "/");
  }
  assert.equal((await bezoek("/bericht/2099-01-01/x")).status, 404, "toekomst blijft 404");
  assert.equal((await bezoek("/bericht/2025-13-45/x")).status, 404, "onmogelijke datum blijft 404");
});

await t("C2: verouderde terugval herkennen", async () => {
  const nuMs = Date.parse("2026-12-27T12:00:00Z");
  assert.equal(dataVerouderd({ gegenereerd: "2026-12-27T08:00:00Z" }, nuMs), false);
  assert.equal(dataVerouderd({ gegenereerd: "2026-10-28T08:00:00Z" }, nuMs), true);
  assert.equal(dataVerouderd({ gegenereerd: "2026-12-26T20:00:00Z" }, nuMs), true, "gisteren na 06:00 is oud");
  assert.equal(dataVerouderd({ gegenereerd: "2026-12-26T20:00:00Z" }, Date.parse("2026-12-27T02:00:00Z")), false, "gisteren vóór 06:00 telt nog");
  assert.equal(dataVerouderd({}, nuMs), true); assert.equal(dataVerouderd(null, nuMs), true);
  const statisch = await laadData(null, (async (p: any) => String(p).includes("statisch") ? Response.json({ gegenereerd: "2026-10-28T08:00:00Z", items: [] }) : new Response("x", { status: 503 })) as any);
  assert.equal(isTerugval(statisch), true);
  const live = await laadData(null, (async () => Response.json({ items: [] })) as any);
  assert.equal(isTerugval(live), false);
});

await t("L1: een time-out breekt de eigen fetch af", async () => {
  let signaal: AbortSignal | undefined;
  await assert.rejects(laadData(null, ((_p: any, o: RequestInit) => { signaal = o.signal as AbortSignal; return new Promise(() => {}); }) as any, 5), /Laadtijd/);
  assert.equal(signaal?.aborted, true);
});

await t("M3: bearer-controle", async () => {
  const r = (a?: string) => new Request("https://x.test", { headers: a ? { Authorization: a } : {} });
  assert.equal(await bearerGeldig(r("Bearer abc"), "abc"), true);
  assert.equal(await bearerGeldig(r("Bearer abd"), "abc"), false);
  assert.equal(await bearerGeldig(r(), "abc"), false);
  assert.equal(await bearerGeldig(r("Bearer abc"), undefined), false);
  assert.equal(await bearerGeldig(r("Bearer "), ""), false);
});
