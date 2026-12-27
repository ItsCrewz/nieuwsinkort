import { bronrechten } from "../src/bronrechten";
bronrechten.beeld.push("127.0.0.1", "EVIL.example", "IMAGES.CDN.NOS.NL", "cdn-7.motorsport.com", "evil.com", "evil.example", "i.ytimg.com", "image.trouw.nl", "image.volkskrant.nl", "images.ad.nl", "images.cdn.nos.nl", "images.nrc.nl", "images.nu.nl", "images.pubble.cloud", "media.dumpert.nl", "nieuwsinkort.nl", "prod-img.dvhn.nl", "prod-img.noordhollandsdagblad.nl", "prod-img.telegraaf.nl", "prod-img.telegraaf.nl.evil.com", "redactie.rtl.nl", "u", "webp.br.cdn.pxr.nl", "webp.vi.cdn.pxr.nl", "www.linda.nl");
// Draai: npm test  (artikelbeeldproxy functions/media/beeld/[[path]].ts en src/beeldhost.ts, zonder netwerk)
import "./hulp/lange-timers";
import assert from "node:assert/strict";
import { onRequest, acceptEmmer, uitgesloten, cacheSleutel, upstreamAccept } from "../functions/media/beeld/[[path]]";
import { upstreamUrl } from "../functions/media/beeld/[[path]]";
import { beeldViaProxy, beeldVarianten, beeldHostToegestaan, beeldProxyPad } from "../src/beeldhost";
import { haalEmmer, typePastBijEmmer } from "../functions/media/beeld/[[path]]";

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", name); };

type Call = { url: string; init: any };
let calls: Call[] = [];
const mock = (...antwoorden: (() => Response)[]) => {
  calls = [];
  let i = 0;
  globalThis.fetch = (async (url: any, init: any) => { calls.push({ url: String(url), init }); return antwoorden[Math.min(i++, antwoorden.length - 1)](); }) as any;
};
const jpg = (extra: Record<string, string> = {}) => () => new Response("jpgbytes", { headers: { "content-type": "image/jpeg", ...extra } });
const vraag = (rest: string, method = "GET", headers: Record<string, string> = {}) =>
  onRequest({ request: new Request(`https://nieuwsinkort.nl/media/beeld/${rest}`, { method, headers }) });

await t("allowlist-hosts: jpg en webp, query blijft behouden, alleen https upstream", async () => {
  mock(jpg());
  const r = await vraag("redactie.rtl.nl/sites/default/files/a%20b.jpg?itok=XZ&width=1024&height=576");
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "jpgbytes");
  assert.equal(calls[0].url, "https://redactie.rtl.nl/sites/default/files/a%20b.jpg?itok=XZ&width=1024&height=576");
  assert.equal(calls[0].init.redirect, "manual");
  mock(() => new Response("w", { headers: { "content-type": "image/webp" } }));
  const w = await vraag("webp.br.cdn.pxr.nl/x/y.webp?width=1200");
  assert.equal(w.status, 200);
  assert.equal(w.headers.get("content-type"), "image/webp");
  assert.equal(calls[0].url, "https://webp.br.cdn.pxr.nl/x/y.webp?width=1200");
  assert.equal((await vraag("cdn-7.motorsport.com/images/a.jpg")).status, 200);
});

await t("antwoordheaders: nosniff, CSP, cache, geen Set-Cookie/CORS, alleen whitelist", async () => {
  mock(jpg({ "set-cookie": "__cf_bm=abc; Domain=telegraaf.nl", etag: "\"e\"", "last-modified": "Mon, 01 Jan 2024 00:00:00 GMT", "access-control-allow-origin": "*", "x-geheim": "1", "content-length": "8" }));
  const r = await vraag("prod-img.telegraaf.nl/public/a.jpg");
  assert.equal(r.headers.get("set-cookie"), null);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  assert.equal(r.headers.get("x-geheim"), null);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("content-security-policy") || "", /default-src 'none'; sandbox/);
  assert.equal(r.headers.get("cache-control"), "private, max-age=86400");
  assert.equal(r.headers.get("etag"), "\"e\"");
  assert.equal(r.headers.get("content-length"), "8");
  assert.equal(r.headers.get("vary"), "Accept");
  // randcache van de upstream-fetch uit: geen opslag op URL-basis (zou emmers mengen)
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.cf.cacheTtl, -1);
  assert.equal(calls[0].init.cf.cacheEverything, false);
  assert.equal(calls[0].init.cf.cacheKey, undefined);
});

await t("verzoek van de bezoeker: geen cookies/Authorization/Referer door", async () => {
  mock(jpg());
  await vraag("images.nu.nl/a.jpg", "GET", { Cookie: "sessie=1", Authorization: "Bearer x", Referer: "https://nieuwsinkort.nl/" });
  const h = new Headers(calls[0].init.headers);
  for (const k of ["cookie", "authorization", "referer", "origin"]) assert.equal(h.get(k), null, k);
});

await t("andere methodes: 405 zonder fetch; HEAD mag", async () => {
  mock(jpg());
  for (const m of ["POST", "PUT", "DELETE", "PATCH"]) {
    const r = await vraag("images.nu.nl/a.jpg", m);
    assert.equal(r.status, 405, m);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  assert.equal(calls.length, 0);
  const h = await vraag("images.nu.nl/a.jpg", "HEAD");
  assert.equal(h.status, 200);
  assert.equal(await h.text(), "");
});

await t("geweigerd zonder fetch: vreemde/lookalike hosts, IP, poort, userinfo, padtrucs", async () => {
  mock(jpg());
  const fout = [
    "evil.example/a.jpg", "prod-img.telegraaf.nl.evil.com/a.jpg", "eviltelegraaf.nl/a.jpg", "xprod-img.telegraaf.nl/a.jpg",
    "telegraaf.nl/a.jpg", "127.0.0.1/a.jpg", "169.254.169.254/latest", "[::1]/a.jpg", "localhost/a.jpg",
    "images.nu.nl:8080/a.jpg", "images.nu.nl:443/a.jpg", "user@images.nu.nl/a.jpg", "user:pw@images.nu.nl/a.jpg", "images.nu.nl@evil.com/a.jpg",
    "webp.br.cdn.pxr.nl.evil.com/a.jpg", "webp.bra.cdn.pxr.nl/a.jpg", "webp.b1.cdn.pxr.nl/a.jpg", "xwebp.br.cdn.pxr.nl/a.jpg",
    "cdn-x.motorsport.com/a.jpg", "cdn-1.motorsport.com.evil.com/a.jpg", "cdn-1.motorsport.comx/a.jpg", "cdn-1.motorsport.com%2eevil.com/a.jpg",
    "images.nu.nl/%2e%2e/geheim.jpg", "images.nu.nl/a%2fb.jpg", "images.nu.nl/a%2Fb.jpg", "images.nu.nl/a%5cb.jpg", "images.nu.nl/a%00.jpg",
    "images.nu.nl/a%252fb.jpg", "images.nu.nl//a.jpg", "images.nu.nl/a//b.jpg",
    "images.nu.nl", "images.nu.nl/", "", "https:/evil.com/a.jpg", "https://evil.com/a.jpg",
  ];
  for (const p of fout) {
    const r = await vraag(p);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  assert.equal(calls.length, 0);
});

await t("upstreamUrl: backslash, control chars en query-trucs direct geweigerd", () => {
  for (const p of ["images.nu.nl/a\\b.jpg", "images.nu.nl/a\u0001.jpg", "images.nu.nl/./a.jpg", "images.nu.nl/../a.jpg", "images.nu.nl/a\x7f.jpg"]) assert.equal(upstreamUrl(p, ""), null, p);
  assert.equal(upstreamUrl("images.nu.nl/a.jpg", "?x=\\evil"), null);
  assert.equal(upstreamUrl("images.nu.nl/a.jpg", "?x=\n"), null);
  assert.equal(upstreamUrl("images.nu.nl/a%20b.jpg", "?w=1")?.href, "https://images.nu.nl/a%20b.jpg?w=1");
});

await t("padtrucs met ruwe request-URL (.. wordt door URL genormaliseerd, nooit buiten de allowlist)", async () => {
  mock(jpg());
  const r = await onRequest({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/../evil.com/a.jpg") });
  assert.equal(r.status, 404); // pad wordt /media/evil.com/a.jpg: geen prefix
  assert.equal(calls.length, 0);
});

await t("redirect naar host buiten de allowlist: 502; binnen de allowlist wordt gevolgd en opnieuw gecontroleerd", async () => {
  mock(() => new Response(null, { status: 302, headers: { location: "https://evil.example/a.jpg" } }));
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502);
  assert.equal(calls.length, 1);
  for (const loc of ["http://images.nu.nl/a.jpg", "https://images.nu.nl:8443/a.jpg", "https://u@images.nu.nl/a.jpg", "https://127.0.0.1/a.jpg"]) {
    mock(() => new Response(null, { status: 301, headers: { location: loc } }));
    assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502, loc);
    assert.equal(calls.length, 1, loc);
  }
  mock(() => new Response(null, { status: 301, headers: { location: "https://images.cdn.nos.nl/b.jpg" } }), jpg());
  const ok = await vraag("images.nu.nl/a.jpg");
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.map((c) => c.url), ["https://images.nu.nl/a.jpg", "https://images.cdn.nos.nl/b.jpg"]);
  mock(() => new Response(null, { status: 301, headers: { location: "/zelfde.jpg" } }));
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502); // redirectlus is begrensd
  assert.ok(calls.length <= 5);
});

await t("alleen jpeg/png/webp/gif/avif; html, svg en onbekend krijgen 415", async () => {
  for (const ty of ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/jpeg; charset=binary"]) {
    mock(() => new Response("x", { headers: { "content-type": ty } }));
    assert.equal((await vraag("images.nu.nl/a")).status, 200, ty);
  }
  for (const ty of ["text/html", "text/html; charset=utf-8", "image/svg+xml", "application/octet-stream", "image/jpegx", "application/json", ""]) {
    mock(() => new Response("<script>", { headers: ty ? { "content-type": ty } : {} }));
    const r = await vraag("images.nu.nl/a");
    assert.equal(r.status, 415, ty);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
});

await t("te groot: content-length boven grens 413; zonder/liegende lengte wordt de stream afgebroken", async () => {
  mock(jpg({ "content-length": String(5 * 1024 * 1024 + 1) }));
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 413);
  mock(jpg({ "content-length": "abc" }));
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 413);
  const groot = () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1024 * 1024)); } }), { headers: { "content-type": "image/jpeg" } });
  mock(groot);
  const r = await vraag("images.nu.nl/a.jpg");
  assert.equal(r.status, 200);
  await assert.rejects(r.arrayBuffer());
  mock(() => new Response(new Uint8Array(1024 * 1024), { headers: { "content-type": "image/jpeg" } }));
  assert.equal((await (await vraag("images.nu.nl/a.jpg")).arrayBuffer()).byteLength, 1024 * 1024);
});

await t("upstream 404 en 5xx worden niet doorgegeven als beeld, korte/geen cache, netwerkfout 502", async () => {
  mock(() => new Response("nee", { status: 404, headers: { "content-type": "image/jpeg", "set-cookie": "a=b" } }));
  const a = await vraag("images.nu.nl/a.jpg");
  assert.equal(a.status, 404);
  assert.equal(a.headers.get("set-cookie"), null);
  assert.notEqual(a.headers.get("cache-control"), "public, max-age=86400");
  mock(() => new Response("kapot", { status: 503 }));
  const b = await vraag("images.nu.nl/a.jpg");
  assert.equal(b.status, 502);
  assert.equal(b.headers.get("cache-control"), "no-store");
  globalThis.fetch = (async () => { throw new Error("net"); }) as any;
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502);
});

await t("client: allowlist → /media/beeld/…, rest ongewijzigd", () => {
  assert.equal(beeldViaProxy("https://prod-img.telegraaf.nl/public/a%20b.jpg"), "/media/beeld/prod-img.telegraaf.nl/public/a%20b.jpg");
  assert.equal(beeldViaProxy("https://redactie.rtl.nl/x.jpg?itok=a&width=1024"), "/media/beeld/redactie.rtl.nl/x.jpg?itok=a&width=1024");
  assert.equal(beeldViaProxy("https://webp.vi.cdn.pxr.nl/a.webp?width=1200"), "/media/beeld/webp.vi.cdn.pxr.nl/a.webp?width=1200");
  for (const u of [
    "http://images.nu.nl/a.jpg", "https://evil.example/a.jpg", "https://prod-img.telegraaf.nl.evil.com/a.jpg", "https://images.nu.nl:8080/a.jpg",
    "https://u@images.nu.nl/a.jpg", "https://127.0.0.1/a.jpg", "data:image/png;base64,AAAA", "/relatief/a.jpg", "a.jpg", "", "//images.nu.nl/a.jpg",
    "https://i.ytimg.com/vi/x/hqdefault.jpg", "https://media.dumpert.nl/dmp/media/video/ab/p.jpg",
  ]) assert.equal(beeldViaProxy(u), u, u);
});

await t("client en server delen dezelfde allowlist (één module)", () => {
  assert.ok(beeldHostToegestaan("images.ad.nl") && beeldHostToegestaan("cdn-12.motorsport.com"));
  assert.ok(!beeldHostToegestaan("images.nu.nl.") && !beeldHostToegestaan("IMAGES.NU.NL"));
});

// Nep-Cache API (Node heeft geen caches.default): sleutel = URL van het Request.
const nepCache = () => {
  const m = new Map<string, Response>();
  const c = { m, async match(k: Request) { const r = m.get(k.url); return r ? r.clone() : undefined; }, async put(k: Request, r: Response) { m.set(k.url, new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers })); }, async delete(k: Request) { return m.delete(k.url); } };
  (globalThis as any).caches = { default: c };
  return c;
};
const zonderCache = () => { delete (globalThis as any).caches; };
const AVIF = "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8";
const WEBP = "image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8";
const BASIS = "image/png,image/svg+xml,image/*;q=0.8,video/*;q=0.8,*/*;q=0.5";

await t("Accept-emmers: avif > webp > basis, en de upstream-Accept volgt de emmer", async () => {
  assert.equal(acceptEmmer(AVIF), "avif");
  assert.equal(acceptEmmer("image/webp,image/avif"), "avif");
  assert.equal(acceptEmmer(WEBP), "webp");
  assert.equal(acceptEmmer(BASIS), "basis");
  assert.equal(acceptEmmer("*/*"), "basis");
  assert.equal(acceptEmmer(null), "basis");
  assert.equal(acceptEmmer("IMAGE/AVIF"), "avif");
  assert.equal(acceptEmmer("image/avif;q=0,image/webp"), "webp");
  assert.equal(acceptEmmer("image/avif; q=0.0, image/webp;q=0"), "basis");
  assert.equal(acceptEmmer("Image/AVIF;Q=0.8,image/webp;q=0.5"), "avif");
  assert.equal(acceptEmmer("image/avif;q=0.001,*/*;q=0.8"), "avif");
  assert.equal(acceptEmmer("text/html,image/webp,image/apng,*/*;q=0.8"), "webp");
  const verwacht: Record<string, string> = { [AVIF]: "image/avif,image/webp,image/jpeg,image/png,image/gif", [WEBP]: "image/webp,image/jpeg,image/png,image/gif", [BASIS]: "image/png,image/jpeg,image/gif" };
  for (const [acc, up] of Object.entries(verwacht)) {
    mock(jpg());
    await vraag("images.nu.nl/a.jpg", "GET", { Accept: acc });
    assert.equal(new Headers(calls[0].init.headers).get("accept"), up);
  }
  mock(jpg());
  await vraag("images.nu.nl/a.jpg"); // zonder Accept
  assert.equal(new Headers(calls[0].init.headers).get("accept"), "image/png,image/jpeg,image/gif");
});

await t("uitgesloten formaat wordt nooit geleverd: upstream-avif bij avif;q=0 geeft 415, cache-hit met avif wordt genegeerd", async () => {
  assert.equal(uitgesloten("image/avif;q=0,image/webp", "image/avif"), true);
  assert.equal(uitgesloten("image/avif;q=0.0", "image/avif; charset=x"), true);
  assert.equal(uitgesloten("image/avif;q=0.1,*/*", "image/avif"), false);
  assert.equal(uitgesloten("*/*", "image/avif"), false);
  mock(() => new Response("a", { headers: { "content-type": "image/avif" } }));
  const r = await vraag("images.nu.nl/a.jpg", "GET", { Accept: "image/avif;q=0,image/webp" });
  assert.equal(r.status, 415);
  const ok = await vraag("images.nu.nl/a.jpg", "GET", { Accept: "image/avif,image/webp" });
  assert.equal(ok.headers.get("content-type"), "image/avif");
  nepCache();
  try {
    const wacht: Promise<unknown>[] = [];
    const ctx = (accept: string) => ({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/a.jpg?w=9", { headers: { Accept: accept } }), waitUntil: (p: Promise<unknown>) => { wacht.push(p); } });
    mock(() => new Response("a", { headers: { "content-type": "image/avif" } }), () => new Response("j", { headers: { "content-type": "image/jpeg" } }));
    await onRequest(ctx("image/webp,*/*")); await Promise.all(wacht); // avif in webp-emmer (uitgever negeert Accept)
    const r2 = await onRequest(ctx("image/avif;q=0,image/webp"));
    assert.equal(r2.headers.get("content-type"), "image/jpeg");
  } finally { zonderCache(); }
});

await t("upstream-Accept laat uitgesloten formaten weg: avif,webp;q=0 vraagt geen webp, webp-antwoord geeft dan 415", async () => {
  const A = "image/avif,image/webp;q=0";
  assert.equal(upstreamAccept(acceptEmmer(A), A), "image/avif,image/jpeg,image/png,image/gif");
  assert.equal(upstreamAccept("webp", "image/webp,image/jpeg;q=0"), "image/webp,image/png,image/gif");
  assert.equal(upstreamAccept("basis", null), "image/png,image/jpeg,image/gif");
  mock(() => new Response("w", { headers: { "content-type": "image/webp" } }));
  const r = await vraag("images.nu.nl/a.jpg", "GET", { Accept: A });
  assert.equal(r.status, 415);
  assert.ok(!String(calls[0].init.headers.Accept).includes("webp"));
});

await t("cachesleutel verschilt per emmer en bevat host, pad en query", () => {
  const u = new URL("https://images.nu.nl/m/a%20b.jpg?w=1");
  const k = (["avif", "webp", "basis"] as const).map((e) => cacheSleutel(e, u));
  assert.equal(new Set(k).size, 3);
  assert.equal(k[0], "https://nieuwsinkort.nl/__beeldcache/v2/avif/images.nu.nl/m/a%20b.jpg?w=1");
  assert.notEqual(cacheSleutel("avif", u), cacheSleutel("avif", new URL("https://images.nu.nl/m/a%20b.jpg?w=2")));
});

await t("Cache API: per emmer apart opgeslagen, hit geeft dezelfde headers zonder Set-Cookie en zonder tweede fetch", async () => {
  const c = nepCache();
  try {
    const bron = (tekst: string) => () => new Response(tekst, { headers: { "content-type": "image/jpeg", "set-cookie": "__cf_bm=x", etag: "\"e\"", "content-length": String(tekst.length) } });
    const wacht: Promise<unknown>[] = [];
    const ctx = (accept: string, method = "GET") => ({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/a.jpg?w=1", { method, headers: { Accept: accept } }), waitUntil: (p: Promise<unknown>) => { wacht.push(p); } });
    mock(bron("AVIFBYTES"));
    const a = await onRequest(ctx(AVIF));
    assert.equal(await a.text(), "AVIFBYTES");
    await Promise.all(wacht);
    assert.deepEqual([...c.m.keys()], ["https://nieuwsinkort.nl/__beeldcache/v2/avif/images.nu.nl/a.jpg?w=1"]);
    // andere emmer: geen hit, eigen upstream-fetch en eigen sleutel
    mock(bron("JPEGBYTES"));
    const b = await onRequest(ctx(BASIS));
    assert.equal(await b.text(), "JPEGBYTES");
    await Promise.all(wacht);
    assert.equal(calls.length, 1);
    assert.equal(c.m.size, 2);
    // hit in de eerste emmer: zelfde bytes, geen fetch, dezelfde headers
    mock(bron("NIETGEBRUIKT"));
    const hit = await onRequest(ctx(AVIF));
    assert.equal(calls.length, 0);
    assert.equal(await hit.text(), "AVIFBYTES");
    for (const h of ["content-type", "etag", "content-length", "cache-control", "x-content-type-options", "content-security-policy", "vary"]) assert.equal(hit.headers.get(h), a.headers.get(h), h);
    assert.equal(hit.headers.get("set-cookie"), null);
    assert.equal(hit.headers.get("vary"), "Accept");
    assert.equal(hit.headers.get("cache-control"), "private, max-age=86400");
    // de Cache API zelf bewaart het antwoord als public (private zou niet worden opgeslagen)
    assert.ok([...c.m.values()].every((v) => /public/.test(v.headers.get("cache-control") || "")));
    // HEAD op een hit: headers, geen body
    const head = await onRequest(ctx(AVIF, "HEAD"));
    assert.equal(calls.length, 0);
    assert.equal(head.headers.get("content-type"), "image/jpeg");
    assert.equal(await head.text(), "");
  } finally { zonderCache(); }
});

await t("Cache API: alleen geslaagde 200's; fouten, 404, 415, 413, te grote stream en HEAD worden niet opgeslagen", async () => {
  const c = nepCache();
  try {
    const wacht: Promise<unknown>[] = [];
    const v = async (rest: string, method = "GET") => { const r = await onRequest({ request: new Request(`https://nieuwsinkort.nl/media/beeld/${rest}`, { method }), waitUntil: (p) => { wacht.push(p); } }); await r.arrayBuffer().catch(() => {}); await Promise.all(wacht); return r; };
    mock(() => new Response("x", { status: 403 })); assert.equal((await v("images.nu.nl/a.jpg")).status, 502);
    mock(() => new Response("x", { status: 404 })); assert.equal((await v("images.nu.nl/b.jpg")).status, 404);
    mock(() => new Response("x", { status: 410 })); assert.equal((await v("images.nu.nl/c.jpg")).status, 502);
    mock(() => new Response("x", { status: 429 })); assert.equal((await v("images.nu.nl/c2.jpg")).status, 502);
    mock(() => new Response("<b>", { headers: { "content-type": "text/html" } })); assert.equal((await v("images.nu.nl/d.jpg")).status, 415);
    mock(jpg({ "content-length": String(6 * 1024 * 1024) })); assert.equal((await v("images.nu.nl/e.jpg")).status, 413);
    mock(() => new Response(new ReadableStream({ pull(k) { k.enqueue(new Uint8Array(1024 * 1024)); } }), { headers: { "content-type": "image/jpeg" } })); await v("images.nu.nl/f.jpg");
    mock(jpg()); assert.equal((await v("images.nu.nl/g.jpg", "HEAD")).status, 200);
    assert.equal(c.m.size, 0);
    mock(jpg()); assert.equal((await v("images.nu.nl/h.jpg")).status, 200);
    assert.equal(c.m.size, 1);
  } finally { zonderCache(); }
});

await t("zonder waitUntil wordt inline opgeslagen; zonder Cache API werkt de proxy gewoon", async () => {
  const c = nepCache();
  try {
    mock(jpg());
    const r = await vraag("images.nu.nl/a.jpg", "GET", { Accept: WEBP });
    assert.equal(await r.text(), "jpgbytes");
    assert.deepEqual([...c.m.keys()], ["https://nieuwsinkort.nl/__beeldcache/v2/webp/images.nu.nl/a.jpg"]);
  } finally { zonderCache(); }
  mock(jpg());
  assert.equal(await (await vraag("images.nu.nl/a.jpg")).text(), "jpgbytes");
});

await t("redirects: hoofdletters, protocol-relatieve Location en :443 worden gevolgd en gecontroleerd", async () => {
  for (const loc of ["https://IMAGES.CDN.NOS.NL/b.jpg", "//images.cdn.nos.nl/b.jpg", "https://images.cdn.nos.nl:443/b.jpg"]) {
    mock(() => new Response(null, { status: 302, headers: { location: loc } }), jpg());
    assert.equal((await vraag("images.nu.nl/a.jpg")).status, 200, loc);
    assert.equal(calls[1].url, "https://images.cdn.nos.nl/b.jpg", loc);
  }
  for (const loc of ["//evil.example/b.jpg", "https://images.cdn.nos.nl:444/b.jpg", "https://EVIL.example/b.jpg"]) {
    mock(() => new Response(null, { status: 302, headers: { location: loc } }), jpg());
    assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502, loc);
    assert.equal(calls.length, 1, loc);
  }
});

await t("HEAD: content-length en type komen mee zonder body", async () => {
  mock(jpg({ "content-length": "8" }));
  const h = await vraag("images.nu.nl/a.jpg", "HEAD");
  assert.equal(h.status, 200);
  assert.equal(h.headers.get("content-length"), "8");
  assert.equal(h.headers.get("content-type"), "image/jpeg");
  assert.equal(await h.text(), "");
});

await t("content-encoding upstream: content-length wordt niet doorgegeven", async () => {
  mock(jpg({ "content-length": "5", "content-encoding": "gzip" }));
  const r = await vraag("images.nu.nl/a.jpg");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-length"), null);
});

await t("body van redirect-, fout- en geweigerde antwoorden wordt geannuleerd", async () => {
  let geannuleerd = 0;
  const stroom = () => new ReadableStream({ pull(k) { k.enqueue(new Uint8Array(4)); }, cancel() { geannuleerd++; } });
  mock(() => new Response(stroom(), { status: 302, headers: { location: "https://images.cdn.nos.nl/b.jpg" } }), jpg());
  await vraag("images.nu.nl/a.jpg");
  mock(() => new Response(stroom(), { status: 503 })); await vraag("images.nu.nl/a.jpg");
  mock(() => new Response(stroom(), { headers: { "content-type": "text/html" } })); await vraag("images.nu.nl/a.jpg");
  mock(() => new Response(stroom(), { headers: { "content-type": "image/jpeg", "content-length": String(9 * 1024 * 1024) } })); await vraag("images.nu.nl/a.jpg");
  assert.equal(geannuleerd, 4);
});

await t("www.linda.nl alleen onder /lindanl-assets/ en /wp-content/; prod-img.dvhn.nl toegestaan", async () => {
  mock(jpg());
  assert.equal((await vraag("www.linda.nl/lindanl-assets/uploads/a.jpg")).status, 200);
  assert.equal((await vraag("www.linda.nl/wp-content/uploads/a.jpg")).status, 200);
  const n = calls.length;
  for (const p of ["www.linda.nl/", "www.linda.nl/recepten/a.jpg", "www.linda.nl/lindanl-assetsx/a.jpg", "www.linda.nl/api/x.jpg"]) assert.equal((await vraag(p)).status, 404, p);
  assert.equal(calls.length, n);
  mock(() => new Response(null, { status: 302, headers: { location: "https://www.linda.nl/geheim/a.jpg" } }), jpg());
  assert.equal((await vraag("images.nu.nl/a.jpg")).status, 502); // redirect buiten het prefix
  mock(jpg());
  assert.equal((await vraag("prod-img.dvhn.nl/public/a.jpg")).status, 200);
  assert.equal(beeldViaProxy("https://www.linda.nl/recepten/a.jpg"), "https://www.linda.nl/recepten/a.jpg");
  assert.equal(beeldViaProxy("https://www.linda.nl/lindanl-assets/uploads/a.jpg"), "/media/beeld/www.linda.nl/lindanl-assets/uploads/a.jpg");
});

await t("Pubble: alleen Rodi-beeldpaden zonder query, ook bij redirects", async () => {
  const pad = "images.pubble.cloud/worker/jpg/quick/1920/2229725/648e3015/content/2026/11/1d8096c1-467a-4ef5-917b-d970306e659c";
  const url = `https://${pad}`;
  mock(jpg());
  // #563: 1920 px-bron wordt 840 px; kleinere breedte blijft, en het resultaat blijft door het padpatroon komen
  assert.equal(beeldProxyPad(url), `/media/beeld/${pad.replace("/1920/", "/840/")}`);
  assert.equal(beeldProxyPad(url.replace("/1920/", "/640/")), `/media/beeld/${pad.replace("/1920/", "/640/")}`);
  assert.equal(beeldProxyPad(url.replace("/1920/", "/840/")), `/media/beeld/${pad.replace("/1920/", "/840/")}`);
  assert.ok(upstreamUrl(pad.replace("/1920/", "/840/"), ""));
  assert.equal(beeldProxyPad("https://images.nu.nl/a.jpg?width=2400&x=1"), "/media/beeld/images.nu.nl/a.jpg?width=1200&x=1");
  assert.equal(beeldProxyPad("https://images.nu.nl/a.jpg?w=800"), "/media/beeld/images.nu.nl/a.jpg?w=800");
  // zonder breedte-parameter of met andere bronconventie (RTL `width=` na andere params, NRC/NOS in pad) blijft de URL ongemoeid
  assert.equal(beeldProxyPad("https://images.nu.nl/m/abc_wd.jpg"), "/media/beeld/images.nu.nl/m/abc_wd.jpg");
  assert.equal(beeldProxyPad("https://redactie.rtl.nl/sites/default/files/content/a.jpg?itok=x&width=1900&height=900"), "/media/beeld/redactie.rtl.nl/sites/default/files/content/a.jpg?itok=x&width=1200&height=900");
  assert.equal(beeldProxyPad(url, false), `/media/beeld/${pad}`); // delen/og:image: geen vangrail
  // per host: bronvoorbeeld uit de fixtures -> proxy-uitkomst (NOS/NRC/AD/Volkskrant: breedte in pad, ongemoeid)
  for (const [bron, uit] of [
    ["https://images.cdn.nos.nl/image/2026/11/01/1/a_1280.jpg", "/media/beeld/images.cdn.nos.nl/image/2026/11/01/1/a_1280.jpg"],
    ["https://images.nrc.nl/abc/width/1280/a.jpg", "/media/beeld/images.nrc.nl/abc/width/1280/a.jpg"],
    ["https://images.nu.nl/m/abc_wd1280.jpg", "/media/beeld/images.nu.nl/m/abc_wd1280.jpg"],
    ["https://images.pubble.cloud/worker/webp/quick/2400/2229725/648e3015/content/2026/11/abc", "/media/beeld/images.pubble.cloud/worker/webp/quick/840/2229725/648e3015/content/2026/11/abc"],
  ] as const) assert.equal(beeldProxyPad(bron), uit, bron);
  const r = await vraag(pad);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal(await r.text(), "jpgbytes");
  assert.equal(calls[0].url, url);
  for (const p of ["images.pubble.cloud/ander/beeld", "images.pubble.cloud/workerx/beeld", "images.pubble.cloud/worker", pad.replace("648e3015", "12345678"), `${pad}?url=https://evil.example`, `${pad}/extra`, `${pad}.jpg`, pad.replace("/jpg/", "/svg/"), pad.replace("/quick/", "/https:/evil.com/"), pad.replace("/2026/11/", "/2026/1/")]) {
    assert.equal(beeldProxyPad(`https://${p}`), null);
    assert.equal((await vraag(p)).status, 404);
  }
  assert.equal(calls.length, 1);
  for (const location of ["/ander/beeld", `https://${pad.replace("648e3015", "12345678")}`, `https://${pad}?url=https://evil.example`, `https://${pad}/extra`]) {
    mock(() => new Response(null, { status: 302, headers: { location } }));
    assert.equal((await vraag(pad)).status, 502, location);
    assert.equal(calls.length, 1);
  }
  mock(() => new Response(null, { status: 302, headers: { location: `https://${pad.replace("/jpg/", "/webp/")}` } }), jpg());
  assert.equal((await vraag(pad)).status, 200);
});

await t("client en server weigeren dezelfde paden: //, %2F, %25 enz. blijven rechtstreeks", () => {
  for (const u of [
    "https://images.nu.nl/a//b.jpg", "https://images.nu.nl//a.jpg", "https://images.nu.nl/a%2Fb.jpg", "https://images.nu.nl/a%2fb.jpg", "https://images.nu.nl/a%25b.jpg",
    "https://images.nu.nl/a%5Cb.jpg", "https://images.nu.nl/a%2Eb.jpg", "https://images.nu.nl/a%00.jpg", "https://images.nu.nl/a.jpg?x=%5C".replace("%5C", "\\"), "https://images.nu.nl/", "https://images.nu.nl",
  ]) {
    assert.equal(beeldProxyPad(u), null, u);
    assert.equal(beeldViaProxy(u), u, u);
  }
  // en wat de client wel proxyt, accepteert de server ook
  for (const u of ["https://images.nu.nl/a%20b.jpg?w=1&h=2", "https://redactie.rtl.nl/sites/a.jpg?itok=XZ", "https://webp.vi.cdn.pxr.nl/a.webp"]) {
    const pad = beeldProxyPad(u)!;
    const [pp, q] = [pad.slice("/media/beeld/".length).split("?")[0], pad.includes("?") ? "?" + pad.split("?").slice(1).join("?") : ""];
    assert.ok(upstreamUrl(pp, q), u);
  }
});

await t("tijdslimiet: hangende respons geeft 504 no-store en breekt upstream af", async () => {
  let signal: AbortSignal | undefined;
  globalThis.fetch = ((_u: any, init: any) => { signal = init.signal; return new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("abort")))); }) as any;
  const r = await onRequest({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/a.jpg"), timeoutMs: 30 });
  assert.equal(r.status, 504);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(signal?.aborted, true);
});

await t("tijdslimiet: stilvallende stream breekt af en komt niet in de cache", async () => {
  const opgeslagen: string[] = [];
  (globalThis as any).caches = { default: { match: async () => undefined, put: async (k: Request, v: Response) => { try { await v.arrayBuffer(); opgeslagen.push(k.url); } catch { /* afgebroken */ } } } };
  globalThis.fetch = ((_u: any, init: any) => {
    const body = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode("half")); init.signal.addEventListener("abort", () => c.error(new Error("abort"))); },
    });
    return Promise.resolve(new Response(body, { headers: { "content-type": "image/jpeg" } }));
  }) as any;
  try {
    const r = await onRequest({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/b.jpg"), timeoutMs: 30 });
    assert.equal(r.status, 200);
    await assert.rejects(r.arrayBuffer());
    await new Promise((res) => setTimeout(res, 20));
    assert.deepEqual(opgeslagen, []);
  } finally { delete (globalThis as any).caches; }
});

await t("tijdslimiet: normaal beeld blijft 200 en de timer loopt niet door", async () => {
  mock(jpg());
  const r = await onRequest({ request: new Request("https://nieuwsinkort.nl/media/beeld/images.nu.nl/c.jpg"), timeoutMs: 30 });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "jpgbytes");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  await new Promise((res) => setTimeout(res, 60));
  assert.equal(calls[0].init.signal.aborted, false);
});

// #2712: formaatemmer in de URL (nik_f) maakt het antwoord publiek cachebaar zonder formaten te mengen.
await t("nik_f: public + s-maxage, geen Vary, parameter niet upstream, query van de uitgever intact", async () => {
  nepCache();
  mock(jpg());
  const r = await vraag("images.nu.nl/a.jpg?width=800&nik_f=webp", "GET", { accept: "image/avif,image/webp" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "public, max-age=86400, s-maxage=86400");
  assert.equal(r.headers.get("vary"), null);
  assert.equal(calls[0].url, "https://images.nu.nl/a.jpg?width=800");
  assert.equal(calls[0].init.headers.Accept, upstreamAccept("webp", null));
  mock(jpg());
  await vraag("images.nu.nl/b.jpg?nik_f=basis");
  assert.equal(calls[0].url, "https://images.nu.nl/b.jpg");
  const h = await vraag("images.nu.nl/b.jpg?nik_f=basis", "HEAD");
  assert.equal(h.headers.get("cache-control"), "public, max-age=86400, s-maxage=86400");
  zonderCache();
});
await t("nik_f: twee emmers op dezelfde bron krijgen elk hun eigen formaat (Accept van de bezoeker telt niet)", async () => {
  nepCache();
  const upstream = (accept: string) => (accept.startsWith("image/avif") ? "avif" : accept.startsWith("image/webp") ? "webp" : "jpeg");
  globalThis.fetch = (async (_u: any, init: any) => { const f = upstream(init.headers.Accept); return new Response(`bytes-${f}`, { headers: { "content-type": `image/${f}` } }); }) as any;
  const acc = { accept: "image/avif,image/webp,*/*" };
  for (let ronde = 0; ronde < 2; ronde++) { // tweede ronde komt uit de Cache API
    for (const e of ["avif", "webp", "basis"] as const) {
      const r = await vraag(`images.nu.nl/c.jpg?nik_f=${e}`, "GET", acc);
      assert.equal(await r.text(), `bytes-${e === "basis" ? "jpeg" : e}`, `${e} ronde ${ronde}`);
      assert.equal(r.headers.get("content-type"), `image/${e === "basis" ? "jpeg" : e}`);
    }
  }
  // een bezoeker die avif uitsluit maar nik_f=avif in de URL heeft: antwoord hangt alleen van de URL af (geen bezoekerafhankelijke public cache)
  const r = await vraag("images.nu.nl/c.jpg?nik_f=avif", "GET", { accept: "image/avif;q=0,image/webp" });
  assert.equal(await r.text(), "bytes-avif");
  zonderCache();
});
await t("nik_f: ongeldig of dubbel = oud gedrag (private, Accept-emmer), parameter altijd eruit", async () => {
  for (const q of ["?nik_f=gif", "?nik_f=", "?nik_f", "?nik_f=avif&nik_f=webp", "?nik_f=WEBP"]) {
    mock(jpg());
    const r = await vraag(`images.nu.nl/d.jpg${q}`, "GET", { accept: "image/webp" });
    assert.equal(r.headers.get("cache-control"), "private, max-age=86400", q);
    assert.equal(r.headers.get("vary"), "Accept");
    assert.equal(calls[0].url, "https://images.nu.nl/d.jpg", q);
    assert.equal(calls[0].init.headers.Accept, upstreamAccept("webp", "image/webp"));
  }
  mock(jpg());
  const z = await vraag("images.nu.nl/d.jpg", "GET", { accept: "image/webp" });
  assert.equal(z.headers.get("cache-control"), "private, max-age=86400");
  assert.deepEqual(haalEmmer("?a=1&nik_f=webp&b=2"), { emmer: "webp", zoek: "?a=1&b=2" });
  assert.deepEqual(haalEmmer("?a=1"), { emmer: null, zoek: "?a=1" });
  assert.deepEqual(haalEmmer(""), { emmer: null, zoek: "" });
});
// Review ronde 1 (codex-2) P1: het formaat van het antwoord moet bij de emmer in de URL passen, vóór serveren én vóór opslaan.
await t("nik_f: upstream-type dat niet bij de emmer past = 415 no-store, nooit opgeslagen", async () => {
  assert.deepEqual([["basis", "image/avif"], ["basis", "image/webp"], ["webp", "image/avif"]].map(([e, ty]) => typePastBijEmmer(e as any, ty)), [false, false, false]);
  assert.ok(typePastBijEmmer("basis", "image/jpeg") && typePastBijEmmer("webp", "image/webp") && typePastBijEmmer("avif", "image/webp"));
  const c = nepCache();
  for (const [e, ty] of [["basis", "image/avif"], ["basis", "image/webp"], ["webp", "image/avif"]]) {
    globalThis.fetch = (async () => new Response("x", { headers: { "content-type": ty } })) as any;
    const r = await vraag(`images.nu.nl/f-${e}.jpg?nik_f=${e}`);
    assert.equal(r.status, 415, `${e} ${ty}`);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.equal(c.m.size, 0);
  zonderCache();
});
await t("nik_f: eerder fout opgeslagen cachehit wordt niet geserveerd en opgeruimd", async () => {
  const c = nepCache();
  const doel = new URL("https://images.nu.nl/g.jpg");
  c.m.set(cacheSleutel("basis", doel), new Response("avifbytes", { headers: { "content-type": "image/avif" } }));
  mock(jpg());
  const r = await vraag("images.nu.nl/g.jpg?nik_f=basis");
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal(await r.text(), "jpgbytes");
  assert.equal(calls.length, 1);
  zonderCache();
});
// P2: gecodeerde parameternaam wordt ook herkend en komt nooit upstream.
await t("nik_f: gecodeerde naam (nik%5Ff) telt als parameter, dubbel = oud gedrag, niets upstream", async () => {
  assert.deepEqual(haalEmmer("?nik%5Ff=webp&nik_f=basis"), { emmer: null, zoek: "" });
  assert.deepEqual(haalEmmer("?a=1&nik%5ff=webp"), { emmer: "webp", zoek: "?a=1" });
  assert.deepEqual(haalEmmer("?%6Eik_f=basis&b=2"), { emmer: "basis", zoek: "?b=2" });
  assert.deepEqual(haalEmmer("?nik%5Ff&x=%zz"), { emmer: null, zoek: "?x=%zz" });
  for (const q of ["?nik%5Ff=webp&nik_f=basis", "?nik%5Ff=webp", "?nik_f=basis&%6Eik%5Ff=avif"]) {
    mock(jpg());
    await vraag(`images.nu.nl/h.jpg${q}`, "GET", { accept: "image/webp" });
    assert.ok(!/nik/i.test(calls[0].url), `${q} -> ${calls[0].url}`);
  }
  mock(jpg());
  const r = await vraag("images.nu.nl/h.jpg?nik%5Ff=webp&nik_f=basis", "GET", { accept: "image/webp" });
  assert.equal(r.headers.get("cache-control"), "private, max-age=86400");
});
await t("nik_f: SSRF-checks weigeren nog steeds, ook met emmer; fouten nooit public met emmer-antwoord", async () => {
  mock(jpg());
  for (const rest of ["evil.example/a.jpg?nik_f=webp", "images.nu.nl/..%2fa.jpg?nik_f=webp", "images.nu.nl/a%5cb.jpg?nik_f=webp", "images.nu.nl/a.jpg?x=\\evil&nik_f=webp", "images.nu.nl/?nik_f=webp", "www.linda.nl/andere/a.jpg?nik_f=webp"]) {
    const r = await vraag(rest);
    assert.equal(r.status, 404, rest);
    assert.ok(!/s-maxage/.test(r.headers.get("cache-control") || ""), rest);
  }
  assert.equal(calls.length, 0);
  mock(() => new Response("x", { status: 500 }));
  const e = await vraag("images.nu.nl/e.jpg?nik_f=webp");
  assert.equal(e.status, 502);
  assert.equal(e.headers.get("cache-control"), "no-store");
  mock(() => new Response("<html>", { headers: { "content-type": "text/html" } }));
  const h = await vraag("images.nu.nl/e.jpg?nik_f=webp");
  assert.equal(h.status, 415);
  assert.equal(h.headers.get("cache-control"), "no-store");
});
await t("client: <picture>-bronnen avif/webp/basis in eigen emmer; zonder document oude URL; onbekende URL ongewijzigd", () => {
  const g = globalThis as { document?: unknown };
  const oud = g.document;
  try {
    delete g.document;
    assert.equal(beeldViaProxy("https://images.nu.nl/a.jpg"), "/media/beeld/images.nu.nl/a.jpg"); // SSR/tests: oud, private gedrag
    assert.equal(beeldVarianten("https://images.nu.nl/a.jpg"), null);
    g.document = {};
    assert.deepEqual(beeldVarianten("https://images.nu.nl/a.jpg?width=2400"), {
      avif: "/media/beeld/images.nu.nl/a.jpg?width=1200&nik_f=avif", webp: "/media/beeld/images.nu.nl/a.jpg?width=1200&nik_f=webp", basis: "/media/beeld/images.nu.nl/a.jpg?width=1200&nik_f=basis" });
    assert.equal(beeldViaProxy("https://images.nu.nl/a.jpg"), "/media/beeld/images.nu.nl/a.jpg?nik_f=basis"); // <img src>-terugval = basis
    assert.equal(beeldViaProxy("https://evil.example/a.jpg"), "https://evil.example/a.jpg");
    assert.equal(beeldVarianten("https://evil.example/a.jpg"), null);
    assert.equal(beeldProxyPad("https://images.nu.nl/a.jpg", false), "/media/beeld/images.nu.nl/a.jpg"); // delen/og: nooit emmer
    const geparsed = new URL(beeldViaProxy("https://images.nu.nl/a.jpg?width=800"), "https://x.nl");
    assert.ok(upstreamUrl(geparsed.pathname.slice("/media/beeld/".length), haalEmmer(geparsed.search).zoek));
  } finally { if (oud === undefined) delete g.document; else g.document = oud; }
});
// Browserkeuze zoals <picture> die doet: eerste <source> waarvan het type wordt ondersteund, anders <img src>. Safari heeft webp (niet avif op oudere versies).
const kies = (ondersteund: string[], v: NonNullable<ReturnType<typeof beeldVarianten>>) =>
  ondersteund.includes("image/avif") ? v.avif : ondersteund.includes("image/webp") ? v.webp : v.basis;
await t("browserkeuze: avif-browser avif, webp-browser (ook Safari zonder avif) webp, anders basis; elke URL valt in eigen cachebare emmer", async () => {
  const g = globalThis as { document?: unknown }; const oud = g.document; g.document = {};
  nepCache();
  globalThis.fetch = (async () => new Response("x", { headers: { "content-type": "image/jpeg" } })) as any;
  try {
    const v = beeldVarianten("https://images.nu.nl/a.jpg")!;
    assert.match(kies(["image/avif", "image/webp"], v), /nik_f=avif$/);
    assert.match(kies(["image/webp"], v), /nik_f=webp$/); // Safari: geen terugval naar basis
    assert.match(kies([], v), /nik_f=basis$/);
    assert.equal(new Set([v.avif, v.webp, v.basis]).size, 3);
    for (const [e, u] of [["avif", v.avif], ["webp", v.webp], ["basis", v.basis]] as const) {
      const r = await vraag(u.slice("/media/beeld/".length), "GET", { accept: "image/*" });
      assert.match(r.headers.get("cache-control") ?? "", /^public,.*s-maxage/);
      assert.equal(r.headers.get("vary"), null);
      assert.ok(e);
    }
  } finally { zonderCache(); if (oud === undefined) delete g.document; else g.document = oud; }
});

console.log(`\n${n} tests ok`);
