import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OPEN_BRONNEN, OPEN_UA, openPubliekeKaart, PRORAIL_SITEMAP, openBron, type OpenId } from "../../src/open-bronnen";
import { openUrl } from "../../src/open-kaart";
import { OPEN_ONVOLLEDIG, OPEN_UITGESLOTEN, openArtikelTekst, openNieuwswaardig, parseOpenFeed, parseProRailSitemap, pasOpenToe, prorailMeta, prorailPublicatie } from "../../worker/src/open-regels";
import { haalOpenArtikelen, ontdubbelOpen, openBinnenDagmaximum, OPEN_MAX_ARTIKELEN, registreerOpenDag } from "../../worker/src/open-run";
import { runJob, runArt, runOg } from "../../worker/src/ophalen";
import { verdeelJobs } from "../../worker/src/tier";
import { wisRobotsCache } from "../../worker/src/open-robots";
import { cluster, normLink } from "../../worker/src/cluster";
import { kandidaten } from "../../worker/src/run-samenvatten";
import { summarize, type Usage } from "../../worker/src/ai";
import { metHoofdselectie } from "../../src/dagdata";
import { berichtHtml } from "../../src/berichthtml";
import { homeNoscript } from "../../src/homehtml";
import { bronLabel } from "../../src/nieuws-hulp";
import { fotos } from "../../src/leesverder";
import { beeldHostToegestaan } from "../../src/beeldhost";
import { rechtVoorHost } from "../../src/bronrechten";
import { ontdubbelVerhalen } from "../../src/verhaaldubbel";
import { ams } from "../../src/tijd";

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", name); };
const lees = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const feeds: any[] = lees("scripts/pipeline/feeds.json");
const details: any[] = lees("scripts/pipeline/feeds_detail.json");
const catalogus: any[] = lees("public/bronnen.json").groepen.flatMap((g: any) => g.bronnen.flatMap((b: any) => b.feeds || []));
const q = "?query=%7B%22filters%22%3A%5B%7B%22field%22%3A%22content_type%22%2C%22values%22%3A%5B%22pro%3AnewsDocument%22%5D%2C%22type%22%3A%22all%22%7D%5D%2C%22resultSearchTerm%22%3A%22%22%2C%22pageTitle%22%3A%22Nieuws%22%7D";
const verwacht: Record<OpenId, [string, string]> = {
  eu: ["https://netherlands.representation.ec.europa.eu/node/29/rss_nl", "CC BY 4.0"],
  prorail: ["https://www.prorail.nl/nieuws-Sitemap.xml", "Hergebruik met naamsvermelding"],
  cpb: ["https://www.cpb.nl/rss/algemeen.xml", "CC BY 3.0 NL"],
  cbg: ["https://www.cbg-meb.nl/api/rss" + q, "CC0 1.0"],
  rdi: ["https://www.rdi.nl/api/rss" + q, "CC0 1.0"],
  onderwijsinspectie: ["https://www.onderwijsinspectie.nl/api/rss" + q, "CC0 1.0"],
  surf: ["https://www.surf.nl/rss", "CC BY 4.0"],
  koninklijkhuis: ["https://www.koninklijkhuis.nl/api/rss" + q, "CC0 1.0"],
  nctv: ["https://www.nctv.nl/api/rss" + q, "CC0 1.0"],
  rekenkamer: ["https://www.rekenkamer.nl/api/rss" + q, "CC0 1.0"],
};
const artikelUrl = (id: OpenId, i = 0): string => {
  const p = OPEN_BRONNEN.find((b) => b.id === id)!;
  if (id === "eu") return "https://" + p.domein + "/nieuws-en-evenementen/nieuws/bericht-" + i + "_nl";
  if (id === "prorail") return "https://www.prorail.nl/nieuws/bericht-" + i;
  if (id === "cpb") return "https://www.cpb.nl/publicatie/bericht-" + i;
  if (id === "surf") return "https://www.surf.nl/nieuws/bericht-" + i;
  return "https://www." + p.domein + "/actueel/nieuws/2026/12/28/bericht-" + i;
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const rss = (items: { t: string; l: string; s?: string; d?: number }[]) =>
  '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>' + items.map((i) =>
    "<item><title>" + esc(i.t) + "</title><link>" + esc(i.l) + "</link><description>" + esc(i.s || "Een korte omschrijving van het nieuws.") + "</description><pubDate>" +
    new Date(i.d ?? Date.now()).toUTCString() + '</pubDate><enclosure url="https://images.example.org/foto.jpg" type="image/jpeg"/><media:content url="https://images.example.org/foto2.jpg" type="image/jpeg" medium="image"/></item>').join("") + "</channel></rss>";
const sitemap = (items: { l: string; d?: string }[]) =>
  '<?xml version="1.0" encoding="utf-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  items.map((i) => "<url><loc>" + esc(i.l) + "</loc>" + (i.d ? "<lastmod>" + i.d + "</lastmod>" : "") + "</url>").join("") + "</urlset>";
const prorailHtml = (datum: string, titel = "Treinverkeer rond Haarlem weer opgestart") =>
  '<html><head><script type="application/ld+json">' + JSON.stringify({ "@context": "https://schema.org", "@type": "NewsArticle", headline: titel, datePublished: datum, dateModified: "2026-12-28" }) +
  '<\/script></head><body><p class="intro">De treinen rond Haarlem rijden weer nadat monteurs een storing aan het spoor hebben verholpen.</p><div class="rich-text--main"><p>Reizigers moeten nog rekening houden met enkele vertragingen.</p><figure><img src="https://www.prorail.nl/foto.jpg"><figcaption>Foto van het station</figcaption></figure></div></body></html>';
const tekst = "De economie groeide in het derde kwartaal met 0,7 procent ten opzichte van het vorige kwartaal.";
const cand = (id: OpenId, i: number, titel = "Economisch bericht " + id + " nummer " + i) => ({ cat: "nl", site: OPEN_BRONNEN.find((b) => b.id === id)!.naam, href: artikelUrl(id, i), t: titel, s: "", d: Date.now() - i * 1000 });

await t("tien nieuwe bronnen staan actief in beide feedlijsten en de openbare bronnenlijst", () => {
  assert.equal(OPEN_BRONNEN.length, 10);
  for (const p of OPEN_BRONNEN) {
    const [url, licentie] = verwacht[p.id];
    for (const lijst of [feeds, details]) {
      const f = lijst.filter((x) => x.url === url);
      assert.equal(f.length, 1, p.naam);
      assert.equal(f[0].naam, p.naam);
      assert.equal(f[0].werkt, true);
      assert.equal(f[0].alleenTekst, true);
      assert.equal(f[0].ua, "bot");
      assert.equal(f[0].licentie, licentie);
      assert.equal(f[0].dagMax, p.dagMax);
      assert.ok(f[0].voorwaarden.startsWith("https://"));
    }
    assert.ok(p.dagMax >= 2 && p.dagMax <= 3);
    const c = catalogus.find((x) => x.url === url);
    assert.ok(c, p.naam);
    assert.equal(c.alleenTekst, true);
    assert.equal(c.licentie, licentie);
    assert.equal(c.dagMax, p.dagMax);
    assert.equal(openUrl(artikelUrl(p.id)), true);
  }
  assert.equal(feeds.find((f) => f.url === PRORAIL_SITEMAP).soort, "sitemap");
  assert.equal(openBron("https://www.cpb.nl.example.org/a"), undefined);
  assert.equal(openUrl("https://www.cpb.nl.example.org/a"), false);
  assert.equal(openBron("https://www.nu.nl/rss"), undefined);
});

await t("RSS: alleen eigen, nieuwswaardige tekst; CPB-links worden https", async () => {
  for (const p of OPEN_BRONNEN.filter((b) => b.id !== "prorail")) {
    const url = verwacht[p.id][0];
    const e = parseOpenFeed(rss([
      { t: "Nieuwe maatregelen voor bewoners", l: artikelUrl(p.id).replace("https://", "http://") },
      { t: "Nieuwe maatregelen voor bewoners", l: artikelUrl(p.id) },
      { t: "Vacature: inspecteur", l: artikelUrl(p.id, 1) },
      { t: "Extern bericht", l: "https://example.org/nieuws/extern" },
      { t: "Overgenomen bericht", l: artikelUrl(p.id, 2), s: "Deze tekst is auteursrechtelijk beschermd." },
    ]), url);
    assert.equal(e.length, 1, p.naam);
    assert.equal(e[0].l, artikelUrl(p.id));
    assert.equal((e[0] as any).img, undefined);
  }
  assert.deepEqual(parseOpenFeed(rss([{ t: "Een verrassingspakket", l: "http://www.cpb.nl/column/pakket" }]), verwacht.cpb[0]), []);
  assert.equal(openNieuwswaardig("Koning brengt werkbezoek aan Haarlem", "", artikelUrl("koninklijkhuis")), false);
  assert.equal(openNieuwswaardig("CBG waarschuwt voor geneesmiddel", "", artikelUrl("cbg")), true);

  const u = verwacht.cpb[0];
  const c: any = {
    st: {}, srcFeeds: [{ key: "nl|cpb", g: "nl", s: { id: "cpb", naam: "CPB", info: "", feeds: [{ url: u }] }, urls: [u] }],
    R: new Map([[u, { url: u, ok: true, entries: [{ ...cand("cpb", 0), l: artikelUrl("cpb"), img: "https://www.cpb.nl/foto.jpg" }] }]]),
  };
  await kandidaten(c);
  assert.equal(c.cands.length, 1);
  assert.equal(c.cands[0].img, undefined);
});

await t("ProRail-sitemap: alleen recente nieuws-URL's, nieuwste eerst en begrensd", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const iso = (uren: number) => new Date(now - uren * 3600e3).toISOString();
  const xml = sitemap([
    { l: "https://www.prorail.nl/nieuws/oud-bericht", d: iso(49) },
    { l: "https://www.prorail.nl/nieuws/zonder-datum" },
    { l: "https://www.prorail.nl/nieuws/onjuiste-datum", d: "2026-02-31" },
    { l: "https://www.prorail.nl/nieuws/toekomst", d: iso(-2) },
    { l: "https://www.prorail.nl/projecten/nieuw-station", d: iso(1) },
    { l: "https://www.prorail.nl/nieuws", d: iso(1) },
    { l: "https://example.org/nieuws/extern", d: iso(1) },
    { l: "https://www.prorail.nl/nieuws/2020/03/archief", d: iso(1) },
    { l: "https://www.prorail.nl/nieuws/tweede-bericht", d: iso(3) },
    { l: "https://www.prorail.nl/nieuws/eerste-bericht", d: iso(1) },
    { l: "https://www.prorail.nl/nieuws/eerste-bericht", d: iso(2) },
    { l: "https://www.prorail.nl/nieuws/2026/12/station/werkzaamheden", d: iso(5) },
  ]);
  const e = parseProRailSitemap(xml, now);
  assert.deepEqual(e.map((x) => x.l), [
    "https://www.prorail.nl/nieuws/eerste-bericht",
    "https://www.prorail.nl/nieuws/tweede-bericht",
    "https://www.prorail.nl/nieuws/2026/12/station/werkzaamheden",
  ]);
  assert.equal(e[0].t, "Eerste bericht");
  const veel = sitemap(Array.from({ length: 30 }, (_, i) => ({ l: artikelUrl("prorail", i), d: iso(i / 10) })));
  assert.equal(parseProRailSitemap(veel, now).length, 10);
  assert.throws(() => parseProRailSitemap("<html><body>nee</body></html>", now));
  assert.throws(() => parseProRailSitemap('<!DOCTYPE urlset [<!ENTITY x "y">]><urlset></urlset>', now));
  const meta = prorailMeta(prorailHtml("2026-12-25"));
  assert.deepEqual(meta, { titel: "Treinverkeer rond Haarlem weer opgestart", datum: "2026-12-25" });
  assert.equal(ams(prorailPublicatie(meta!.datum, now, now)!).iso, "2026-12-25");
  assert.equal(prorailMeta('<script type="application/ld+json">{"@type":"NewsArticle","headline":"Oud","dateModified":"2026-12-28"}<\/script>'), null);
  const a = openArtikelTekst(prorailHtml("2026-12-28"), artikelUrl("prorail"));
  assert.equal(a.length, 2);
  assert.ok(!a.join(" ").includes("foto"));
});

function fetcher(verzoeken: string[], oud = new Set<string>()) {
  return { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => {
    const jobs = JSON.parse(init.body).jobs;
    return new Response(JSON.stringify(jobs.map((j: any) => {
      verzoeken.push(j.url);
      return { url: j.url, ok: true, status: 200, ms: 1, json: [tekst + " " + j.url], ...(openBron(j.url)?.id === "prorail" ? { openMeta: { titel: "Treinverkeer hersteld bij " + j.url.split("/").pop(), datum: ams(Date.now() - (oud.has(j.url) ? 86400e3 : 0)).iso } } : {}) };
    })));
  } }) } };
}

await t("ProRail haalt maximaal vijf artikelen per run op en publiceert geen bijgewerkte oude berichten", async () => {
  const verzoeken: string[] = [];
  const clusters = cluster(Array.from({ length: 10 }, (_, i) => cand("prorail", i, ["Storing Haarlem", "Nieuwe brug Utrecht", "Fietsenstalling Weert", "Werk aan Maaslijn", "Liften station Zwolle", "Overweg Groningen dicht", "Seinen bij Arnhem", "Spoorvernieuwing Breda", "Tunnel Delft geopend", "Perron Leiden verlengd"][i])));
  assert.equal(clusters.length, 10);
  const oud = new Set([artikelUrl("prorail", 0)]);
  const c: any = { st: { art: {} }, env: fetcher(verzoeken, oud), since: 0, now: Date.now(), clusters, todo: [...clusters], cands: clusters.flatMap((k) => k.c) };
  await haalOpenArtikelen(c);
  assert.equal(verzoeken.length, 5);
  assert.ok(!c.clusters.some((k: any) => oud.has(k.c[0].href)));
  assert.ok(c.todo.length <= 3);
  const eerste = c.todo[0];
  assert.match(eerste.c[0].t, /^Treinverkeer hersteld/);
  const eerder = new Set(verzoeken);
  const volgende = clusters.filter((k) => !(normLink(k.c[0].href) in c.st.art));
  c.clusters = [...volgende]; c.todo = [...volgende];
  await haalOpenArtikelen(c);
  assert.equal(verzoeken.length, 10);
  assert.ok(verzoeken.slice(5).every((u) => !eerder.has(u)));
});

await t("dagmaximum per bron blijft gelden over meerdere runs", async () => {
  for (const p of OPEN_BRONNEN) {
    const clusters = cluster(Array.from({ length: 6 }, (_, i) => cand(p.id, i)));
    const c: any = { st: {} };
    const gekozen = openBinnenDagmaximum(c, clusters);
    assert.equal(gekozen.length, p.dagMax, p.naam);
    assert.equal(registreerOpenDag(c, gekozen[0]), true);
    assert.equal(registreerOpenDag(c, gekozen[0]), true);
    assert.equal(c.st.openDag[p.id].length, 1);
    for (const k of gekozen.slice(1)) assert.equal(registreerOpenDag(c, k), true);
    const rest = clusters.filter((k) => !gekozen.includes(k));
    assert.equal(registreerOpenDag(c, rest[0]), false);
    assert.deepEqual(openBinnenDagmaximum(c, clusters).map((k) => k.key).sort(), gekozen.map((k) => k.key).sort());
  }
  const verzoeken: string[] = [];
  const clusters = cluster(OPEN_BRONNEN.flatMap((p) => Array.from({ length: 4 }, (_, i) => cand(p.id, i))));
  const c: any = { st: { art: {} }, env: fetcher(verzoeken), since: 0, now: Date.now(), clusters, todo: [...clusters], cands: clusters.flatMap((k) => k.c) };
  await haalOpenArtikelen(c);
  assert.equal(verzoeken.length, OPEN_MAX_ARTIKELEN);
  const voor = verzoeken.length;
  c.todo = c.clusters.filter((k: any) => normLink(k.c[0].href) in c.st.art);
  await haalOpenArtikelen(c);
  assert.equal(verzoeken.length, voor);
});

await t("bestaande berichten blijven staan; dubbele nieuwe berichten van Rijksoverheid vervallen", () => {
  const titel = "Rijksoverheid beschermt persoonlijke gegevens burgers onvoldoende";
  const bestaand = { cat: "nl", site: "Rijksoverheid", href: "https://www.rijksoverheid.nl/actueel/nieuws/2026/12/28/gegevens", t: titel, s: "", d: Date.now() };
  const nieuw = cand("rekenkamer", 0, titel);
  const c: any = { cands: [bestaand, nieuw], clusters: cluster([{ ...bestaand }, { ...nieuw }]) };
  assert.equal(c.clusters.length, 2);
  c.todo = [...c.clusters];
  ontdubbelOpen(c);
  assert.deepEqual(c.clusters.map((k: any) => k.c[0].href), [bestaand.href]);
  assert.deepEqual(c.todo.map((k: any) => k.c[0].href), [bestaand.href]);
});

await t("rustig ophalen met herkenbare User-Agent en zonder herhaling na een weigering", async () => {
  const orig = globalThis.fetch;
  const calls: { url: string; ua: string; referer: string | null }[] = [];
  let weiger = false, robots = "User-agent: *\nAllow: /";
  try {
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input instanceof Request ? input.url : input);
      const h = new Headers(init?.headers);
      calls.push({ url, ua: h.get("User-Agent") || "", referer: h.get("Referer") });
      if (url.endsWith("/robots.txt")) return new Response(robots, { headers: { "content-type": "text/plain" } });
      if (weiger) return new Response("nee", { status: 429, headers: { "Retry-After": "7200" } });
      if (url === PRORAIL_SITEMAP) return new Response(sitemap([{ l: artikelUrl("prorail"), d: new Date().toISOString() }]), { headers: { "content-type": "application/xml" } });
      if (url === artikelUrl("prorail")) return new Response(prorailHtml(ams(Date.now()).iso), { headers: { "content-type": "text/html" } });
      const p = openBron(url)!;
      return new Response(rss([{ t: "Nieuwe maatregelen voor bewoners", l: artikelUrl(p.id) }, { t: "Oud nieuws", l: artikelUrl(p.id, 1), d: Date.now() - 3 * 86400e3 }]), { headers: { "content-type": "application/rss+xml" } });
    }) as typeof fetch;
    wisRobotsCache();
    for (const p of OPEN_BRONNEN) {
      const r = await runJob({ url: verwacht[p.id][0], kind: "feed" }, 0);
      assert.equal(r.ok, true, p.naam + ": " + r.err);
      assert.equal(r.entries?.length, 1, p.naam);
    }
    const art = await runArt({ url: artikelUrl("prorail"), kind: "art" }, Date.now());
    assert.equal(art.ok, true);
    assert.equal(art.openMeta?.titel, "Treinverkeer rond Haarlem weer opgestart");
    assert.ok(calls.length > 0);
    for (const c of calls) { assert.equal(c.ua, OPEN_UA, c.url); assert.equal(c.referer, null); }
    assert.equal(OPEN_UA, "NieuwsInKort/1.0 (+https://nieuwsinkort.nl/over)");

    calls.length = 0;
    for (const p of OPEN_BRONNEN) assert.equal((await runOg({ url: artikelUrl(p.id), kind: "og" }, Date.now())).text, "");
    assert.equal(calls.length, 0);

    weiger = true;
    const fout = await runJob({ url: verwacht.cpb[0], kind: "feed" }, 0);
    assert.equal(fout.ok, false);
    assert.equal(calls.length, 1);
    assert.ok((fout.openWachtTot || 0) > Date.now() + 7000e3);

    weiger = false; robots = "User-agent: *\nDisallow: /";
    wisRobotsCache(); calls.length = 0;
    assert.equal((await runJob({ url: verwacht.surf[0], kind: "feed" }, 0)).ok, false);
    assert.deepEqual(calls.map((c) => c.url), ["https://www.surf.nl/robots.txt"]);
  } finally { globalThis.fetch = orig; wisRobotsCache(); }

  const now = Date.UTC(2026, 11, 28, 12, 0), since = Date.UTC(2026, 11, 27, 23, 0);
  const jobs = OPEN_BRONNEN.map((p) => ({ url: verwacht[p.id][0], kind: "feed" }));
  const cache = new Map(jobs.map((j) => [j.url, { at: now - 30 * 60e3, r: { url: j.url, ok: true, entries: [] } }]));
  for (const tier of ["5", "15", "30", "alles"] as const) assert.equal(verdeelJobs(jobs, tier, cache, since, now).uitvoeren.length, 0);
  assert.equal(verdeelJobs(jobs, "alles", cache, since, now + 30 * 60e3).uitvoeren.length, 10);
  const mislukt = new Map([[jobs[0].url, { at: 0, poging: now - 5 * 60e3, r: { url: jobs[0].url, ok: false } }]]);
  assert.equal(verdeelJobs([jobs[0]], "alles", mislukt, since, now).uitvoeren.length, 0);
  const wacht = new Map([[jobs[0].url, { at: 0, poging: now - 90 * 60e3, wachtTot: now + 30 * 60e3, r: { url: jobs[0].url, ok: false } }]]);
  assert.equal(verdeelJobs([jobs[0]], "alles", wacht, since, now).uitvoeren.length, 0);
});

await t("toeschrijving en licentie overal zichtbaar, geen foto's of samenvoeging", () => {
  const now = Date.now();
  for (const [idx, p] of OPEN_BRONNEN.entries()) {
    const url = artikelUrl(p.id);
    const s = pasOpenToe({ kop: "Economie groeit in derde kwartaal", ai: "De economie groeide in het derde kwartaal met 0,7 procent.", samenvatting: "Huishoudens gaven meer geld uit. Ook de export nam toe.", punten: [] }, url, [tekst], "Economie groeit");
    assert.ok(s);
    assert.ok(s!.ai.includes(p.volgens.slice(1)), p.naam + ": " + s!.ai);
    assert.ok(s!.samenvatting.includes(p.volgens.slice(1)));
    const item = { id: "abcd12" + String(idx).padStart(2, "0"), cat: "nl", ...s!, geverifieerd: true, tijd: "10:00", t: now, bronnen: [{ site: p.naam, href: url }], beeld: "https://images.nu.nl/a.jpg", beelden: ["https://images.nu.nl/a.jpg"] };
    const data: any = metHoofdselectie({ items: [item] }, now);
    const uit = data.items[0];
    assert.ok(uit, p.naam);
    assert.equal(uit.beeld, undefined);
    assert.equal(uit.beelden, undefined);
    assert.equal(uit.bronnen[0].licentie, p.licentie);
    assert.equal(uit.bronnen[0].licentieUrl, p.licentieUrl);
    assert.ok(uit.bronnen[0].vermelding.includes(p.naam));
    assert.deepEqual(fotos(item as any), []);
    const host = new URL(url).hostname;
    assert.equal(beeldHostToegestaan(host), false, host);
    assert.equal(rechtVoorHost("https://" + host + "/foto.jpg", "beeld"), false, host);
    const html = berichtHtml('<div id="root"></div>', uit, ams(now).iso);
    assert.ok(html.includes(p.licentieUrl), p.naam);
    assert.ok(html.includes("Bron: " + p.naam), p.naam);
    assert.ok(!html.includes("images.nu.nl/a.jpg"));
    assert.ok(homeNoscript({ gegenereerd: new Date(now).toISOString(), items: [uit] }).includes(p.licentie), p.naam);
    assert.equal(bronLabel(uit.bronnen), p.naam + " (" + p.licentie + ", bewerkt)");
    const ander = { ...item, id: "ffff0000", bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/economie/1" }] };
    assert.equal(ontdubbelVerhalen([item, ander] as any).length, 2);
  }
  const bestaand = { id: "abcd9999", cat: "nl", geverifieerd: true, kop: "Economie groeit in derde kwartaal", ai: "De economie groeide in het derde kwartaal.", samenvatting: "Huishoudens gaven meer geld uit.", punten: [], tijd: "10:00", t: now, bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/economie/1" }], beelden: ["https://images.nu.nl/a.jpg"] };
  const uit: any = (metHoofdselectie({ items: [bestaand] }, now) as any).items[0];
  assert.equal(openPubliekeKaart(bestaand), bestaand);
  assert.equal(uit.bronnen[0].licentie, undefined);
});

await t("CBG-waarschuwingen blijven behouden en artikelen zonder bruikbare tekst worden overgeslagen", async () => {
  const url = artikelUrl("cbg");
  const html = '<div class="rich-text"><p>Het CBG waarschuwt voor het geneesmiddel MedX vanwege ernstige bijwerkingen.</p><ul><li>Batchnummer: L610700A69</li></ul><p>Stop niet zelf met het middel, maar neem contact op met uw arts of apotheker.</p></div>';
  const artikel = openArtikelTekst(html, url);
  let prompt = "";
  const ai = { run: async (_m: string, o: any) => {
    prompt = o.messages[1].content;
    return { response: JSON.stringify({ items: [{ id: 1, kop: "Waarschuwing voor geneesmiddel MedX", ai: "Bij patiënten zijn ernstige bijwerkingen gemeld na gebruik van het geneesmiddel MedX.", samenvatting: "Het geneesmiddel MedX kan ernstige bijwerkingen geven. De waarschuwing betreft een bepaalde partij van dit medicijn, die aan het batchnummer te herkennen is.", punten: [] }] }) };
  } };
  const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 };
  const res = await summarize(ai as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: ["CBG"], titels: ["CBG waarschuwt voor MedX"], tekst: artikel.join("\n"), url, artikel }], usage);
  const s = res.get(1);
  assert.ok(s);
  assert.match(s!.ai, /CBG/);
  assert.match(s!.samenvatting, /CBG/);
  assert.match(prompt, /Laat belangrijke waarschuwingen en adviezen van het CBG/);
  assert.deepEqual(s!.aanvulling, artikel);
  const htmlUit = berichtHtml('<div id="root"></div>', { id: "abcd1234", kop: s!.kop, ai: s!.ai, samenvatting: s!.samenvatting, punten: [], aanvulling: s!.aanvulling, bronnen: [{ site: "CBG", href: url }] }, "2026-12-28");
  assert.ok(htmlUit.includes("L610700A69"));
  assert.ok(htmlUit.includes("Stop niet zelf met het middel"));

  const geen = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, nieuwswaarde: false }] }) }) };
  const af = await summarize(geen as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: ["CBG"], titels: ["Nieuwe werkwijze"], tekst, url, artikel: [tekst] }], usage);
  assert.equal(af.get(1)?.geenNieuws, true);

  const som = { kop: "Kop", ai: "Tekst.", samenvatting: "Tekst.", punten: [] };
  assert.equal(pasOpenToe(som, artikelUrl("eu"), openArtikelTekst("<article></article>", artikelUrl("eu"))), null);
  const beschermd = openArtikelTekst("<div class=\"rich-text\"><p>" + tekst + "</p><p>Alle rechten voorbehouden.</p></div>", artikelUrl("nctv"));
  assert.deepEqual(beschermd, [OPEN_UITGESLOTEN]);
  assert.equal(pasOpenToe(som, artikelUrl("nctv"), beschermd), null);
  assert.equal(pasOpenToe(som, url, [tekst, OPEN_ONVOLLEDIG]), null);
});

console.log(n + " tests geslaagd");
