// #1683: een kaart met gewijzigde bron staat op alleen link; bij een volle wachtrij gaat die voor op nieuwe berichten.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet as lijst } from "../../functions/data.json";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad } from "../../src/artikelid";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import type { Job } from "../../worker/src/ophalen";
import type { OgCache } from "../../worker/src/opslag";
import kaart from "./fixtures/1683-herzien-bng.json";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";

const t0 = Date.parse("2026-12-30T10:00:00Z"), MIN = 60e3, CAP = 4;
const herzienCand: Cand = { cat: "tech", site: kaart.site, href: kaart.href, t: kaart.kop, s: `${kaart.ai} ${kaart.samenvatting}`, d: t0 - 120 * MIN };

// Nieuwe berichten met twee bronnen: die stonden vóór de fix altijd boven de oudere kaart met één bron.
const onderwerpen = ["Zwembad Heemstede sluit tijdelijk", "Spoorbrug Deventer weer open", "Kaasmarkt Alkmaar trekt recordpubliek", "Vuurtoren Texel krijgt verf",
  "Molenaar Kinderdijk stopt ermee", "Tulpenveiling Aalsmeer verhuist volgend voorjaar", "Havenkraan Vlissingen omgevallen", "IJsbaan Heerenveen verlengt seizoen"];
const nieuw: Cand[] = onderwerpen.flatMap((o, i) => ["NOS", "NU.nl"].map((site) => ({
  cat: "tech", site, href: `https://voorbeeld-${site === "NOS" ? "a" : "b"}.nl/${i}`, t: o,
  s: `${o}, meldt de organisatie woensdag. Bezoekers en omwonenden krijgen daarover deze week een brief met uitleg.`, d: t0 - i * MIN,
})));

function maakAi(controle: "goed" | "uitval" | "afgekeurd" = "goed", prompts?: string[]) {
  return { run: async (_m: string, o: any) => {
    const user = String(o.messages[1].content);
    prompts?.push(user);
    if (user.includes("Te controleren:\n")) {
      const paren = JSON.parse(user.split("Te controleren:\n")[1]);
      if (controle === "uitval") return { response: "geen json" };
      return { response: JSON.stringify({ items: paren.map((p: any) => ({ id: p.id, ok: controle === "goed", reden: "toeschrijving ontbreekt" })) }) };
    }
    const lijst = JSON.parse(user.split("Berichten:\n")[1].split("\nVolg per bericht")[0]);
    return { response: JSON.stringify({ items: lijst.map((b: any) => ({ id: b.id, kop: b.titel.split(" | ")[0], ai: b.tekst.split(". ")[0] + ".", samenvatting: b.tekst.split(" // ")[0], punten: [] })) }) };
  } };
}

const st: any = { datum: "2026-12-30", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} };
async function draai(cands: Cand[], now: number, stand: any = st, cap = CAP, controle?: Parameters<typeof maakAi>[0], prompts?: string[], linkkaarten?: { heeft: (k: { key: string }) => boolean }) {
  const c: any = {
    U: "2026-12-30", A: { iso: "2026-12-30" }, BUDGET: 9000, CAP: cap, force: true, interval: 60, model: "m", now, since: now - 24 * 3600e3, st: stand,
    env: {
      NIEUWS: { get: async () => null, put: async () => {} }, AI: maakAi(controle, prompts),
      FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([]) }) },
    },
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    linkkaarten, clusters: cluster(cands.map((x) => ({ ...x }))), cands, statItems: [], buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} },
  };
  await samenvattingen(c); await voorafArtikels(c); await budget(c); await items(c);
  return c;
}

const sleutel = normLink(kaart.href);
const eerste = await draai([herzienCand], t0);
const oudeMerk = st.sums[eerste.clusters[0].key]?.geverifieerd;
assert.ok(oudeMerk, "eerste run maakt een goedgekeurde samenvatting");

const gewijzigd = { ...herzienCand, s: `${herzienCand.s} De bank verwacht het probleem donderdag op te lossen.` };
const c = await draai([gewijzigd, ...nieuw], t0 + 30 * MIN);
assert.equal(c.clusters.length, onderwerpen.length + 1, "elk bericht een eigen cluster");
const k = c.clusters.find((x: any) => x.c.some((b: any) => normLink(b.href) === sleutel));
assert.ok(c.herzienClusters.has(k.key), "bronwijziging herkend");
assert.ok(c.sumOf(k), "de gewijzigde kaart krijgt in dezelfde run weer een samenvatting");
assert.notEqual(st.sums[k.key].geverifieerd, oudeMerk);
assert.equal(c.clusters.filter((x: any) => x !== k && c.sumOf(x)).length, CAP - 1, "de overige plekken blijven voor nieuwe berichten; maximum per run ongewijzigd");
console.log("✓ #1683: gewijzigde kaart gaat voor in de wachtrij");

// Meerdere gewijzigde kaarten tegelijk: eerst elk een samenvatting (los, F1/Voetbal/Auto mogen er één per run), dan de bron wijzigen.
const titels = [...onderwerpen, "Stadsmolen Weert draait weer", "Veerpont Gorinchem uit de vaart", "Bloemencorso Zundert zoekt vrijwilligers"];
const kaartje = (cat: string, i: number): Cand => ({
  cat, site: "NOS", href: `https://voorbeeld-a.nl/h/${i}`, t: titels[i],
  s: `${titels[i]}, meldt de organisatie woensdag. Bezoekers en omwonenden krijgen daarover deze week een brief met uitleg.`, d: t0 - 120 * MIN,
});

// `cats` van langst naar kortst wachtend; geeft terug welke kaarten (index) opnieuw een samenvatting kregen.
async function herzie(cats: string[], cap: number, neurons = 0) {
  const stand: any = { ...structuredClone(st), neurons: 0, calls: 0, sums: {}, links: {}, hashes: {}, art: {}, artJ: {}, aiGezien: {} };
  const kaarten = cats.map(kaartje);
  const keys: string[] = [];
  for (const k of kaarten) keys.push((await draai([k], t0, stand, cap)).clusters[0].key);
  keys.forEach((key, i) => { assert.ok(stand.sums[key], "beginsamenvatting"); stand.aiGezien[key] = t0 - (cats.length - i) * MIN; });
  const gewijzigd = kaarten.map((k) => ({ ...k, s: `${k.s} De organisatie verwacht donderdag meer te weten.` }));
  // omgekeerd aangeboden, zodat de volgorde niet toevallig uit de invoer komt
  stand.neurons = neurons;
  const run = await draai([...gewijzigd].reverse(), t0 + 30 * MIN, stand, cap);
  assert.equal(run.herzienClusters.size, cats.length, "alle bronwijzigingen herkend");
  return keys.flatMap((key, i) => run.sumOf(run.clusters.find((x: any) => x.key === key)) ? [i] : []);
}

assert.deepEqual(await herzie(["nl", "tech", "haarlem", "sport"], 4), [0, 1], "CAP 4: hooguit 2, langst wachtend eerst, ook niet via de gewone selectie");
assert.deepEqual(await herzie(Array(10).fill("nl"), 15), [0, 1, 2, 3, 4, 5, 6], "CAP 15: hooguit 7");
assert.deepEqual(await herzie(["nl"], 1), [0], "CAP 1: de enige gewijzigde kaart krijgt de beschikbare plek");
assert.deepEqual(await herzie(["nl", "tech"], 1), [0], "CAP 1: hooguit één herziening");
console.log("✓ #1683: gewijzigde kaarten samen hooguit de helft, langst wachtend eerst");

assert.deepEqual(await herzie(["f1", "f1", "f1", "voetbal", "voetbal", "auto", "auto"], 15), [0, 3, 5], "F1/Voetbal/Auto: één per run");
assert.deepEqual(await herzie(["tech", "f1", "nl", "haarlem"], 40, 8100), [2, 3], "tier 3: alleen NL en Haarlem");
console.log("✓ #1683: voorrang houdt de rubriekgrens voor F1, Voetbal en Auto aan");

for (const controle of ["uitval", "afgekeurd"] as const) {
  const stand = structuredClone(st);
  const tweedeWijziging = { ...gewijzigd, s: `${gewijzigd.s} Woensdag is er een nieuwe update.` };
  const mislukt = await draai([tweedeWijziging], t0 + 60 * MIN, stand, CAP, controle);
  const cluster = mislukt.clusters[0];
  assert.equal(mislukt.sumOf(cluster), null, "een oude samenvatting komt niet terug na een mislukte controle");
  assert.equal(stand.sums[cluster.key], undefined, "oude samenvatting is verwijderd");
  assert.equal(!!stand.somAfgekeurd[cluster.key], controle === "afgekeurd");
  assert.equal(mislukt.controleUitval.has(cluster.key), controle === "uitval");
  const opgeslagen = JSON.parse(JSON.stringify(stand));
  if (controle === "afgekeurd") {
    const geblokkeerd = await draai([tweedeWijziging, ...nieuw], t0 + 70 * MIN, opgeslagen);
    assert.ok(geblokkeerd.opgegeven(cluster), "inhoudelijke afkeuring blokkeert dezelfde bronversie");
    assert.equal(geblokkeerd.sumOf(cluster), null);
    assert.ok(opgeslagen.herzien[cluster.key], "afkeuring wist de herziening niet");
  }
  const kandidaat = controle === "afgekeurd" ? { ...tweedeWijziging, s: `${tweedeWijziging.s} De bank reageert donderdag opnieuw.` } : tweedeWijziging;
  const herstel = await draai([kandidaat, ...nieuw], t0 + 90 * MIN, opgeslagen);
  const hersteld = herstel.clusters.find((k: { key: string }) => k.key === cluster.key);
  assert.ok(hersteld && herstel.sumOf(hersteld), `na ${controle}: nog steeds voorrang zonder oude cache, ook met een volle wachtrij`);
  assert.equal(opgeslagen.sums[cluster.key].bijgewerkt, t0 + 90 * MIN);
  assert.equal(opgeslagen.herzien?.[cluster.key], undefined, "geslaagde herziening is afgerond");

  await draai(nieuw, t0 + 90 * MIN, stand);
  assert.equal(stand.herzien?.[cluster.key], undefined, "verdwenen clusters houden geen herziening vast");
}
console.log("✓ #1683: voorrang blijft behouden na technische uitval en afkeuring");

{
  const stand = structuredClone(st);
  const update = { ...gewijzigd, s: `${gewijzigd.s} Donderdag komt een nieuwe update.` };
  const uitval = await draai([update], t0 + 60 * MIN, stand, CAP, "uitval");
  const oud = uitval.clusters[0].key;
  const sinds = stand.herzien[oud].sinds;
  assert.ok(uitval.controleUitval.has(oud));
  stand.links = {}; // De opslagfase ruimt links zonder samenvatting op.
  const tweedeBron = { ...update, href: "https://voorbeeld-b.nl/bng", site: "NU.nl", d: update.d - MIN };
  const opgeslagen = JSON.parse(JSON.stringify(stand));
  const opnieuwUitval = await draai([update, tweedeBron, ...nieuw], t0 + 70 * MIN, opgeslagen, CAP, "uitval");
  const nieuwSleutel = normLink(tweedeBron.href);
  const verhuisd = opnieuwUitval.clusters.find((k: { key: string }) => k.key === nieuwSleutel);
  assert.equal(verhuisd?.c.length, 2);
  assert.notEqual(nieuwSleutel, oud);
  assert.ok(opnieuwUitval.controleUitval.has(nieuwSleutel), "herziening is geselecteerd ondanks de volle wachtrij");
  assert.equal(opgeslagen.herzien[nieuwSleutel].sinds, sinds);
  assert.equal(opgeslagen.herzien[oud], undefined);
  const herstel = await draai([update, tweedeBron, ...nieuw], t0 + 90 * MIN, opgeslagen);
  assert.ok(herstel.sumOf(verhuisd));
  assert.equal(opgeslagen.sums[nieuwSleutel].bijgewerkt, t0 + 90 * MIN);
  assert.equal(opgeslagen.herzien?.[nieuwSleutel], undefined);
}
console.log("✓ #1683: een oudere tweede bron neemt de wachttijd en voorrang over");

{
  const stand = { ...structuredClone(st), sums: {}, links: {}, hashes: {}, art: {}, aiGezien: {} };
  const oudeBron: Cand = {
    ...heeswijk.bronnen[0], cat: heeswijk.cat, t: heeswijk.kop, d: heeswijk.t,
    s: "In Heeswijk-Dinther werden negen woningen ontruimd rond 04.30 uur. De politie onderzoekt het voorwerp dat in de schuur is gevonden.",
  };
  const nieuweKop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
  const nieuweTekst = "Onderzoek door de Explosieven Opruimingsdienst Defensie wees uit dat er geen explosief was. De bewoners mochten rond 08.30 uur weer naar huis.";
  const gewijzigdeBron = { ...oudeBron, t: nieuweKop, s: nieuweTekst };
  const oudeFoto = "https://images.cdn.nos.nl/oud.jpg";
  const nieuweFoto = heeswijk.beelden[0];
  let ogCache: OgCache = {}, aangebodenFoto = oudeFoto, ogVragen = 0;
  async function publiceer(bron: Cand, nu: number, prompts?: string[]) {
    const run = await draai([bron], nu, stand, 1, "goed", prompts);
    run.opslag = {
      get: async () => structuredClone(ogCache),
      put: async (_key: string, cache: OgCache) => { ogCache = structuredClone(cache); },
    };
    run.env.FETCHER.get = () => ({ fetch: async (_url: string, init: RequestInit) => {
      const { jobs }: { jobs: Job[] } = JSON.parse(String(init.body));
      assert.deepEqual(jobs, [{ url: oudeBron.href, kind: "og" }]);
      ogVragen++;
      return Response.json(aangebodenFoto ? [{ url: oudeBron.href, ok: true, status: 200, text: aangebodenFoto }] : [{ url: oudeBron.href, ok: false, status: 500 }]);
    } });
    run.voegYtToe = () => {};
    run.verwerkYt = () => {};
    await fotos(run);
    assert.equal(run.items.length, 1);
    return run.items[0];
  }
  const eerst = await publiceer(oudeBron, t0);
  assert.deepEqual(eerst.beelden, [oudeFoto]);
  // De artikelpagina loopt achter op de korte RSS-correctie.
  const oudFeit = "De bewoners mogen nog niet terug naar hun woningen.";
  stand.art = { [normLink(oudeBron.href)]: [(oudFeit + " " + oudeBron.s + " ").repeat(12)] };
  await draai([oudeBron], t0, stand, 1);
  aangebodenFoto = "";
  const prompts: string[] = [];
  assert.ok(nieuweTekst.length < 150);
  const zonderFoto = await publiceer(gewijzigdeBron, t0 + MIN, prompts);
  assert.equal(prompts.length, 2, "samenvatting en feitencontrole");
  for (const prompt of prompts) {
    assert.ok(prompt.includes(nieuweTekst), "de korte RSS-correctie blijft in beide prompts staan");
    assert.ok(!prompt.includes(oudFeit), "de ongewijzigde artikeltekst spreekt de correctie niet tegen");
  }
  assert.equal(zonderFoto.kop, nieuweKop);
  assert.equal(zonderFoto.beelden, undefined, "bij een mislukte OG-fetch blijft de oude foto weg");
  aangebodenFoto = nieuweFoto;
  const daarna = await publiceer(gewijzigdeBron, t0 + 2 * MIN);
  assert.equal(ogVragen, 3, "de ongewijzigde URL wordt na de herziening opnieuw opgehaald");
  assert.deepEqual((await publiceer(gewijzigdeBron, t0 + 3 * MIN)).beelden, [nieuweFoto]);
  assert.equal(ogVragen, 3, "volgende run gebruikt de ververste OG-cache");
  assert.equal(eerst.kop, oudeBron.t);
  assert.equal(eerst.geverifieerd, true);
  assert.equal(daarna.id, eerst.id);
  assert.equal(daarna.kop, nieuweKop);
  assert.equal(daarna.geverifieerd, true);
  assert.equal(daarna.samenvatting, nieuweTekst);
  assert.deepEqual(daarna.beelden, heeswijk.beelden);
  assert.equal(stand.sums[normLink(oudeBron.href)].bijgewerkt, t0 + MIN);

  const dag = "2026-12-30", sjabloon = readFileSync("index.html", "utf8");
  const env = {
    ASSETS: { fetch: async (r: Request | string) => new URL(String((r as Request).url ?? r)).pathname === "/data.json"
      ? Response.json({ gegenereerd: new Date(t0).toISOString(), items: [eerst] }) : new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
    NIEUWS: { get: async (key: string) => key === "uur" ? { gegenereerd: new Date(t0 + 2 * MIN).toISOString(), items: [daarna] } : null },
  };
  const context = (pad: string) => ({ request: new Request(`https://nieuwsinkort.nl${pad}`), env, waitUntil: () => {} });
  const echteKlok = Date.now;
  Date.now = () => t0 + 2 * MIN;
  try {
    const data = await (await lijst(context("/data.json"))).json();
    const gepubliceerd = data.items.find((i: { id: string }) => i.id === daarna.id);
    assert.equal(gepubliceerd.kop, nieuweKop);
    assert.equal(gepubliceerd.geverifieerd, true);
    assert.equal(gepubliceerd.samenvatting, nieuweTekst);
    assert.deepEqual(gepubliceerd.beelden, heeswijk.beelden);
    const pagina = await detail(context(artikelPad(gepubliceerd, dag)));
    assert.equal(pagina.status, 200);
    const html = await pagina.text();
    assert.ok(html.includes(`<h1>${nieuweKop}</h1>`));
    assert.ok(html.includes(`<p>${nieuweTekst}</p>`));
    const momentopname = /<script type="application\/json" id="dagdata-start">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.ok(momentopname);
    assert.deepEqual(JSON.parse(momentopname), data, "detail start met dezelfde geverifieerde tekst en foto");
  } finally { Date.now = echteKlok; }
}
console.log("✓ #1683: herziene kop, geverifieerde tekst en foto blijven samen van Worker tot detail");

{
  const bron: Cand = { ...heeswijk.bronnen[0], cat: heeswijk.cat, t: heeswijk.kop, s: "", d: heeswijk.t };
  const link = normLink(bron.href);
  const artikel = `${heeswijk.samenvatting} ${heeswijk.punten.join(" ")}`;
  const stand = { ...structuredClone(st), sums: {}, links: {}, hashes: {}, art: { [link]: [artikel] }, aiGezien: {} };
  const eerst = await draai([bron], t0, stand, 1);
  assert.ok(eerst.sumOf(eerst.clusters[0])?.geverifieerd);

  const kop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
  const correctie = "Correctie: het bleek vuurwerk. De wijk is nu vrijgegeven.";
  const langeCache = structuredClone(stand);
  langeCache.sums = {};
  langeCache.links = {};
  langeCache.hashes = {};
  langeCache.art[link] = [artikel + " " + "Achtergrond bij het onderzoek van de politie ".repeat(40)];
  const basisMetCache = await draai([{ ...bron, s: heeswijk.samenvatting }], t0, langeCache, 1);
  assert.ok(basisMetCache.sumOf(basisMetCache.clusters[0])?.geverifieerd);
  const correctiePrompts: string[] = [];
  const kort = await draai([{ ...bron, t: kop, s: correctie }], t0 + MIN, langeCache, 1, "goed", correctiePrompts);
  assert.ok(kort.herzienClusters.has(link));
  assert.equal(kort.artikelGewijzigd.has(link), false);
  assert.equal(correctiePrompts.length, 0, "ongewijzigde artikeltekst is geen bewijs voor een te korte correctie");
  assert.equal(kort.sumOf(kort.clusters[0]), null, "ook de vorige samenvatting blijft verborgen");

  const prompts: string[] = [];
  const run = await draai([{ ...bron, t: kop }], t0 + MIN, stand, 1, "goed", prompts);
  assert.ok(run.herzienClusters.has(link), "de nieuwe kop start een herziening");
  assert.equal(run.artikelGewijzigd.has(link), false);
  assert.equal(prompts.length, 2, "samenvatting en feitencontrole");
  for (const prompt of prompts) assert.ok(prompt.includes(heeswijk.samenvatting), "de cache levert tekst voor beide prompts");
  const som = run.sumOf(run.clusters[0]);
  assert.equal(som?.kop, kop);
  assert.ok(som?.geverifieerd);
  assert.equal(stand.herzien, undefined, "geslaagde herziening is afgerond");
}
console.log("✓ #1683: na alleen een kopwijziging levert de artikelcache tekst bij lege RSS");

{
  const stand = { ...structuredClone(st), sums: {}, links: {}, hashes: {}, art: {}, aiGezien: {} };
  const oud = "In Heeswijk-Dinther werden negen woningen ontruimd rond 04.30 uur. De politie onderzoekt het voorwerp dat in de schuur is gevonden.";
  const achtergrond = " De hulpdiensten hebben de straat afgezet en een deel van de buurt is tijdelijk afgesloten voor verkeer. Bewoners kregen het verzoek om hun huis te verlaten en zich te melden bij de agenten aan het begin van de straat. De gemeente heeft een plek ingericht waar mensen kunnen wachten. Verkeer wordt omgeleid via de doorgaande weg. Agenten zijn bij de afzetting aanwezig om vragen te beantwoorden. De politie deelt informatie over het verloop van het onderzoek zodra die beschikbaar is.";
  const lang = (oud + achtergrond).slice(0, 599).trimEnd() + ".";
  const bronnen: Cand[] = heeswijk.bronnen.map((b, i) => ({
    ...b, cat: heeswijk.cat, t: heeswijk.kop, s: i < 2 ? lang : oud, d: heeswijk.t + i,
  }));
  const eerst = await draai(bronnen, t0, stand, 1);
  assert.ok(eerst.sumOf(eerst.clusters[0])?.geverifieerd);

  const correctie = "De Explosieven Opruimingsdienst stelde vast dat het voorwerp ongevaarlijk was. De bewoners mochten die ochtend weer naar huis.";
  const prompts: string[] = [];
  const run = await draai([bronnen[0], bronnen[1], { ...bronnen[2], s: correctie }], t0 + MIN, stand, 1, "goed", prompts);
  assert.equal(run.clusters.length, 1);
  const k: ReturnType<typeof cluster>[number] = run.clusters[0];
  assert.deepEqual(k.c.map((b) => b.href), bronnen.map((b) => b.href));
  assert.ok(run.herzienClusters.has(k.key));
  assert.equal(prompts.length, 2, "samenvatting en feitencontrole");
  const invoer = JSON.parse(prompts[0].split("Berichten:\n")[1])[0].tekst;
  const brontekst = JSON.parse(prompts[1].split("Te controleren:\n")[1])[0].brontekst;
  for (const tekst of [invoer, brontekst]) {
    assert.ok(tekst.startsWith(correctie), "de gewijzigde derde bron staat volledig vooraan");
    assert.ok(tekst.length <= 900, "de brontekst blijft binnen de invoerlimiet");
  }
}
console.log("✓ #1683: de correctie van de derde bron bereikt samenvatter en feitencontrole");

for (const positie of [3, 4, 6]) {
  const stand = { ...structuredClone(st), sums: {}, links: {}, hashes: {}, art: {}, aiGezien: {} };
  const basis = "Explosief gevonden in schuur in Heeswijk-Dinther";
  const omschrijving = "In Heeswijk-Dinther werden negen woningen ontruimd. De politie onderzoekt het voorwerp dat in de schuur is gevonden.";
  const uitgevers = ["NOS", "NU.nl", "AD", "Omroep Brabant", "RTL Nieuws", "AD Sport", "Hart van Nederland"];
  const titels = [basis, `${basis}, woningen ontruimd`, `${basis}, politie ter plaatse`, `${basis}, straat afgezet`];
  const bronnen: Cand[] = uitgevers.slice(0, positie + 1).map((site, i) => ({
    cat: "nl", site, href: `https://voorbeeld-${i}.nl/heeswijk`, t: titels[i % titels.length],
    s: omschrijving, d: t0 - 120 * MIN + i,
  }));
  const eerst = await draai(bronnen, t0, stand, 1);
  assert.ok(eerst.sumOf(eerst.clusters[0])?.geverifieerd);

  const kop = `${basis}, toch vuurwerk`;
  const correctie = "De Explosieven Opruimingsdienst stelde vast dat het voorwerp ongevaarlijk was. Bewoners mochten die ochtend weer naar huis.";
  const prompts: string[] = [];
  const wijziging = { ...bronnen[positie], t: kop, ...(positie > 3 ? { s: correctie } : {}) };
  const run = await draai([...bronnen.slice(0, positie), wijziging], t0 + MIN, stand, 1, "goed", prompts);
  assert.equal(run.clusters.length, 1);
  assert.ok(run.herzienClusters.has(run.clusters[0].key), "een correctie in de kaartbronnen start een herziening");
  assert.equal(prompts.length, 2, "samenvatting en feitencontrole");
  for (const prompt of prompts) {
    assert.ok(prompt.includes(kop), "de gewijzigde kop bereikt beide aanroepen");
    if (positie > 3) assert.ok(prompt.includes(correctie), "de gewijzigde tekst bereikt beide aanroepen");
  }
  if (positie > 3) assert.equal(run.sumOf(run.clusters[0])?.samenvatting, correctie);
}
console.log("✓ #1683: correcties van de vierde, vijfde en zesde kaartbron bereiken beide aanroepen");

{
  const stand: typeof st = { ...structuredClone(st), sums: {}, links: {}, hashes: {}, art: {}, aiGezien: {}, somAfgekeurd: { [sleutel]: t0 } };
  const wachtrij = { heeft: (k: { key: string }) => k.key === sleutel };
  const zesUur = t0 + 6 * 60 * MIN;
  const teVroeg: string[] = [];
  await draai([herzienCand], zesUur, stand, 1, "goed", teVroeg, wachtrij);
  assert.equal(teVroeg.length, 0, "een inhoudelijke afkeuring is pas na meer dan zes uur herkansbaar");
  await draai([herzienCand], zesUur + MIN, stand, 1, "goed", teVroeg);
  assert.equal(teVroeg.length, 0, "de vroege herkansing is alleen voor gepubliceerde linkkaarten");

  const goed = structuredClone(stand);
  const herstel = await draai([herzienCand], zesUur + MIN, goed, 1, "goed", [], wachtrij);
  assert.ok(herstel.sumOf(herstel.clusters[0])?.geverifieerd);
  assert.equal(goed.somAfgekeurd[sleutel], undefined);
  assert.equal(goed.somHerkansd?.[sleutel], undefined);

  const prompts: string[] = [];
  const afkeur = await draai([herzienCand], zesUur + MIN, stand, 1, "afgekeurd", prompts, wachtrij);
  assert.equal(prompts.length, 2, "één samenvatting en de verplichte feitencontrole");
  assert.equal(afkeur.sumOf(afkeur.clusters[0]), null);
  assert.equal(stand.somHerkansd[sleutel], true);
  const daarna = JSON.parse(JSON.stringify(stand));
  await draai([herzienCand], zesUur + 2 * MIN, daarna, 1, "goed", prompts, wachtrij);
  assert.equal(prompts.length, 2, "na opslag is de vervroegde herkansing verbruikt");
}
console.log("✓ #1683: één vervroegde herkansing met dezelfde feitencontrole");
