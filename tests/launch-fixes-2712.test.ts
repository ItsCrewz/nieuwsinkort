// Launch-fixes (#2712): edgecache /data.json, HEAD, dumpert-proxy, basisheaders, nette 404, /meer-404-cache, verouderde terugval, bearer.
import assert from "node:assert/strict";
import { onRequestGet, onRequestHead, berekenBody, etag, voorafTekst } from "../functions/data.json";
import { onRequestGet as meerGet, onRequestHead as meerHead } from "../functions/meer";
import { onRequestGet as sitemapGet, onRequestHead as sitemapHead } from "../functions/sitemap.xml";
import { onRequest as dumpert, hotlink, LIMIET } from "../functions/media/dumpert/[[path]]";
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
  assert.equal(r.headers.get("x-frame-options"), "DENY"); assert.match(r.headers.get("permissions-policy") || "", /camera=\(\)/);
  const eigen = new Response("x", { headers: { "Strict-Transport-Security": "max-age=604800", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "SAMEORIGIN", "Permissions-Policy": "camera=(self)" } });
  assert.equal(metBasisHeaders(eigen), eigen, "niets te doen: hetzelfde object");
  const vreemd = metBasisHeaders(new Response("x", { headers: { "Strict-Transport-Security": "max-age=86400", "Referrer-Policy": "no-referrer", "Content-Type": "application/xml" } }));
  assert.equal(vreemd.headers.get("strict-transport-security"), "max-age=604800", "afwijkende HSTS wordt gelijkgetrokken");
  assert.equal(vreemd.headers.get("referrer-policy"), "no-referrer", "bestaand beleid blijft");
  assert.equal(vreemd.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'", "data-antwoorden krijgen een strenge CSP");
  assert.equal(metBasisHeaders(new Response("<p>", { headers: { "Content-Type": "text/html" } })).headers.get("content-security-policy"), null, "HTML krijgt geen CSP-aanvulling");
  assert.equal(metBasisHeaders(new Response("x", { headers: { "Content-Type": "video/mp4" } })).headers.get("content-security-policy"), null);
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

await t("M1: ontbrekend/afwijkend Content-Type en vastlopende body", async () => {
  const echt = globalThis.fetch, stil = LIMIET.stilstand;
  const vr = (path = "dmp/media/video/ab12-cd/480/seg-1.ts") => dumpert({ request: new Request("https://nieuwsinkort.nl/media/dumpert/x"), params: { path } });
  try {
    // zonder Content-Type bij de bron: wij zetten het type op grond van de extensie (en nooit een leeg/onbekend type doorlaten)
    globalThis.fetch = (async () => new Response(new Uint8Array(4))) as any;
    const r = await vr(); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "video/mp2t");
    // geen bewuste ankerloze prefixmatches
    for (const type of ["application/mp4evil", "image/jpegx", "video/", "text/html; charset=utf-8", "application/javascript", "image/svg+xml"]) {
      globalThis.fetch = (async () => new Response("x", { headers: { "content-type": type } })) as any;
      assert.equal((await vr()).status, 502, type);
    }
    for (const type of ["video/mp4", "video/mp2t; foo=bar", "application/vnd.apple.mpegurl", "image/webp"]) {
      globalThis.fetch = (async () => new Response("x", { headers: { "content-type": type } })) as any;
      assert.equal((await vr()).status, 200, type);
    }
    // body die na de headers vastloopt: de stroom wordt afgebroken na de stilstandstijd
    LIMIET.stilstand = 30;
    globalThis.fetch = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); } }), { headers: { "content-type": "video/mp2t" } })) as any;
    const h = await vr(); assert.equal(h.status, 200);
    const lezer = h.body!.getReader();
    assert.equal((await lezer.read()).value?.length, 3);
    await assert.rejects(lezer.read(), /bron stil/);
  } finally { globalThis.fetch = echt; LIMIET.stilstand = stil; }
});

await t("C1: kant-en-klare data-vooraf wordt direct teruggegeven; verlopen of oud formaat valt terug op verwerken", async () => {
  winkel.clear();
  const nuMs = Date.now(), eind = nuMs + 30 * 60e3;
  const geen = { get: async (k: string) => (k === "data-vooraf" ? `${dag}\n${tag} klaar=${eind} v=1\n${body}` : null) };
  const e1 = { ASSETS: { fetch: async () => { throw new Error("niet nodig"); } }, NIEUWS: geen };
  const r = await vraag("/data.json?x=1", {}, e1);
  assert.equal(r.status, 200); assert.equal(r.headers.get("etag"), tag); assert.equal(await r.text(), body);
  assert.match(r.headers.get("cache-control") || "", /^public, max-age=30, s-maxage=120, stale-while-revalidate=300$/);
  // voorafTekst schrijft de grens mee: zonder gisteren-video's maximaal een uur, nooit voorbij middernacht
  const tekst = voorafTekst(dag, tag, body, nuMs), kop = tekst.split("\n")[1];
  assert.match(kop, /^W\/"[0-9a-f]{40}" klaar=\d+ v=1$/);
  assert.ok(Number(kop.split("klaar=")[1].split(" ")[0]) <= nuMs + 3600e3);
  // verlopen `klaar`: de Function verwerkt zelf (zelfde body, ETag opnieuw berekend)
  winkel.clear();
  const e2 = { ...e1, NIEUWS: { get: async (k: string) => (k === "data-vooraf" ? `${dag}\n${tag} klaar=${nuMs - 1} v=1\n${body}` : null) } };
  const r2 = await vraag("/data.json", {}, e2); assert.equal(r2.status, 200); assert.ok((await r2.json()).hoofdselectie);
});

await t("C1: verlopen edge-entry wordt direct bediend en op de achtergrond ververst (swr); na het venster opnieuw gebouwd", async () => {
  winkel.clear();
  let versie = 1, bouwen = 0;
  const wacht: Promise<unknown>[] = [];
  const kv = { get: async (k: string) => { if (k !== "data-vooraf") return null; bouwen++; return `${dag}\n${tag} klaar=${Date.now() + 1e6} v=1\n${body.replace(/^\{/, `{"v":${versie},`)}`; } };
  const e = { ASSETS: env.ASSETS, NIEUWS: kv };
  const req = () => ({ request: new Request("https://nieuwsinkort.nl/data.json"), env: e, waitUntil: (p: Promise<unknown>) => { wacht.push(p); } });
  const echteNow = Date.now; let klok = echteNow();
  Date.now = () => klok;
  try {
    const eerste = await (await onRequestGet(req())).json(); assert.equal(eerste.v, 1); await Promise.all(wacht);
    versie = 2; klok += 60e3;
    assert.equal((await (await onRequestGet(req())).json()).v, 1, "binnen s-maxage: cache");
    klok += 90e3; // 150 s: verlopen, binnen het swr-venster
    const stale = await onRequestGet(req());
    assert.equal((await stale.json()).v, 1, "oud antwoord meteen"); assert.match(stale.headers.get("cache-control") || "", /max-age=0/);
    assert.ok(!stale.headers.has("x-edge-tot"), "interne headers lekken niet");
    await Promise.all(wacht);
    assert.equal((await (await onRequestGet(req())).json()).v, 2, "daarna het ververste antwoord");
    versie = 3; klok += 1000e3; // ver voorbij het venster: wachten op een nieuwe bouw
    assert.equal((await (await onRequestGet(req())).json()).v, 3);
  } finally { Date.now = echteNow; }
  assert.ok(bouwen >= 3);
});
