import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { onRequestGet as lijst } from "../../functions/data.json";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad } from "../../src/artikelid";
import { etag, merge, voorafTekst } from "../../src/dagdata";
import { maakControleTerugval } from "../../src/controle-terugval";
import { dagcacheBinding } from "../budget-do";

const item = JSON.parse(readFileSync("tests/regressie/fixtures/1683-heeswijk-dinther.json", "utf8"));
const dag = "2026-12-30";
const nieuweKop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
const oudPad = artikelPad(item, dag);
const nieuwPad = artikelPad({ ...item, kop: nieuweKop }, dag);
const leeg = maakControleTerugval({ ...item, geverifieerd: undefined, beelden: undefined }, nieuweKop);
const oudeKlok = Date.now;
const oudeCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
let nu = Date.parse("2026-12-30T09:00:00Z");
Date.now = () => nu;
const cache = new Map<string, Response>();
let voorCacheWrite: (() => Promise<false | void>) | undefined;
let leesfoutNaSchrijven = false;
let gelijktijdigeSchrijfbeurt: { body: string; tag: string } | undefined;
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
  match: async (r: Request) => {
    if (new URL(r.url).pathname === "/data.json" && leesfoutNaSchrijven) {
      leesfoutNaSchrijven = false;
      throw new Error("eenmalige leesfout na schrijven");
    }
    return cache.get(r.url)?.clone();
  },
  put: async (r: Request, response: Response) => {
    if (new URL(r.url).pathname === "/data.json" && await voorCacheWrite?.() === false) return;
    cache.set(r.url, response);
    if (new URL(r.url).pathname === "/data.json" && gelijktijdigeSchrijfbeurt) {
      const { body, tag } = gelijktijdigeSchrijfbeurt;
      gelijktijdigeSchrijfbeurt = undefined;
      const headers = new Headers(response.headers);
      headers.set("ETag", tag);
      for (const kop of ["X-Edge-Tot", "X-Edge-Hard"]) headers.set(kop, String(Number(headers.get(kop)) + 1000));
      cache.set(r.url, new Response(body, { headers }));
    }
  },
} } });
const datum = "2026-12-30T08:55:00Z";
const uur = { gegenereerd: datum, items: [item] };
const oudeBody = JSON.stringify({ ...uur, items: [leeg] });
let vooraf = voorafTekst(dag, await etag(oudeBody), oudeBody).replace(" v=7 ", " v=4 ");
const sjabloon = readFileSync("index.html", "utf8");
let slotAangevraagd: (() => void) | undefined;
const env = {
  BUDGET_DO: dagcacheBinding(() => slotAangevraagd?.()),
  ASSETS: { fetch: async (r: Request | string) => new URL(String((r as Request).url ?? r)).pathname === "/data.json"
    ? Response.json({ gegenereerd: "2026-12-29T18:00:00Z", items: [] }) : new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
  NIEUWS: { get: async (key: string) => key === "data-vooraf" ? vooraf : key === "uur" ? uur : null },
};
const lopend: Promise<unknown>[] = [];
const context = (pad: string) => ({ request: new Request(`https://nieuwsinkort.nl${pad}`), env, waitUntil: (p: Promise<unknown>) => { lopend.push(p); } });
const wachtOpCache = () => Promise.all(lopend.splice(0));
try {
  const respons = await lijst(context("/data.json"));
  const data = await respons.json();
  const gepubliceerd = data.items[0];
  assert.ok(gepubliceerd, JSON.stringify(data));
  assert.equal(gepubliceerd.id, item.id);
  assert.equal(gepubliceerd.kop, nieuweKop);
  assert.equal(gepubliceerd.geverifieerd, true);
  assert.equal(gepubliceerd.samenvatting, item.samenvatting);
  assert.deepEqual(gepubliceerd.beelden, item.beelden);
  await wachtOpCache();
  // Ook een vlak voor de edgeverversing opgehaalde lijst moet de browser hervalideren.
  for (const r of [respons, await lijst(context("/data.json"))]) {
    assert.equal(r.headers.get("Cache-Control"), "public, max-age=0, s-maxage=120, must-revalidate");
    assert.ok(r.headers.get("ETag"));
  }

  const oud = await detail(context(oudPad));
  assert.equal(oud.status, 301);
  assert.equal(oud.headers.get("Location"), nieuwPad);
  let pagina = await detail(context(nieuwPad));
  assert.equal(pagina.status, 200);
  const html = await pagina.text();
  assert.ok(html.includes(`<h1>${gepubliceerd.kop}</h1>`));
  assert.ok(html.includes(gepubliceerd.samenvatting));
  await wachtOpCache();

  // Ververs de dagdata terwijl de HTML van de vorige versie nog geldig is.
  nu += 121_000;
  const tekst = "Onderzoek wees uit dat er geen explosief lag. De bewoners mochten in de ochtend weer naar huis.";
  const nieuwBody = JSON.stringify({ ...uur, items: [{ ...gepubliceerd, samenvatting: tekst }] });
  vooraf = voorafTekst(dag, await etag(nieuwBody), nieuwBody);
  const startdata = (html: string) => {
    const momentopname = /<script type="application\/json" id="dagdata-start">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.ok(momentopname);
    return JSON.parse(momentopname);
  };
  try {
    // Cloudflare kan de schrijfactie afronden zonder de oude cache-entry te vervangen.
    voorCacheWrite = async () => false;
    const lijstBijStilleSchrijffout = await (await lijst(context("/data.json"))).json();
    assert.equal(lijstBijStilleSchrijffout.items[0].samenvatting, gepubliceerd.samenvatting);
    voorCacheWrite = async () => { throw new Error("cache tijdelijk onbeschikbaar"); };
    const bijSchrijffout = await detail(context(nieuwPad));
    assert.equal(bijSchrijffout.status, 200);
    const oudeHtml = await bijSchrijffout.text();
    const lijstBijSchrijffout = await (await lijst(context("/data.json"))).json();
    // Een geweigerde write levert het vers gebouwde antwoord, niet de oude terugval.
    assert.deepEqual(startdata(oudeHtml), lijstBijSchrijffout);
    assert.equal(lijstBijSchrijffout.items[0].samenvatting, tekst);
    assert.ok(oudeHtml.includes(tekst));
    await wachtOpCache();
  } finally { voorCacheWrite = undefined; }

  const tweedeTekst = "De Explosieven Opruimingsdienst vond geen bom. De omwonenden konden rond 08.30 uur terug.";
  const tweedeBody = JSON.stringify({ ...uur, items: [{ ...gepubliceerd, samenvatting: tweedeTekst }] });
  const tweedeTag = await etag(tweedeBody);
  let schrijfGestart!: () => void, rondSchrijvenAf!: () => void;
  const schrijven = new Promise<void>((klaar) => { schrijfGestart = klaar; });
  const afronden = new Promise<void>((klaar) => { rondSchrijvenAf = klaar; });
  voorCacheWrite = () => { schrijfGestart(); return afronden; };
  const lijstBezig = lijst(context("/data.json"));
  try {
    await schrijven;
  } finally {
    voorCacheWrite = undefined;
    leesfoutNaSchrijven = true;
    gelijktijdigeSchrijfbeurt = { body: tweedeBody, tag: tweedeTag };
    rondSchrijvenAf();
  }
  await wachtOpCache();
  const verseLijst = await lijstBezig;
  assert.equal(verseLijst.headers.get("ETag"), tweedeTag);
  const lijstNaVerversing = await verseLijst.json();
  assert.equal(leesfoutNaSchrijven, false);
  assert.equal(gelijktijdigeSchrijfbeurt, undefined);
  const detailNaVerversing = await detail(context(nieuwPad));
  assert.equal(detailNaVerversing.status, 200);
  const naHtml = await detailNaVerversing.text();
  assert.deepEqual(startdata(naHtml), lijstNaVerversing);
  assert.ok(naHtml.includes(`<p>${tweedeTekst}</p>`));
  assert.equal(lijstNaVerversing.items[0].samenvatting, tweedeTekst);
  assert.deepEqual(lijstNaVerversing.items[0].beelden, item.beelden);
  await wachtOpCache();

  // Eigen write mislukt terwijl een andere isolate intussen een nieuwere versie opslaat.
  nu += 121_000;
  const eigenBody = JSON.stringify({ ...uur, items: [{ ...gepubliceerd, samenvatting: "De politie sloot het onderzoek in de schuur af." }] });
  vooraf = voorafTekst(dag, await etag(eigenBody), eigenBody);
  const derdeTekst = "De burgemeester bedankte de omwonenden voor hun geduld tijdens het onderzoek.";
  const derdeBody = JSON.stringify({ ...uur, items: [{ ...gepubliceerd, samenvatting: derdeTekst }] });
  const derdeTag = await etag(derdeBody);
  voorCacheWrite = async () => {
    const [sleutel, oudeEntry] = [...cache].find(([url]) => url.includes("/data.json?_ec="))!;
    const headers = new Headers(oudeEntry.headers);
    headers.set("ETag", derdeTag);
    headers.set("X-Edge-Tot", String(nu + 120_000));
    headers.set("X-Edge-Hard", String(nu + 420_000));
    cache.set(sleutel, new Response(derdeBody, { headers }));
    throw new Error("cache tijdelijk onbeschikbaar");
  };
  try {
    const naMislukteWrite = await lijst(context("/data.json"));
    assert.equal(naMislukteWrite.headers.get("ETag"), derdeTag);
    assert.equal((await naMislukteWrite.json()).items[0].samenvatting, derdeTekst);
    await wachtOpCache();
  } finally { voorCacheWrite = undefined; }
  assert.ok((await (await detail(context(nieuwPad))).text()).includes(`<p>${derdeTekst}</p>`));
  await wachtOpCache();

  // Een tweede isolate slaat een correctie op terwijl de eerste nog oudere KV-data leest.
  nu += 121_000;
  const oudereVooraf = voorafTekst(dag, derdeTag, derdeBody);
  let kvGestart!: () => void, geefOudeData!: (vooraf: string) => void;
  const kvLeest = new Promise<void>((klaar) => { kvGestart = klaar; });
  const traagKvAntwoord = new Promise<string>((klaar) => { geefOudeData = klaar; });
  const traag = context("/data.json");
  const trageLijst = lijst({ ...traag, env: { ...env, NIEUWS: { get: async (key: string) => {
    if (key !== "data-vooraf") return env.NIEUWS.get(key);
    kvGestart();
    return traagKvAntwoord;
  } } } });
  try {
    await kvLeest;
    const [sleutel, oudeEntry] = [...cache].find(([url]) => url.includes("/data.json?_ec="))!;
    const headers = new Headers(oudeEntry.headers);
    headers.set("ETag", tweedeTag);
    headers.set("X-Edge-Tot", String(nu + 120_000));
    headers.set("X-Edge-Hard", String(nu + 420_000));
    cache.set(sleutel, new Response(tweedeBody, { headers }));
    assert.equal((await lijst(context("/data.json"))).headers.get("ETag"), tweedeTag);
  } finally { geefOudeData(oudereVooraf); }
  const naTrageVerversing = await trageLijst;
  assert.equal(naTrageVerversing.headers.get("ETag"), tweedeTag);
  assert.equal((await naTrageVerversing.json()).items[0].samenvatting, tweedeTekst);
  assert.equal((await lijst(context("/data.json"))).headers.get("ETag"), tweedeTag);
  assert.ok((await (await detail(context(nieuwPad))).text()).includes(`<p>${tweedeTekst}</p>`));
  await wachtOpCache();

  // Twee bundels hebben elk hun eigen lopendeBouw, maar delen het DO-slot en de edgecache.
  const { build } = createRequire(`${process.cwd()}/package.json`)("esbuild") as typeof import("esbuild");
  const bundel = await build({ entryPoints: ["functions/data.json.ts"], bundle: true, platform: "node", format: "esm", write: false });
  const code = Buffer.from(bundel.outputFiles[0].contents).toString("base64");
  const andereLijst: typeof lijst = (await import(`data:text/javascript;base64,${code}`)).onRequestGet;
  nu += 121_000;
  vooraf = voorafTekst(dag, tweedeTag, tweedeBody);
  let houdWriteVast!: () => void, geefWriteVrij!: () => void, meldTweedeSlot!: () => void;
  const writeGestart = new Promise<void>((klaar) => { houdWriteVast = klaar; });
  const vertraagdeWrite = new Promise<void>((klaar) => { geefWriteVrij = klaar; });
  const tweedeSlot = new Promise<void>((klaar) => { meldTweedeSlot = klaar; });
  let writes = 0;
  voorCacheWrite = async () => {
    writes++;
    if (writes !== 1) return;
    houdWriteVast();
    await vertraagdeWrite;
  };
  const achterloper = lijst(context("/data.json"));
  let correctie: Promise<Response>;
  try {
    await writeGestart;
    slotAangevraagd = meldTweedeSlot;
    const verzoek = context("/data.json");
    correctie = andereLijst({ ...verzoek, env: { ...env, NIEUWS: { get: async () => voorafTekst(dag, derdeTag, derdeBody) } } });
    await Promise.race([tweedeSlot, correctie]);
  } finally { geefWriteVrij(); slotAangevraagd = undefined; }
  try {
    const [oud, nieuw] = await Promise.all([achterloper, correctie]);
    assert.equal(writes, 1, "de tweede isolate moet de lopende write afwachten");
    assert.equal(oud.headers.get("ETag"), tweedeTag);
    assert.equal(nieuw.headers.get("ETag"), tweedeTag);
    assert.deepEqual(startdata(await (await detail(context(nieuwPad))).text()), await nieuw.json());
    await wachtOpCache();
  } finally { voorCacheWrite = undefined; }
  nu += 121_000;
  vooraf = voorafTekst(dag, derdeTag, derdeBody);
  assert.equal((await lijst(context("/data.json"))).headers.get("ETag"), derdeTag);
  assert.ok((await (await detail(context(nieuwPad))).text()).includes(`<p>${derdeTekst}</p>`));

  nu += 421_000;
  vooraf = voorafTekst(dag, await etag(oudeBody), oudeBody);
  const nieuw = await lijst(context("/data.json"));
  assert.equal((await nieuw.json()).items[0].alleenLink, true);
  await wachtOpCache();
  pagina = await detail(context(nieuwPad));
  assert.equal(pagina.status, 302);
  assert.equal(pagina.headers.get("Location"), item.bronnen[0].href);
  assert.equal(pagina.headers.get("Cache-Control"), "no-store");

  const vorigeVersie = { ...item, bijgewerkt: undefined, beelden: ["https://images.cdn.nos.nl/oud.jpg"], samenvatting: "De politie onderzoekt of het om een explosief gaat." };
  const herzieneVersie = { ...item, bijgewerkt: undefined, kop: nieuweKop };
  const samengevoegd = merge({ gegenereerd: "2026-12-30T08:00:00Z", items: [vorigeVersie] }, { ...uur, items: [herzieneVersie] }).items[0];
  for (const veld of ["kop", "ai", "samenvatting", "punten", "beelden"]) {
    assert.deepEqual(samengevoegd[veld], herzieneVersie[veld], veld);
  }
  // De vorige dag blijft vóór 06:00 bruikbaar ondanks de oude voorbereide respons.
  vooraf = voorafTekst(dag, await etag(oudeBody), oudeBody).replace(" v=7 ", " v=4 ");
  nu = Date.parse("2026-12-31T02:00:00Z");
  const nacht = await lijst(context("/data.json"));
  assert.equal(nacht.headers.get("X-Data-Verouderd"), null);
  assert.equal((await nacht.json()).items[0].samenvatting, item.samenvatting);
  await wachtOpCache();
  assert.equal((await detail(context(nieuwPad))).status, 200);
  await wachtOpCache();
  nu = Date.parse("2026-12-31T05:00:00Z");
  assert.equal((await detail(context(nieuwPad))).status, 301);
  const ochtend = await lijst(context("/data.json"));
  assert.equal(ochtend.headers.get("X-Data-Verouderd"), "1");
  assert.equal((await ochtend.json()).items.length, 0);
  await wachtOpCache();
} finally {
  Date.now = oudeKlok;
  if (oudeCaches) Object.defineProperty(globalThis, "caches", oudeCaches);
  else Reflect.deleteProperty(globalThis, "caches");
}
