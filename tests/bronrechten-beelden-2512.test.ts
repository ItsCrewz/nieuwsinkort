// Uitgeversbeelden weer aan (25-12-2026): bronrechten.beeld, fotos() en de beeldproxy; afgekeurde feedbeelden starten de og:image-fallback;
// parseSitemap leest <image:loc>. Zonder netwerk (fetch- en Fetcher-mocks).
import "./hulp/lange-timers";
import assert from "node:assert/strict";
import { bronrechten, rechtVoorHost } from "../src/bronrechten";
import { fotos } from "../src/leesverder";
import { beeldHostToegestaan, beeldProxyPad } from "../src/beeldhost";
import { heeftBruikbaarBeeld } from "../src/beeld";
import { onRequest, upstreamUrl } from "../functions/media/beeld/[[path]]";
import { fotos as runFotos } from "../worker/src/run-media";
import { parseFeed } from "../worker/src/parse";
import { readFileSync } from "node:fs";

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", naam); };

// Alle hosts uit /workspace/do3-onderzoek/data.json (de ontbrekende beelden) plus de al bekende proxyhosts.
const HOSTS = ["prod-img.telegraaf.nl", "images.ad.nl", "redactie.rtl.nl", "images.nu.nl", "image.trouw.nl", "images.cdn.nos.nl", "image.volkskrant.nl", "screenshots.rtl.nl", "webp.ab.cdn.pxr.nl", "webp.br.cdn.pxr.nl", "webp.vi.cdn.pxr.nl", "www.formule1.nl", "images.pubble.cloud", "images.fd.nl", "cdn.racingnews365.com", "prod-img.dvhn.nl", "the-decoder.com", "www.iculture.nl", "prod-img.autovisie.nl", "images.nrc.nl", "prod-img.noordhollandsdagblad.nl", "a.espncdn.com", "a1.espncdn.com", "a3.espncdn.com", "images.autoweek.nl", "media.nhnieuws.nl", "www.androidplanet.nl", "cdn-1.motorsport.com", "electrek.co", "alarmeringen.nl", "cdn-7.motorsport.com", "www.linda.nl"];

await t("bronrechten.beeld bevat standaard alle actieve beeldhosts; jina en instagram blijven leeg (jina-hosts staan in worker/src/jina-hosts.ts)", () => {
  for (const h of HOSTS) assert.equal(rechtVoorHost(`https://${h}/x/foto-1200x675.jpg`, "beeld"), true, h);
  assert.equal(rechtVoorHost("https://onbekend.example/foto.jpg", "beeld"), false);
  assert.equal(rechtVoorHost("https://images.nu.nl.evil.com/foto.jpg", "beeld"), false, "exacte host, geen suffix");
  assert.deepEqual(bronrechten.jina, []);
  assert.deepEqual(bronrechten.instagram, []);
});

await t("fotos(): beelden van toegestane hosts blijven, onbekende hosts vallen weg", () => {
  const it: any = { beelden: ["https://images.fd.nl/a/groot-1200x675.jpg", "https://onbekend.example/b.jpg", "https://a1.espncdn.com/c.jpg"] };
  assert.deepEqual(fotos(it), ["https://images.fd.nl/a/groot-1200x675.jpg", "https://a1.espncdn.com/c.jpg"]);
  assert.deepEqual(fotos({ beeld: "https://prod-img.telegraaf.nl/p/a.jpg" } as any), ["https://prod-img.telegraaf.nl/p/a.jpg"]);
});

await t("proxy: hosts op de veiligheidsallowlist worden doorgelaten (ook rechten), andere hosts laden rechtstreeks", async () => {
  const proxy = ["prod-img.telegraaf.nl", "images.ad.nl", "redactie.rtl.nl", "images.nu.nl", "image.trouw.nl", "images.cdn.nos.nl", "image.volkskrant.nl", "webp.ab.cdn.pxr.nl", "webp.br.cdn.pxr.nl", "webp.vi.cdn.pxr.nl", "images.pubble.cloud", "prod-img.dvhn.nl", "images.nrc.nl", "prod-img.noordhollandsdagblad.nl", "cdn-1.motorsport.com", "cdn-7.motorsport.com"];
  const origineel = globalThis.fetch;
  globalThis.fetch = (async () => new Response("bytes", { headers: { "content-type": "image/jpeg" } })) as typeof fetch;
  try {
    for (const h of proxy) {
      assert.equal(beeldHostToegestaan(h), true, h);
      if (h === "images.pubble.cloud") continue; // eigen padpatroon, gedekt in media-beeld.test.ts
      assert.notEqual(upstreamUrl(`${h}/a/b.jpg`, ""), null, h);
      assert.equal((await onRequest({ request: new Request(`https://nieuwsinkort.nl/media/beeld/${h}/a/b.jpg`) })).status, 200, h);
    }
  } finally { globalThis.fetch = origineel; }
  // hosts met recht maar zonder proxyallowlist: client laat de URL ongewijzigd (rechtstreeks laden), proxy weigert (SSRF-grens)
  for (const h of ["images.fd.nl", "a.espncdn.com", "electrek.co"]) {
    assert.equal(rechtVoorHost(`https://${h}/x.jpg`, "beeld"), true);
    assert.equal(beeldProxyPad(`https://${h}/x.jpg`), null, h);
    assert.equal((await onRequest({ request: new Request(`https://nieuwsinkort.nl/media/beeld/${h}/x.jpg`) })).status, 404, h);
  }
  assert.equal((await onRequest({ request: new Request("https://nieuwsinkort.nl/media/beeld/onbekend.example/x.jpg") })).status, 404);
});

await t("goedBeeld/tooSmall keuren FD 140x140 en Telegraaf .gif af; een groot beeld blijft", () => {
  assert.equal(heeftBruikbaarBeeld("https://images.fd.nl/a/b/c-140x140.jpg"), false);
  assert.equal(heeftBruikbaarBeeld("https://prod-img.telegraaf.nl/storage/images/x/pixel.gif"), false);
  assert.equal(heeftBruikbaarBeeld("https://prod-img.telegraaf.nl/storage/images/x/anim.gif?w=800"), false);
  assert.equal(heeftBruikbaarBeeld(undefined), false);
  assert.equal(heeftBruikbaarBeeld("https://images.fd.nl/a/b/c-1200x675.jpg"), true);
});

// fotos() van de Worker (run-media): afgekeurd feedbeeld => og:image-job; goed feedbeeld => geen job.
const draai = async (img: string | undefined) => {
  const jobs: string[] = [];
  const opgeslagen: Record<string, unknown> = {};
  const env: any = { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => {
    const { jobs: j } = JSON.parse(init.body);
    for (const x of j) jobs.push(x.url);
    return new Response(JSON.stringify(j.map((x: any) => ({ url: x.url, ok: true, status: 200, ms: 1, text: "https://images.fd.nl/og/groot-1200x675.jpg" }))));
  } }) } };
  const href = "https://nos.nl/economie/123/artikel";
  const c: any = {
    buitenL: new Set(), env, firstSentence: (x: string) => x, now: Date.now(), since: 0,
    opslag: { get: async (k: string) => opgeslagen[k], put: async (k: string, v: unknown) => { opgeslagen[k] = v; } },
    shown: [{ key: "k1", cat: "nl", c: [{ site: "FD", href, t: "Titel van het bericht over de economie", s: "Omschrijving van het bericht", d: Date.now(), cat: "nl", ...(img ? { img } : {}) }] }],
    st: { links: {}, sums: {} }, sumOf: () => ({ kop: "Aandeel daalt sterk op de beurs", ai: "De koers zakte vanochtend flink na de nieuwe kwartaalcijfers van het concern.", samenvatting: "Beleggers reageren bezorgd op de kwartaalcijfers. Het bedrijf verwacht lagere omzet.", punten: [] }), verwerkYt: () => {}, voegYtToe: () => {},
  };
  await runFotos(c);
  return { jobs, items: c.items as any[] };
};

await t("FD-feedbeeld 140x140 telt als geen beeld: og:image-fallback draait en levert het grote beeld", async () => {
  const { jobs, items } = await draai("https://images.fd.nl/a/b/c-140x140.jpg");
  assert.deepEqual(jobs, ["https://nos.nl/economie/123/artikel"]);
  assert.deepEqual(items[0].beelden, ["https://images.fd.nl/og/groot-1200x675.jpg"]);
});

await t("Telegraaf-feedbeeld .gif telt als geen beeld: og:image-fallback draait", async () => {
  const { jobs, items } = await draai("https://prod-img.telegraaf.nl/storage/images/x/ding.gif");
  assert.equal(jobs.length, 1);
  assert.deepEqual(items[0].beelden, ["https://images.fd.nl/og/groot-1200x675.jpg"]);
});

await t("goed feedbeeld: geen og:image-job nodig", async () => {
  const { jobs, items } = await draai("https://images.fd.nl/a/b/c-1200x675.jpg");
  assert.deepEqual(jobs, []);
  assert.deepEqual(items[0].beelden, ["https://images.fd.nl/a/b/c-1200x675.jpg"]);
});

await t("parseSitemap leest <image:loc> (Alarmeringen Kennemerland); zonder image:loc geen img", () => {
  const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
<url><loc>https://alarmeringen.nl/a/1</loc><news:news><news:publication_date>2026-12-25T10:00:00+01:00</news:publication_date><news:title>Brand in Haarlem</news:title></news:news>
<image:image><image:loc>https://alarmeringen.nl/img/brand-1200x675.jpg?a=1&amp;b=2</image:loc></image:image><image:image><image:loc>https://alarmeringen.nl/img/tweede.jpg</image:loc></image:image></url>
<url><loc>/a/2</loc><news:news><news:title>Zonder beeld</news:title></news:news></url></urlset>`;
  const e = parseFeed(xml, "https://alarmeringen.nl/sitemap-news.xml");
  assert.equal(e.length, 2);
  assert.equal(e[0].img, "https://alarmeringen.nl/img/brand-1200x675.jpg?a=1&b=2");
  assert.equal("img" in e[1], false);
});

await t("gedeelde hosts s3.amazonaws.com en blogger.googleusercontent.com hebben geen beeldrecht (andere bucket/account ook niet)", () => {
  for (const u of ["https://s3.amazonaws.com/nithinbekal.com/og/ruby-4-1.png", "https://s3.amazonaws.com/onbekende-bucket/foto.jpg", "https://blogger.googleusercontent.com/img/a/onbekend-account/foto.jpg"]) {
    assert.equal(rechtVoorHost(u, "beeld"), false, u);
    assert.deepEqual(fotos({ beelden: [u] } as any), [], u);
  }
});

await t("keten sitemap -> parseFeed -> heeftBruikbaarBeeld -> fotos() met de echte Alarmeringen-fixture", () => {
  const xml = readFileSync("tests/fixtures/alarmeringen-sitemap-news.xml", "utf8");
  const e = parseFeed(xml, "https://alarmeringen.nl/sitemap-news.xml").filter((x: any) => x.img);
  assert.ok(e.length >= 4);
  for (const x of e as any[]) {
    assert.equal(heeftBruikbaarBeeld(x.img), true, x.img);
    assert.deepEqual(fotos({ beelden: [x.img] } as any), [x.img], x.img);
  }
});

console.log(`bronrechten-beelden-2512: ${n} tests geslaagd`);
