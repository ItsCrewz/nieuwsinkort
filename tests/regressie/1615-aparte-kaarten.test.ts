import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { nieuwsSitemap } from "../../functions/sitemap-nieuws.xml";
import { sitemap } from "../../functions/sitemap.xml";
import { KaartInhoud } from "../../src/app-kaart";
import { artikelPad } from "../../src/artikelid";
import { berichtHtml } from "../../src/berichthtml";
import { dagdata, etag, voorafTekst } from "../../src/dagdata";
import { homeNoscript } from "../../src/homehtml";
import { buildSources, filterArtikelBronnen } from "../../src/sources";
import type { Item } from "../../src/types";
import { Runner } from "../../worker/src/index";
import { laadOfficieleStand, planOfficieleTaak, toonOfficieleKaarten, type OfficieleStand } from "../../worker/src/officieel-run";
import { parseFeed } from "../../worker/src/parse";
import { budget, items, kandidaten, samenvattingen } from "../../worker/src/run-samenvatten";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
const dag = "2026-12-29";
const now = Date.parse(dag + "T11:00:00Z");
Date.now = () => now;
const generatie = new Date(now).toISOString();
const catalogus = JSON.parse(readFileSync("public/bronnen.json", "utf8"));
const feed = "https://www.afm.nl/nl-nl/rss-feed/nieuws-professionals";
const afm = parseFeed(readFileSync("tests/fixtures/1615/afm.xml", "utf8"), feed).find((b) => b.l.includes("sb-toetsrente-hypotheken"))!;
const officieel = { ...afm, d: now - 60e3 };
const nos = { ...officieel, l: "https://nos.nl/artikel/123", t: "Toetsrente voor hypotheken blijft vijf procent" };
const nosFeed = "https://feeds.nos.nl/nieuws";
const kamerApi = catalogus.groepen.flatMap((g: any) => g.bronnen).find((s: any) => s.id === "tweedekamer")
  .feeds.find((f: any) => f.url.includes("OData")).url;
const kamers = parseFeed(readFileSync("tests/fixtures/1615/kamerstukken.json", "utf8"), kamerApi)
  .filter((e) => /partij=(SP|VVD)&/.test(e.l))
  .map((e) => ({ ...e, t: "Vragen over Nederlandse hypotheekregels", d: now - 120e3 }));

const som = { kop: "Toetsrente hypotheken blijft dit kwartaal gelijk",
  ai: "De AFM houdt de toetsrente op vijf procent bij rentevaste periodes korter dan tien jaar.",
  samenvatting: "Volgens de AFM gebruiken geldverstrekkers deze rente om te berekenen hoeveel een huishouden mag lenen. Dat geldt bij rentevaste periodes korter dan tien jaar.",
  punten: [] };
const opslag = new Map<string, unknown>();
let alarmtijd: number | null = null;
const storage = {
  get: async <T>(k: string): Promise<T | undefined> => structuredClone(opslag.get(k)) as T | undefined,
  put: async (k: string, v: unknown) => { opslag.set(k, structuredClone(v)); },
  delete: async (k: string) => opslag.delete(k),
  setAlarm: async (t: number) => { alarmtijd = t; },
  getAlarm: async () => alarmtijd,
};
let modus: "nieuws" | "officieel" = "nieuws", fetches = 0, aanroepen = 0, ingetrokken = false;
const afmTekst = officieel.s;
const env = {
  NIEUWS: { get: async () => null },
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_: string, init: { body: string }) => {
    fetches++;
    assert.equal(modus, "officieel");
    const { jobs } = JSON.parse(init.body);
    assert.ok(jobs.length <= 2);
    return Response.json(jobs.map(({ url }: { url: string }) => ({ url, status: ingetrokken ? 410 : 200,
      ok: !ingetrokken, json: ingetrokken ? [] : [url.includes("afm.nl") ? afmTekst : "De fractie vraagt het kabinet om een onderzoek naar de Nederlandse hypotheekregels."] })));
  } }) },
  AI: { run: async (_model: string, aanvraag: { messages: { content: string }[] }) => {
    aanroepen++;
    const prompt = aanvraag.messages[1].content;
    const controle = prompt.startsWith("Controleer");
    if (modus === "nieuws") {
      assert.doesNotMatch(prompt, /standpunt|Actuele officiële/);
      assert.match(prompt, /essentiële voorwaarden/);
      assert.match(prompt, /NOS/);
    } else {
      assert.doesNotMatch(prompt, /"NOS"/);
      if (controle) assert.match(prompt, /essentiële voorwaarde/);
    }
    const uitvoer = controle ? { id: 1, ok: true } : /standpunt/.test(prompt) ? {
      id: 1, kop: "Fractie vraagt onderzoek naar hypotheekregels",
      ai: "De fractie vraagt het kabinet om onderzoek naar de Nederlandse hypotheekregels.",
      samenvatting: "De fractie wil dat het kabinet de regels voor Nederlandse hypotheken onderzoekt.", punten: [],
    } : { id: 1, ...som };
    return { response: JSON.stringify({ items: [uitvoer] }), usage: { prompt_tokens: 80, completion_tokens: 40 } };
  } },
};
const rij = (url: string, id: string, entries: typeof officieel[]) => ({ g: "nl", s: { id, naam: id, feeds: [{ url }] }, urls: [url], entries });
const feeds = [
  rij(nosFeed, "NOS", [nos, officieel]),
  rij(feed, "AFM", [officieel, { ...officieel, l: officieel.l + "?utm_source=rss" }]),
  rij("https://www.tweedekamer.nl/rss.xml", "Tweede Kamer", [kamers[0]]),
  rij(kamerApi, "Tweede Kamer", kamers),
];
const c: any = {
  srcFeeds: feeds, R: new Map(feeds.map((f) => [f.urls[0], { entries: f.entries }])), env, now, opslag: storage,
  A: { iso: dag }, U: dag, BUDGET: 9000, CAP: 40, interval: 60, force: true, model: "@cf/google/gemma-4-26b-a4b-it",
  since: 0, tel: {}, runner: {}, artVooraf: new Map(), st: { neurons: 8991, sums: {}, links: {}, hashes: {}, llm: {} },
};
await kandidaten(c);
assert.deepEqual(c.cands.map((b: { href: string }) => b.href), [nos.l]);
assert.equal(c.officieleClusters.length, 1 + kamers.length);
assert.ok(c.officieleClusters.every((k: { c: unknown[] }) => k.c.length === 1));
await samenvattingen(c);
await budget(c);
await items(c);
assert.equal(c.shown.length, 1);
const [nieuwscluster] = c.shown;
assert.equal(nieuwscluster.c[0].href, nos.l);
const nieuwssom = c.sumOf(nieuwscluster);
assert.equal(nieuwssom.samenvatting, som.samenvatting);
const nieuwskaart: Item = { ...nieuwssom, geverifieerd: true, cat: "nl", tijd: "11:59", t: nos.d, bronnen: [{ site: "NOS", href: nos.l }] };
assert.equal(aanroepen, 2, "Ook bij negen resterende neuronen lukt de gewone batch");
assert.equal(fetches, 0, "Een gewoon nieuwsverzoek haalt geen officiële artikeltekst op");
await planOfficieleTaak(c, 9);
assert.equal(aanroepen, 2, "Het plannen laat de gewone AI-batch ongemoeid");

modus = "officieel";
const runner = new Runner({ storage } as any, env as any);
await runner.alarm();
assert.equal(aanroepen, 2, "De eigen budgetcontrole weigert de officiële aanroep");
assert.equal(fetches, 1, "Het alarm gebruikt één aanroep naar Fetcher");
assert.equal(await storage.get("officieel-taak"), undefined);
assert.ok(alarmtijd, "Het video-alarm blijft ingepland");

// Volgende officiële batch krijgt ruimte. De echte AFM-fixture bevat de uitzondering.
const volgende = now + 31 * 60e3;
await planOfficieleTaak({ ...c, now: volgende }, 175);
await runner.alarm();
const stand = (await storage.get<OfficieleStand>("officieel"))!;
assert.ok(stand.neuronen > 0 && stand.neuronen <= 175);
assert.ok(fetches <= 2 && aanroepen <= 6, "Hooguit één Fetcher-aanroep en vier AI-aanroepen per officieel alarm");
const toon = { ...c, items: [nieuwskaart] };
laadOfficieleStand(toon, stand);
const afgerekend = toon.st.neurons;
laadOfficieleStand(toon, stand);
assert.equal(toon.st.neurons, afgerekend);
toonOfficieleKaarten(toon);
const afmKaart = toon.items.find((i: Item) => i.officieel && i.bronnen[0].href === officieel.l) as Item;
assert.ok(afmKaart?.geverifieerd && afmKaart.bronnen.length === 1);
assert.ok(!afmKaart.beeld && !afmKaart.meer);
assert.match(afmKaart.ai, /korter dan tien jaar/);
const metPartijen = { ...c, now: volgende + 31 * 60e3, officieleClusters: c.officieleClusters.filter((k: any) => k.c[0].href.includes("partij=")) };
await planOfficieleTaak(metPartijen, 175);
await runner.alarm();
const partijStand = (await storage.get<OfficieleStand>("officieel"))!;
const fracties = Object.values(partijStand.stukken).flatMap((stuk) => stuk.kaart && stuk.bron.startsWith("tweedekamer:") ? [stuk] : []);
assert.deepEqual(fracties.map((stuk) => stuk.bron).sort(), ["tweedekamer:SP", "tweedekamer:VVD"]);
for (const stuk of fracties) assert.match(stuk.kaart!.bronnen[0].site, /^Tweede Kamer · Standpunt van de (SP|VVD)$/);

const { index } = buildSources(catalogus, { items: [afmKaart, nieuwskaart] } as any);
assert.equal(filterArtikelBronnen(afmKaart, index, new Set(["nl|afm"])), null);
assert.equal(filterArtikelBronnen(nieuwskaart, index, new Set(["nl|afm"])), nieuwskaart);
const kaartHtml = renderToStaticMarkup(createElement(KaartInhoud, { item: afmKaart, i: 0, bionic: false, onOpen: () => {}, zoekterm: "" }));
assert.match(kaartHtml, /AFM \(bewerkt\)/);
assert.doesNotMatch(kaartHtml, /Lees verder/);
for (const href of [officieel.l, fracties[0].kaart!.bronnen[0].href, "https://autoriteitpersoonsgegevens.nl/actueel/voorbeeld", "https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:HR:2026:1"]) {
  const i = { ...afmKaart, id: undefined, bronnen: [{ site: "Bron", href }] };
  const sjabloon = '<head></head><div id="root"></div>';
  assert.match(berichtHtml(sjabloon, i, dag), /name="robots" content="noindex"/);
  assert.match(berichtHtml(sjabloon, i, dag), /De tekst is bewerkt door Nieuws in het kort/);
  for (const xml of [nieuwsSitemap([i, nieuwskaart], dag), sitemap([i, nieuwskaart], dag, generatie)]) {
    assert.ok(!xml.includes(artikelPad(i, dag)));
    assert.ok(xml.includes(artikelPad(nieuwskaart, dag)));
  }
}
assert.match(homeNoscript({ gegenereerd: generatie, items: [afmKaart] }), /Bron: AFM.*bewerkt/);

// Een oude kant-en-klare body werd eerder zonder parsen geserveerd.
const oudGemengd = { ...afmKaart, officieel: undefined, bronnen: [...afmKaart.bronnen, ...nieuwskaart.bronnen] };
const body = JSON.stringify({ gegenereerd: generatie, items: [oudGemengd, nieuwskaart], filmpjes: [] });
const vooraf = voorafTekst(dag, await etag(body), body, now).replace(/ v=\d+ /, " v=2 ");
const response = await dagdata({ request: new Request("https://nieuwsinkort.nl/data.json"), env: {
  NIEUWS: { get: async (k) => k === "data-vooraf" ? vooraf : null }, ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
} });
assert.ok(response.ok);
assert.deepEqual(((await response.json()) as { items: Item[] }).items.map((i) => i.bronnen[0].href), [nos.l]);

// Bij een gewijzigde feedtekst of een verdwenen document komt de oude kaart niet mee.
const gewijzigd = { ...c.officieleClusters[0], c: [{ ...c.officieleClusters[0].c[0], s: "Gewijzigde voorwaarden." }] };
for (const officieleClusters of [[], [gewijzigd]]) {
  const uit = { ...c, officieleClusters, officieleStukken: stand.stukken, items: [] };
  toonOfficieleKaarten(uit);
  assert.deepEqual(uit.items, []);
}
await storage.put("officieel", stand);
ingetrokken = true;
await planOfficieleTaak({ ...c, now: volgende + 31 * 60e3, officieleStukken: stand.stukken }, 0);
await runner.alarm();
const naIntrekking = (await storage.get<OfficieleStand>("officieel"))!;
assert.ok(Object.values(naIntrekking.stukken).every((stuk) => !stuk.kaart));
