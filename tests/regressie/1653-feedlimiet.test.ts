import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { merge } from "../../src/dagdata";
import { ams, midnight } from "../../src/tijd";
import { normLink } from "../../worker/src/cluster";
import { dagKandidaten, verifieerDag, type DagCache } from "../../worker/src/dagverificatie";
import type { Job, Res } from "../../worker/src/ophalen";
import type { Entry } from "../../worker/src/parse";
import type { RunCtx } from "../../worker/src/run-ctx";
import { fotos, voegCachekaartenToe } from "../../worker/src/run-media";
import { budget, items, kandidaten, routine, samenvattingen, voorafArtikels } from "../../worker/src/run-samenvatten";
import { uitgebreideInvoer } from "../../worker/src/samenvat-invoer";
import { leesVerder } from "../../worker/src/run-uitleg";
import { bronTekstKern, tekstHash, verificatieMerk } from "../../worker/src/verificatie";

const moment = JSON.parse(readFileSync("tests/fixtures/1616/respons-2912-1130.json", "utf8"));
const { kop, ai, samenvatting, punten, bronnen, t } = moment.items.find((i: { id: string }) => i.id === "13ujmhm5");
const oud: Entry = { t: kop, l: bronnen[0].href, s: samenvatting + " " + ai, d: t };
const som = { kop, ai, samenvatting, punten };
const feed = "https://www.autoweek.nl/rss/";
const andereFeed = "https://www.autoblog.nl/feed";
const id = normLink(oud.l);
const sleutel = tekstHash(id);
const nu = Date.parse("2026-12-29T10:30:00Z");
const recente = [
  ["Mazda vernieuwt de achterlichten van de CX-30", "Het gewijzigde ontwerp verschijnt volgend voorjaar bij de dealers."],
  ["Toyota presenteert een elektrische bestelbus", "De laadruimte is bedoeld voor leveringen in de binnenstad."],
  ["Volvo past de garantie voor gebruikte wagens aan", "De garantie geldt straks ook voor occasions die via een dealer zijn gekocht."],
].map(([t, s], i): Entry => ({ t, s, l: `https://www.autoweek.nl/autonieuws/artikel/nieuw-${i}/`, d: nu + (i + 1) * 60e3 }));

function beginState(): RunCtx["st"] {
  return {
    datum: ams(nu).iso, neurons: 0, calls: 0, runs: 1, hashes: {}, links: { [id]: id }, llm: {},
    sums: { [id]: { ...som, at: nu, geverifieerd: verificatieMerk(som), bronVersie: { rss: { [sleutel]: bronTekstKern(oud.t + "\n" + oud.s) }, art: {} } } },
  };
}

async function draai(entries: Entry[], st: RunCtx["st"], now = nu + 10 * 60e3, extraFeed: Entry[] = [], max?: number, stat?: RunCtx["stat"], opties: {
  maakSom?: typeof som;
  voetbalfeeds?: { url: string; site: string; entries: Entry[] }[];
} = {}) {
  const aiCalls: string[] = [], jobs: Job[] = [];
  const bron = (url: string, id: string, naam: string, max?: number, g = "auto") => ({ g, key: url, s: { id, naam, feeds: [{ url, max }] }, urls: [url] });
  const result = (url: string, entries: Entry[]): Res => ({ url, entries, ok: true, status: 200, ms: 1 });
  const voetbalfeeds = opties.voetbalfeeds || [];
  const c = {
    st, stat, now, since: midnight(now), A: ams(now), U: ams(now).iso, BUDGET: 9000, CAP: 40, interval: 60, force: true, model: "test",
    runner: {}, opslag: { get: async () => undefined, put: async () => {} }, ytControles: 1, verwerkYt: () => {}, voegYtToe: () => {},
    srcFeeds: [bron(feed, "autoweek", "AutoWeek", 3), bron(andereFeed, "autoblog", "Autoblog.nl", max),
      ...voetbalfeeds.map(({ url, site }) => bron(url, site, site, 1, "voetbal"))],
    R: new Map([[feed, result(feed, entries)], [andereFeed, result(andereFeed, extraFeed)],
      ...voetbalfeeds.map(({ url, entries }): [string, Res] => [url, result(url, entries)])]),
    env: {
      NIEUWS: { get: async () => null, put: async () => {} },
      AI: { run: async (_model: string, invoer: { messages: { content: string }[] }) => {
        const prompt = invoer.messages[1].content;
        aiCalls.push(prompt);
        if (opties.maakSom && prompt.includes("Te controleren:\n")) return { response: '{"items":[{"id":1,"ok":true}]}' };
        if (opties.maakSom && prompt.includes("Vat elk bericht samen")) {
          return { response: JSON.stringify({ items: [{ id: 1, ...opties.maakSom }] }) };
        }
        return { response: '{"items":[]}' };
      } },
      FETCHER: { idFromName: (x: string) => x, get: () => ({
        fetch: async (_url: string, req: { body: string }) => {
          const batch: Job[] = JSON.parse(req.body).jobs;
          jobs.push(...batch);
          return Response.json(batch.map((j) => ({ url: j.url, ok: true, status: 200, ms: 1, text: "", json: [] })));
        },
      }) },
    },
  } as unknown as RunCtx;
  await kandidaten(c);
  await routine(c);
  await samenvattingen(c);
  await voorafArtikels(c);
  await budget(c);
  await items(c);
  await fotos(c);
  await leesVerder(c);
  await voegCachekaartenToe(c);
  return { c, aiCalls, jobs };
}

const kaart = (c: RunCtx) => c.items.find((i) => i.bronnen.some((b: { href: string }) => normLink(b.href) === id));
const st = beginState();
const eerste = await draai([oud], st, nu);
assert.equal(kaart(eerste.c)?.samenvatting, samenvatting, "de gecontroleerde kaart is eerst binnen de limiet gepubliceerd");
const basis = await draai(recente, structuredClone(st));
const gezakt = await draai([...recente, oud], structuredClone(st));
assert.equal(kaart(gezakt.c)?.samenvatting, samenvatting, "de gezakte kaart houdt haar gecontroleerde samenvatting");
assert.equal(kaart(gezakt.c)?.id, kaart(eerste.c)?.id);
assert.deepEqual(gezakt.aiCalls, basis.aiCalls, "geen extra samenvatting, controle of uitleg");
assert.deepEqual(gezakt.jobs, basis.jobs, "geen extra artikel-, Jina- of fotofetch");
assert.equal(kaart(basis.c), undefined, "zonder het item in de feed verschijnt de kaart niet");

const leeg = beginState();
delete leeg.sums[id];
const ongecachet = await draai([...recente, oud], leeg);
assert.equal(kaart(ongecachet.c), undefined);
assert.deepEqual(ongecachet.aiCalls, basis.aiCalls);
const ongecontroleerd = beginState();
delete ongecontroleerd.sums[id].geverifieerd;
assert.equal(kaart((await draai([...recente, oud], ongecontroleerd)).c), undefined);

const gewijzigd = await draai([...recente, { ...oud, s: "Fiat komt niet naar de Autosalon in Brussel." }], beginState());
assert.equal(kaart(gewijzigd.c), undefined);
assert.deepEqual(gewijzigd.aiCalls, basis.aiCalls);
assert.deepEqual(gewijzigd.jobs, basis.jobs);

const artikelState = beginState();
const artikel = (oud.s + " ").repeat(3).trim();
artikelState.sums[id].bronVersie!.art[sleutel] = bronTekstKern(artikel);
artikelState.art = { [id]: [artikel] };
const metArtikel = await draai([...recente, oud], structuredClone(artikelState));
assert.equal(kaart(metArtikel.c)?.samenvatting, samenvatting);
assert.deepEqual(metArtikel.aiCalls, basis.aiCalls, "bestaande artikeltekst leidt ook zonder cached uitleg niet tot uitleg-AI");
assert.deepEqual(metArtikel.jobs, basis.jobs, "een oude artikelcache wordt voor een extra kaart niet ververst");
artikelState.art[id] = [artikel.replace(/mogelijk/g, "zeker niet")];
const artikelGewijzigd = await draai([...recente, oud], artikelState);
assert.equal(kaart(artikelGewijzigd.c), undefined, "bekende wijziging in artikeltekst laat de extra kaart weg");
assert.deepEqual(artikelGewijzigd.aiCalls, basis.aiCalls);
const artikelNogGewijzigd = await draai([...recente, oud], artikelState, nu + 20 * 60e3);
assert.equal(kaart(artikelNogGewijzigd.c), undefined, "de volgende run kent de wijziging nog");

const zelfdeVerhaal = { ...oud, l: "https://www.autoblog.nl/nieuws/test-fiat-koala-autosalon" };
const dubbel = await draai([...recente, oud], beginState(), nu + 10 * 60e3, [oud, zelfdeVerhaal]);
const verhaalKaarten = (c: RunCtx) => c.items.filter((i) => i.kop === kop);
assert.equal(verhaalKaarten(dubbel.c).length, 1, "een link die ook in een gewone feed staat telt maar één keer");

const budgetOp = () => ({ ...beginState(), neurons: 9000 });
const tijd = nu + 10 * 60e3;

await test("#1657: twee beschrijvingen van de Fiat Koala leveren onder de feedlimiet één publieke kaart op", async () => {
  const auto = {
    ...oud, t: "Fiat laat stadsauto vermoedelijk voor het eerst zien op Brusselse beurs",
    s: "Onder een doek op de stand van de Italiaanse fabrikant staat vermoedelijk een elektrische stadsauto.",
  };
  const ander = {
    ...oud, t: "Een afgedekte elektrische Koala staat klaar voor de Belgische autoshow",
    s: "De Italiaanse fabrikant brengt mogelijk zijn kleinste elektrische auto mee.", l: "https://www.autoblog.nl/nieuws/koala-autoshow",
  };
  const anderSom = {
    kop: "Elektrische Koala van Fiat vermoedelijk te zien op autobeurs",
    ai: "De Italiaanse fabrikant heeft vermoedelijk zijn kleinste elektrische auto onder een doek gezet op zijn stand in Brussel.",
    samenvatting: "Op de Belgische autoshow verwacht Fiat de Koala te onthullen. De fabrikant houdt de stadsauto voorlopig nog afgedekt.",
    punten: [],
  };
  for (const neurons of [9000, 0]) {
    const st = { ...beginState(), neurons };
    st.sums[id].bronVersie!.rss[sleutel] = bronTekstKern(auto.t + "\n" + auto.s);
    const anderId = normLink(ander.l);
    st.links[anderId] = anderId;
    st.sums[anderId] = {
      ...anderSom, at: nu, geverifieerd: verificatieMerk(anderSom),
      bronVersie: { rss: { [tekstHash(anderId)]: bronTekstKern(ander.t + "\n" + ander.s) }, art: {} },
    };
    const basis = await draai(recente, structuredClone(st), tijd, [ander], 3);
    const gezakt = await draai([...recente, auto], st, tijd, [ander], 3);
    assert.equal(gezakt.c.cacheItems?.length, 1, "de gecontroleerde cachekaart bereikt de extra dagcontrole");
    const echteTijd = Date.now;
    try {
      Date.now = () => tijd;
      const publiek = merge(null, { items: gezakt.c.items, gegenereerd: new Date(tijd).toISOString() });
      assert.deepEqual(publiek.items.map((i: { kop: string }) => i.kop), [anderSom.kop]);
    } finally {
      Date.now = echteTijd;
    }
    assert.deepEqual(gezakt.c.items, basis.c.items, "de gewone kaart behoudt alle velden");
    assert.deepEqual(gezakt.aiCalls, basis.aiCalls);
    assert.deepEqual(gezakt.jobs, basis.jobs);

    const cachekaart = gezakt.c.cacheItems![0];
    const gewoneKaart = basis.c.items[0];
    const cache: DagCache = {};
    const samengevoegd = await verifieerDag([gewoneKaart, cachekaart], {
      cache, nu: tijd, vraag: async () => '{"paren":[{"id":"0:1","zelfde":true}]}',
    });
    assert.equal(samengevoegd.length, 1, "het paar kan een bekend samenvoegoordeel krijgen");
    const metOordeel = await draai([...recente, auto], { ...st, dagOordelen: cache }, tijd, [ander], 3);
    assert.deepEqual(metOordeel.c.items, basis.c.items, "ook een bekend ja houdt de gewone kaart intact");
    const beideCache = { items: [], cacheItems: [gewoneKaart, cachekaart], st: { dagOordelen: cache }, now: tijd } as unknown as RunCtx;
    await voegCachekaartenToe(beideCache);
    assert.equal(beideCache.items.length, 1, "een bekend ja voegt de twee cachekaarten samen");
    assert.equal(beideCache.items[0].bronnen.length, 2);
  }
});

await test("#1657: een sterkere cachegroep verdringt een bekend samenvoegoordeel niet", async (t) => {
  const vers: Entry = {
    t: "Een afgedekte elektrische Koala staat klaar voor de Belgische autoshow",
    s: "De Italiaanse fabrikant brengt mogelijk zijn kleinste elektrische auto mee.",
    l: "https://www.autoblog.nl/nieuws/koala-autoshow", d: nu + 2000,
  };
  const cacheEen: Entry = {
    t: "Stadswagentje houdt bezoekers in spanning",
    s: "De Belgische autoshow zou de presentatie van de Fiat Koala krijgen.",
    l: "https://www.autoweek.nl/autonieuws/artikel/italiaans-primeurtje/", d: nu,
  };
  const cacheTwee: Entry = {
    t: "Compacte vierzitter uit Turijn wacht op onthulling",
    s: "Bezoekers moeten tot de opening geduld hebben.",
    l: "https://www.autoblog.nl/nieuws/primeur-in-de-heizel", d: nu + 1000,
  };
  const cacheKop = "Een stadswagentje verstopt onder het zeil in de Heizel";
  const opgeslagen = [{
    kop: "Elektrische Koala van Fiat vermoedelijk te zien op autobeurs",
    ai: "De Italiaanse fabrikant heeft vermoedelijk zijn kleinste elektrische auto onder een doek gezet op zijn stand in Brussel.",
    samenvatting: "Op de Belgische autoshow verwacht Fiat de Koala te onthullen. De fabrikant houdt de stadsauto voorlopig nog afgedekt.",
  }, {
    kop: cacheKop,
    ai: "De Italiaanse fabrikant heeft zijn elektrische Koala onder een doek op zijn stand in Brussel gezet.",
    samenvatting: "Op de Belgische autoshow wordt het kleinste model van Fiat waarschijnlijk onthuld.",
  }, {
    kop: cacheKop,
    ai: "Onder de hoes schuilt volgens kenners een compacte vierzitter uit Turijn die binnenkort aan bezoekers wordt gepresenteerd.",
    samenvatting: "Volgens aanwezigen verdwijnt het doek pas bij de opening. Voorlopig zien bezoekers alleen het silhouet.",
  }];
  const st = budgetOp();
  for (const [i, e] of [vers, cacheEen, cacheTwee].entries()) {
    const link = normLink(e.l), s = { ...opgeslagen[i], punten: [] };
    st.links[link] = link;
    st.sums[link] = {
      ...s, at: nu, geverifieerd: verificatieMerk(s),
      bronVersie: { rss: { [tekstHash(link)]: bronTekstKern(e.t + "\n" + e.s) }, art: {} },
    };
  }
  const basis = await draai(recente, structuredClone(st), tijd, [vers], 1);
  const onderLimiet = [...recente, cacheEen];
  const eerste = await draai(onderLimiet, structuredClone(st), tijd, [vers, cacheTwee], 1);
  assert.equal(eerste.c.cacheItems?.length, 2);
  assert.deepEqual(eerste.c.items, basis.c.items, "zonder het oordeel blokkeert het onbekende paar");
  const gewoon = basis.c.items[0];
  const extra = eerste.c.cacheItems!.find((i) => i.bronnen[0].href === cacheEen.l)!;
  const cache: DagCache = {};
  const samengevoegd = await verifieerDag([gewoon, extra], {
    cache, nu: tijd, vraag: async () => '{"paren":[{"id":"0:1","zelfde":true}]}',
  });
  assert.equal(samengevoegd.length, 1);
  assert.equal(Object.keys(cache).length, 1, "het samenvoegoordeel is gecachet");

  const tweede = await draai(onderLimiet, { ...st, dagOordelen: cache }, tijd, [vers, cacheTwee], 1);
  const echteTijd = Date.now;
  try {
    Date.now = () => tijd;
    const publiek = merge(null, { items: tweede.c.items, gegenereerd: new Date(tijd).toISOString() });
    assert.deepEqual(publiek.items.map((i: { kop: string }) => i.kop), [opgeslagen[0].kop]);
  } finally {
    Date.now = echteTijd;
  }
  assert.deepEqual(tweede.c.items, basis.c.items);
  assert.deepEqual(tweede.aiCalls, []);
  assert.deepEqual(tweede.jobs, basis.jobs);

  const alleCache = { items: [], cacheItems: [gewoon, ...eerste.c.cacheItems!], st: { dagOordelen: cache }, now: tijd } as unknown as RunCtx;
  await voegCachekaartenToe(alleCache);
  assert.deepEqual(alleCache.items, [gewoon], "ook tussen twee extra cachegroepen blijft het bij één kaart");

  await t.test("een opgenomen of tegengehouden cachekaart blijft indirecte duplicaten blokkeren", async () => {
    const bovenLimiet = [cacheTwee, { ...vers, d: nu - 1000 }];
    const basis = await draai(recente, structuredClone(st), tijd, [cacheTwee], 1);
    for (const dagOordelen of [cache, {}]) {
      const run = await draai(onderLimiet, { ...structuredClone(st), dagOordelen }, tijd, bovenLimiet, 1);
      assert.deepEqual(run.c.cacheItems?.map((i) => i.bronnen[0].href).sort(), [cacheEen.l, vers.l].sort());
      assert.deepEqual(run.c.items, basis.c.items, "alleen de gewone kaart blijft over");
      assert.deepEqual(run.aiCalls, []);
      assert.deepEqual(run.jobs, basis.jobs);
      assert.deepEqual(await verifieerDag([...basis.c.items, ...run.c.cacheItems!].reverse(), {
        basis: new Set(basis.c.items), cache: dagOordelen, nu: tijd,
      }), basis.c.items, "de invoervolgorde verandert de uitkomst niet");
      const echtNu = Date.now;
      try {
        Date.now = () => tijd;
        const publiek = merge(null, { items: run.c.items, gegenereerd: new Date(tijd).toISOString() });
        assert.deepEqual(publiek.items.map((i: { kop: string }) => i.kop), [cacheKop]);
      } finally {
        Date.now = echtNu;
      }
    }
  });
});

const zonderExtra = await draai(recente, budgetOp(), tijd, [zelfdeVerhaal]);
assert.equal(verhaalKaarten(zonderExtra.c).length, 0, "de gewone kandidaat heeft geen kaart");
const metExtra = await draai([...recente, oud], budgetOp(), tijd, [zelfdeVerhaal]);
assert.equal(kaart(metExtra.c)?.samenvatting, samenvatting, "een ongepubliceerde gewone kandidaat verdringt de cachekaart niet");
assert.deepEqual(metExtra.aiCalls, zonderExtra.aiCalls);
assert.deepEqual(metExtra.jobs, zonderExtra.jobs);

const tweeCaches = budgetOp();
const anderId = normLink(zelfdeVerhaal.l);
tweeCaches.links[anderId] = anderId;
tweeCaches.sums[anderId] = { ...tweeCaches.sums[id], bronVersie: { rss: { [tekstHash(anderId)]: bronTekstKern(zelfdeVerhaal.t + "\n" + zelfdeVerhaal.s) }, art: {} } };
const gepubliceerd = await draai([...recente, oud], structuredClone(tweeCaches), tijd, [zelfdeVerhaal]);
assert.equal(verhaalKaarten(gepubliceerd.c).length, 1, "een gepubliceerde gewone kaart dekt de extra kaart");
assert.equal(kaart(gepubliceerd.c), undefined, "de gewone kaart krijgt geen bron van buiten de limiet");
const andereRecente = recente.map((e, i) => ({ ...e, l: `https://www.autoblog.nl/nieuws/test-nieuw-${i}` }));
const beideGezakt = await draai([...recente, oud], structuredClone(tweeCaches), tijd, [...andereRecente, zelfdeVerhaal], 3);
assert.equal(verhaalKaarten(beideGezakt.c).length, 1, "twee geldige aparte caches houden samen één kaart");
assert.equal(verhaalKaarten(beideGezakt.c)[0].samenvatting, samenvatting);
const gewijzigdNaastGeldig = await draai([...recente, { ...oud, s: "Fiat komt niet naar de Autosalon in Brussel." }], tweeCaches, tijd, [...andereRecente, zelfdeVerhaal], 3);
assert.equal(verhaalKaarten(gewijzigdNaastGeldig.c).length, 1);
assert.equal(kaart(gewijzigdNaastGeldig.c), undefined, "alleen de ongewijzigde bron blijft over");
assert.deepEqual(gewijzigdNaastGeldig.aiCalls, beideGezakt.aiCalls);
assert.deepEqual(gewijzigdNaastGeldig.jobs, beideGezakt.jobs);

const feedTekst = [
  "Fiat onderzoekt of de compacte Koala op de Autosalon in Brussel kan worden getoond.",
  "De fabrikant heeft de onthulling nog niet bevestigd en houdt de precieze planning voorlopig intern.",
  "Bezoekers van de beurs kunnen op de stand van Fiat verschillende andere compacte modellen bekijken.",
  "De definitieve indeling van de stand wordt pas kort voor het evenement bekendgemaakt.",
].join("\n");
const uitgebreid = { ...oud, feedTekst };
const tweedeBron = { ...zelfdeVerhaal, s: "Autoblog volgt de voorbereidingen voor de presentatie van de Fiat Koala.", d: oud.d! + 1 };
const gedeeld = budgetOp();
gedeeld.links[anderId] = id;
const gedeeldeSom = gedeeld.sums[id];
gedeeldeSom.bronVersie!.rss[tekstHash(anderId)] = bronTekstKern(tweedeBron.t + "\n" + tweedeBron.s);
gedeeldeSom.extraInvoer = uitgebreideInvoer([oud.s, tweedeBron.s].join(" // ").slice(0, 900), [feedTekst]);
assert.ok(gedeeldeSom.extraInvoer.endsWith(feedTekst));
const metTweedeBron = await draai([...recente, uitgebreid], structuredClone(gedeeld), tijd, [...andereRecente, tweedeBron], 3);
assert.equal(verhaalKaarten(metTweedeBron.c).length, 1);
assert.equal(kaart(metTweedeBron.c)?.bronnen.length, 2);
const zonderTweedeBron = await draai([...recente, uitgebreid], structuredClone(gedeeld), tijd, andereRecente, 3);
assert.equal(kaart(zonderTweedeBron.c)?.samenvatting, samenvatting, "ongewijzigde volledige feedtekst volstaat na het wegvallen van de tweede bron");
assert.equal(kaart(zonderTweedeBron.c)?.bronnen.length, 1);
const herzieneFeed = { ...uitgebreid, feedTekst: feedTekst.replace("wordt pas kort voor", "is ruim voor") };
const naHerziening = await draai([...recente, herzieneFeed], gedeeld, tijd, andereRecente, 3);
assert.equal(kaart(naHerziening.c), undefined, "gewijzigde volledige feedtekst blokkeert de oude cache");
assert.deepEqual(zonderTweedeBron.aiCalls, naHerziening.aiCalls);
assert.deepEqual(zonderTweedeBron.jobs, naHerziening.jobs);

const metRoutine = await draai([...recente, oud], budgetOp(), tijd, [zelfdeVerhaal], undefined, {
  gegenereerd: new Date(nu).toISOString(),
  items: [{ ...som, t, cat: "auto", geverifieerd: true, bronnen: [{ site: "Autoblog.nl", href: zelfdeVerhaal.l }] }],
});
assert.equal(verhaalKaarten(metRoutine.c).length, 0, "de routine dekt de extra kaart");
assert.equal(metRoutine.c.statItems.length, 1);

const gisteren = { ...oud, d: midnight(nu) - 60e3 };
assert.equal(kaart((await draai([...recente, gisteren], beginState())).c), undefined);

const dagFixture: { items: (Parameters<typeof dagKandidaten>[0][number] & { id: string; t: number })[] } =
  JSON.parse(readFileSync("tests/fixtures/joey/dagontdubbel-algemeen-2512.json", "utf8"));
const finland = dagFixture.items.find((i) => i.id === "8ugltw26")!;
const beren = dagFixture.items.find((i) => i.id === "37z06d83")!;
const los = [beren, finland];
assert.equal(dagKandidaten(los).length, 1, "de twee gebeurtenissen vormen een grijs paar");
assert.deepEqual(await verifieerDag(los), los, "boven de limiet blijven de kaarten zonder oordeel los");
const cacheToevoegen = async (items: typeof los, cacheItems: typeof los, dagOordelen: DagCache = {}) => {
  const c = { items, cacheItems, st: { dagOordelen }, now: Math.max(beren.t, finland.t) } as unknown as RunCtx;
  await voegCachekaartenToe(c);
  return c.items;
};
assert.deepEqual(await cacheToevoegen([finland], [beren]), [finland], "een onbekend paar geeft voorrang aan de gewone kaart");
assert.deepEqual(await cacheToevoegen([], los), [beren], "bij twee cachekaarten met een onbekend paar blijft de nieuwste over");
const losOordeel: DagCache = {};
await verifieerDag(los, {
  cache: losOordeel, nu: Math.max(beren.t, finland.t),
  vraag: async () => '{"paren":[{"id":"0:1","zelfde":false}]}',
});
assert.deepEqual(await cacheToevoegen([finland], [beren], losOordeel), los, "een bekend nee laat de extra kaart toe");
assert.deepEqual(await cacheToevoegen([], los, losOordeel), los, "twee cachekaarten met een bekend nee blijven los");

await test("#1657: een sportmatch via een cachekaart houdt beide cachekaarten tegen", async (test) => {
  const fixture: { kop: string; cat: string; ai: string; t: number; bronnen: { site: string; href: string }[] }[] =
    JSON.parse(readFileSync("tests/fixtures/sport-dubbel-31-10.json", "utf8"));
  const sport = fixture.map((i) => ({ ...i, geverifieerd: true }));
  const gewoon = sport.find((i) => i.kop === "Kjeld Nuis wint 1500 meter in Thialf" && i.bronnen.length === 1)!;
  const brug = sport.find((i) => i.kop === "Nuis wint 1.500 meter na griep")!;
  const nieuw = {
    ...brug, kop: "Na griep is teruggekeerde schaatser de snelste", t: brug.t + 1000,
    ai: "Ondanks de griep won de sporter de race en plaatste hij zich zo voor de wereldbeker.",
    bronnen: [{ site: "AD", href: "https://www.ad.nl/schaatsen/teruggekeerde-schaatser-de-snelste/" }],
  };
  const los = sport.find((i) => i.kop.startsWith("Pogacar"))!;
  const nu = Math.max(gewoon.t, nieuw.t, los.t);
  const dagOordelen: DagCache = {};
  await verifieerDag([nieuw, brug], {
    cache: dagOordelen, nu, vraag: async () => '{"paren":[{"id":"0:1","zelfde":true}]}',
  });
  assert.equal(Object.keys(dagOordelen).length, 1, "de twee extra kaarten hebben een gecachet ja");

  const run = test.mock.fn(async () => { throw new Error("Onverwachte AI-aanroep"); });
  const c = { items: [gewoon], cacheItems: [brug, nieuw, los], st: { dagOordelen }, now: nu, env: { AI: { run } } } as unknown as RunCtx;
  const origineel = structuredClone(gewoon);
  await voegCachekaartenToe(c);
  test.mock.method(Date, "now", () => nu);
  const publiek = merge(null, { items: c.items, gegenereerd: new Date(nu).toISOString() });
  assert.deepEqual(publiek.items.map((i: { kop: string }) => i.kop).sort(), [gewoon.kop, los.kop].sort());
  assert.strictEqual(c.items.find((i) => i.kop === gewoon.kop), gewoon);
  assert.deepEqual(gewoon, origineel);

  const alleenCache = { ...c, items: [], cacheItems: [gewoon, brug] };
  await voegCachekaartenToe(alleenCache);
  assert.deepEqual(alleenCache.items, [brug], "een sportmatch zonder dagoordeel bundelt geen bronnen");
  assert.equal(run.mock.callCount(), 0);
});

test("een transferkaart behoudt vijf bronnen onder de feedlimiet", async () => {
  const transfer = moment.items.find((i: { id: string }) => i.id === "5s4fjosb");
  const transferSom = { kop: transfer.kop, ai: transfer.ai, samenvatting: transfer.samenvatting, punten: transfer.punten };
  const feeds = [
    ["ESPN NL", "https://www.espn.nl/voetbal/"],
    ["VI", "https://www.vi.nl/nieuws/"],
    ["Voetbalzone", "https://www.voetbalzone.nl/nieuws/"],
    ["VoetbalPrimeur", "https://www.voetbalprimeur.nl/nieuws/"],
    ["AD", "https://www.ad.nl/voetbal/"],
  ].map(([site, url], i) => ({
    site, url,
    oud: { t: transfer.kop, s: transfer.ai, l: i === 0 ? transfer.bronnen[0].href : url + "besiktas-hadj-moussa", d: transfer.t + i },
    nieuw: { t: "KV Mechelen heeft dit seizoen veel Nederlandse spelers", s: "", l: url + "kv-mechelen", d: nu + 60e3 },
  }));
  const st: RunCtx["st"] = { ...beginState(), links: {}, sums: {} };
  const eerste = await draai([], st, nu, [], undefined, undefined, {
    maakSom: transferSom, voetbalfeeds: feeds.map((f) => ({ ...f, entries: [f.oud] })),
  });
  const kaarten = (c: RunCtx) => c.items.filter((i) => i.kop === transfer.kop);
  assert.equal(kaarten(eerste.c).length, 1, "binnen de limiet verschijnt één transferkaart");
  assert.equal(kaarten(eerste.c)[0].bronnen.length, 5);
  const somId = st.links[normLink(feeds[0].oud.l)];
  assert.equal(Object.keys(st.sums[somId].bronVersie!.rss).length, 4);
  const speel = (oudeBron: (f: typeof feeds[number], i: number) => Entry[]) => draai([], structuredClone(st), tijd, [], undefined, undefined, {
    voetbalfeeds: feeds.map((f, i) => ({ ...f, entries: [f.nieuw, ...oudeBron(f, i)] })),
  });
  const basis = await speel(() => []);
  const gezakt = await speel((f) => [f.oud]);
  assert.equal(kaarten(gezakt.c).length, 1, "onder de limiet blijft één transferkaart zichtbaar");
  assert.deepEqual(kaarten(gezakt.c)[0].bronnen, kaarten(eerste.c)[0].bronnen);
  assert.equal(kaarten(gezakt.c)[0].samenvatting, transfer.samenvatting);
  const gewijzigd = await speel((f, i) => [i === 3 ? { ...f.oud, s: "Besiktas ziet definitief af van de huurdeal." } : f.oud]);
  assert.equal(kaarten(gewijzigd.c).length, 0);
  for (const run of [gezakt, gewijzigd]) {
    assert.deepEqual(run.aiCalls, basis.aiCalls);
    assert.deepEqual(run.jobs, basis.jobs);
  }
});

test("een AutoWeek-kaart behoudt de samenvatting uit vier gecachete alinea's", async () => {
  const art = { [id]: feedTekst.split("\n") };
  const st: RunCtx["st"] = { ...beginState(), links: {}, sums: {}, art, artAt: { [id]: nu } };
  const eerste = await draai([oud], st, nu, [], undefined, undefined, { maakSom: som });
  assert.equal(kaart(eerste.c)?.samenvatting, samenvatting, "binnen de limiet ontstaat een gecontroleerde samenvatting");
  assert.ok(st.sums[id].extraInvoer?.endsWith(feedTekst), "de opgeslagen invoer bevat alle vier alinea's met regeleinden");
  const gezakt = await draai([...recente, oud], structuredClone(st));
  assert.equal(kaart(gezakt.c)?.samenvatting, samenvatting, "onder de limiet blijft dezelfde samenvatting zichtbaar");
  assert.equal(kaart(gezakt.c)?.id, kaart(eerste.c)?.id);
  art[id][3] = "De definitieve indeling van de stand is inmiddels bekendgemaakt.";
  const gewijzigd = await draai([...recente, oud], st);
  assert.equal(kaart(gewijzigd.c), undefined);
  for (const run of [gezakt, gewijzigd]) {
    assert.deepEqual(run.aiCalls, basis.aiCalls);
    assert.deepEqual(run.jobs, basis.jobs);
  }
});

console.log("✓ feedlimiet hergebruikt alleen gecontroleerde, actuele cache zonder extra AI of artikelverzoeken");
