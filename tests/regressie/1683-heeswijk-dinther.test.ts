import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet as lijst } from "../../functions/data.json";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad } from "../../src/artikelid";
import { etag, merge, voorafTekst } from "../../src/dagdata";
import { maakControleTerugval } from "../../src/controle-terugval";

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
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
  match: async (r: Request) => cache.get(r.url)?.clone(),
  put: async (r: Request, response: Response) => { cache.set(r.url, response); },
} } });
const datum = "2026-12-30T08:55:00Z";
const uur = { gegenereerd: datum, items: [item] };
const oudeBody = JSON.stringify({ ...uur, items: [leeg] });
let voorafLezingen = 0;
let vooraf = voorafTekst(dag, await etag(oudeBody), oudeBody).replace(" v=7 ", " v=4 ");
const sjabloon = readFileSync("index.html", "utf8");
const env = {
  ASSETS: { fetch: async (r: Request | string) => new URL(String((r as Request).url ?? r)).pathname === "/data.json"
    ? Response.json({ gegenereerd: "2026-12-29T18:00:00Z", items: [] }) : new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
  NIEUWS: { get: async (key: string) => {
    if (key === "data-vooraf") { voorafLezingen++; return vooraf; }
    return key === "uur" ? uur : null;
  } },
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

  const oud = await detail(context(oudPad));
  assert.equal(oud.status, 301);
  assert.equal(oud.headers.get("Location"), nieuwPad);
  let pagina = await detail(context(nieuwPad));
  assert.equal(pagina.status, 200);
  const html = await pagina.text();
  assert.ok(html.includes(`<h1>${gepubliceerd.kop}</h1>`));
  assert.ok(html.includes(gepubliceerd.samenvatting));
  await wachtOpCache();

  nu += 119_000;
  const bijnaVerlopen = await lijst(context("/data.json"));
  const cacheKop = "public, max-age=1, s-maxage=1, must-revalidate";
  assert.equal(bijnaVerlopen.headers.get("Cache-Control"), cacheKop);
  assert.equal((await bijnaVerlopen.json()).items[0].samenvatting, gepubliceerd.samenvatting);
  const voorwaardelijk = context("/data.json");
  voorwaardelijk.request.headers.set("If-None-Match", bijnaVerlopen.headers.get("ETag")!);
  const ongewijzigd = await lijst(voorwaardelijk);
  assert.equal(ongewijzigd.status, 304);
  assert.equal(ongewijzigd.headers.get("Cache-Control"), cacheKop);

  // Ververs de dagdata terwijl de HTML van de vorige versie nog geldig is.
  nu += 2_000;
  const tekst = "Onderzoek wees uit dat er geen explosief lag. De bewoners mochten in de ochtend weer naar huis.";
  const nieuwBody = JSON.stringify({ ...uur, items: [{ ...gepubliceerd, samenvatting: tekst }] });
  vooraf = voorafTekst(dag, await etag(nieuwBody), nieuwBody);
  const lezingen = voorafLezingen;
  const [tijdensVerversing, lijstTijdensVerversing] = await Promise.all([detail(context(nieuwPad)), lijst(context("/data.json"))]);
  assert.equal(tijdensVerversing.status, 200);
  await wachtOpCache();
  const tijdensHtml = await tijdensVerversing.text();
  const momentopname = /<script type="application\/json" id="dagdata-start">([\s\S]*?)<\/script>/.exec(tijdensHtml)?.[1];
  assert.ok(momentopname);
  const lijstNaVerversing = await lijstTijdensVerversing.json();
  assert.deepEqual(JSON.parse(momentopname), lijstNaVerversing);
  assert.equal(lijstNaVerversing.items[0].samenvatting, tekst);
  assert.ok(tijdensHtml.includes(`<p>${tekst}</p>`));
  assert.equal(voorafLezingen - lezingen, 1, "lijst en detail delen één verversing");
  assert.equal((await (await lijst(context("/data.json"))).json()).items[0].samenvatting, tekst);
  pagina = await detail(context(nieuwPad));
  assert.ok((await pagina.text()).includes(tekst));
  await wachtOpCache();

  nu += 421_000;
  vooraf = voorafTekst(dag, await etag(oudeBody), oudeBody);
  const nieuw = await lijst(context("/data.json"));
  assert.equal((await nieuw.json()).items[0].alleenLink, true);
  await wachtOpCache();
  pagina = await detail(context(nieuwPad));
  assert.equal(pagina.status, 200);
  assert.equal(pagina.headers.get("Location"), null);
  const bronHtml = await pagina.text();
  assert.ok(bronHtml.includes(`<section><h1>${nieuweKop}</h1>`));
  assert.ok(bronHtml.includes("Er is nog geen gecontroleerde samenvatting."));
  assert.ok(!bronHtml.includes('"@type":"NewsArticle"'));
  assert.match(bronHtml, /<meta property="og:type" content="website"/);
  assert.match(bronHtml, /<meta name="robots" content="noindex"/);
  assert.ok(bronHtml.includes(`href="${item.bronnen[0].href}" target="_blank"`));
  assert.ok(!bronHtml.includes(`<p>${item.samenvatting}</p>`));
  await wachtOpCache();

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
