// Meer beschikbare artikeltekst voor samenvattingen (#1604). Alles met mocks: geen netwerk, geen echte AI.
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { Runner } from "../worker/src/index";
import { ART_KERN, artikelTekst } from "../worker/src/artikel";
import { verversArtikels } from "../worker/src/artikel-verversen";
import { artKern, begrensArtOpslag } from "../worker/src/brontekst";
import { runArt } from "../worker/src/ophalen";
import { parseFeed } from "../worker/src/parse";
import { bronTekstKern, tekstHash } from "../worker/src/verificatie";
import { normLink } from "../src/linknorm";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
let n = 0;
const t = async (naam: string, fn: () => unknown) => { await fn(); n++; console.log("✓", naam); };
const zin = (i: number) => `Alinea ${i} vertelt dat de gemeente vandaag opnieuw uitleg geeft over de werkzaamheden aan de brug in het centrum.`;
const zinnen = (van: number, tot: number) => Array.from({ length: tot - van }, (_, i) => zin(van + i));
const p = (ps: string[]) => ps.map((x) => `<p>${x}</p>`).join("");

await t("feed: s blijft de beschrijving (max 600), lang is de langste tekst en eindigt op een zin", () => {
  const xml = `<rss><item><title>Brug dicht</title><link>https://www.nhnieuws.nl/a</link><description>Korte intro over de brug.</description><content:encoded><![CDATA[${p(zinnen(0, 60))}]]></content:encoded></item></rss>`;
  const [e] = parseFeed(xml, "https://www.nhnieuws.nl/rss");
  assert.equal(e.s, "Korte intro over de brug.");
  assert.ok(e.lang!.length > 3000 && e.lang!.length <= 4000);
  assert.ok(e.lang!.endsWith("."));
  assert.equal(parseFeed(`<rss><item><title>x</title><link>https://a.nl/b</link><description>Alleen dit.</description></item></rss>`, "https://a.nl/rss")[0].lang, undefined);
});

await t("extractie: tot 6000 tekens, gat binnen hetzelfde artikel, niet bij beperkte pagina's", () => {
  const html = `<article>${p(zinnen(0, 4))}${"<div></div>".repeat(500)}${p(zinnen(4, 6))}</article>`;
  assert.equal(artikelTekst(html).length, 6);
  assert.equal(artikelTekst(html, ART_KERN, false).length, 4);
  const lang = artikelTekst(`<article>${p(zinnen(0, 100))}</article>`).join(" ").length;
  assert.ok(lang > 5000 && lang < 6100);
});

await t("extractie: overlange JSON-LD-alinea als er verder niets is", () => {
  const ld = JSON.stringify({ "@type": "NewsArticle", articleBody: zinnen(0, 30).join(" ") });
  assert.ok(artikelTekst(`<script type="application/ld+json">${ld}</script>`).join(" ").length > 2000);
});

await t("vingerafdruk: meer opgeslagen tekst telt niet boven de oude grens", () => {
  const html = `<article>${p(zinnen(0, 60))}</article>`;
  const oud = artikelTekst(html, ART_KERN, false), nieuw = artikelTekst(html);
  assert.ok(nieuw.length > oud.length);
  assert.deepEqual(artKern("https://a.nl/x", nieuw), oud);
});

await t("verversen: oude cache die alleen langer wordt schuift de vingerafdruk mee zonder nieuwe samenvatting of uitleg", async () => {
  const url = "https://www.nhnieuws.nl/nieuws/1", l = normLink(url), id = tekstHash(l);
  const oud = zinnen(0, 4), nieuw = zinnen(0, 8), oudeHash = bronTekstKern(oud.join(" "));
  const st: any = { art: { [l]: oud }, sums: { k: { bronVersie: { rss: {}, art: { [id]: oudeHash } } } }, diep: { [l]: {} } };
  let antwoord = nieuw;
  const c: any = { st, now: Date.now(), since: 0, clusters: [{ cat: "nl", c: [{ href: url }] }], env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([{ url, ok: true, json: antwoord, vrij: true }]) }) } } };
  await verversArtikels(c);
  assert.equal(st.sums.k.bronVersie.art[id], bronTekstKern(nieuw.join(" ")));
  assert.equal(st.artVrij[l], 1);
  assert.ok(st.diep[l]);
  // Daarna telt een echte wijziging weer gewoon mee.
  antwoord = [zin(99), ...nieuw];
  st.artAt[l] = 0;
  await verversArtikels(c);
  assert.equal(st.diep[l], undefined);
});

await t("opslaggrens: boven het plafond terug naar de oude grens, open en primaire bronnen niet", () => {
  const st: any = { art: { "a.nl/1": zinnen(0, 50), "cbs.nl/x": zinnen(0, 50) } };
  begrensArtOpslag(st, 100);
  assert.ok(st.art["a.nl/1"].join(" ").length <= ART_KERN + 30);
  assert.equal(st.art["cbs.nl/x"].length, 50);
});

await t("runArt: pagina met betaalmuur is niet vrij en krijgt geen extra tekst", async () => {
  const echte = globalThis.fetch;
  const pagina = (vrij: boolean) => `<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":${vrij}}</script><article>${p(zinnen(0, 60))}</article>`;
  try {
    for (const vrij of [true, false]) {
      globalThis.fetch = (async () => new Response(pagina(vrij), { headers: { "content-type": "text/html" } })) as any;
      const r = await runArt({ url: "https://www.voorbeeld.nl/a", kind: "art" }, Date.now());
      assert.equal(r.vrij, vrij);
      assert.equal(r.json.join(" ").length > ART_KERN + 500, vrij);
    }
  } finally { globalThis.fetch = echte; }
});

// geldig: één bericht met een geslaagde samenvatting; het getal staat in de lange feedtekst of in het artikel van een tweede bron
async function run(neuronen = 0, runs = 1, geldig?: { bron: "feed" | "artikel" }) {
  const nu = Date.now();
  const e = (l: string, titel: string, extra: Record<string, unknown> = {}) => ({ t: titel, l, s: "De gemeente geeft vandaag uitleg over het onderwerp en verwacht binnenkort meer duidelijkheid voor inwoners en ondernemers in de stad, die al lang op nieuws wachten en vragen hebben over de planning en de kosten.", d: nu - 20 * 60e3, ...extra });
  const FEED = "https://www.voorbeeld.nl/rss";
  const art = "https://www.voorbeeld.nl/brug", muur = "https://www.ander.nl/station", feed = "https://www.derde.nl/zwembad", dicht = "https://www.vierde.nl/markt";
  const entries = [
    e(art, "Brug in het centrum maandenlang dicht"),
    e(dicht, "Weekmarkt verhuist tijdelijk naar parkeerterrein"),
    e(muur, "Station krijgt nieuwe fietsenstalling"),
    e(feed, "Zwembad opent na verbouwing", { lang: Array.from({ length: 20 }, (_, i) => `Feedzin ${i} beschrijft dat het zwembad na de verbouwing weer bezoekers ontvangt.`).join("\n") }),
  ];
  const getal = "In totaal komen er 4900 woningen bij.";
  const metGetal = [...zinnen(0, 7), getal, ...zinnen(7, 40)];
  const tweedeBron: unknown[] = [];
  if (geldig) {
    const titel = "Gemeente bouwt nieuwe woningen aan het spoor";
    const eerste = e(art, titel, geldig.bron === "feed" ? { lang: metGetal.join("\n") } : {});
    entries.splice(0, entries.length, eerste);
    if (geldig.bron === "artikel") tweedeBron.push(e(feed, titel, { d: nu - 30 * 60e3 }));
  }
  const som = { id: 1, kop: "Gemeente bouwt nieuwe woningen aan spoor", ai: "De gemeente bouwt 4900 woningen aan het spoor in het centrum.", samenvatting: "De gemeente geeft uitleg over de planning en de kosten voor inwoners en ondernemers in de stad.", punten: [] };
  const aanroepen: number[] = [];
  const gevraagd: string[] = [], invoer: { titel: string; tekst: string }[] = [], logs: string[] = [];
  const antwoord = (j: any) => {
    if (j.url === FEED) return { url: FEED, ok: true, entries, videos: [] };
    if (j.url === FEED + "2") return { url: j.url, ok: true, entries: tweedeBron, videos: [] };
    if (j.kind !== "art") return { url: j.url, ok: false, status: 404 };
    gevraagd.push(j.url);
    if (geldig?.bron === "artikel" && j.url === feed) return { url: j.url, ok: true, status: 200, vrij: true, json: metGetal };
    if (j.url === art) return { url: j.url, ok: true, status: 200, vrij: true, json: zinnen(0, 40) };
    if (j.url === muur) return { url: j.url, ok: true, status: 200, vrij: false, json: zinnen(100, 120) };
    return { url: j.url, ok: false, status: 403, json: [] };
  };
  const kv = new Map<string, string>(), data = new Map<string, unknown>();
  const env: any = {
    SITE: "https://lokaal", MODEL: "m", AI: { run: async (_m: string, o: any) => {
      const user = String(o?.messages?.[1]?.content || "");
      // alleen samenvatten en controleren tellen; uitleg en overzichten zijn andere prompts
      if (/Te controleren:|Vat elk bericht samen/.test(user)) aanroepen[aanroepen.length - 1]++;
      if (geldig && user.includes("Te controleren:")) return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) };
      const m = user.match(/Berichten:\n(\[[\s\S]*?\}\])/);
      if (m) invoer.push(...JSON.parse(m[1]));
      return { response: geldig ? JSON.stringify({ items: [som] }) : "{}" };
    } },
    NIEUWS: { get: async (k: string, tp?: string) => { const v = k.startsWith("vid-neurons:") ? String(neuronen) : kv.get(k); return v == null ? null : tp === "json" ? JSON.parse(v) : v; }, put: async (k: string, v: string) => { kv.set(k, v); } },
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => Response.json(JSON.parse(init.body).jobs.map(antwoord)) }) },
  };
  const bronnen = { groepen: [{ id: "nl", bronnen: [{ id: "v", naam: "Voorbeeld", feeds: [{ url: FEED }] }, ...(tweedeBron.length ? [{ id: "d", naam: "Derde", feeds: [{ url: FEED + "2" }] }] : [])] }] };
  const echte = globalThis.fetch, log = console.log;
  globalThis.fetch = (async (u: any) => String(u).includes("/bronnen.json") ? Response.json(bronnen) : new Response("nee", { status: 404 })) as any;
  console.log = (...a: unknown[]) => { logs.push(a.join(" ")); };
  try {
    const ctx: any = { storage: { get: async (k: string) => data.get(k), put: async (k: string, v: unknown) => { data.set(k, v); }, setAlarm: async () => {}, getAlarm: async () => null, delete: async (k: string) => { data.delete(k); } }, blockConcurrencyWhile: async (fn: any) => fn() };
    for (let i = 0; i < runs; i++) { invoer.length = 0; aanroepen.push(0); await new Runner(ctx, env).run(true); }
  } finally { globalThis.fetch = echte; console.log = log; }
  const tekst = (titel: string) => invoer.find((x) => x.titel.startsWith(titel))?.tekst || "";
  return { gevraagd, aanroepen, tekst, logs, art, muur, feed, dicht, uur: kv.get("uur") || "" };
}

await t("run: artikel vóór de AI opgehaald en gebruikt, beperkte pagina niet, lange feedtekst wel, geen dubbele verzoeken", async () => {
  const r = await run();
  assert.equal(r.gevraagd.filter((u) => u === r.art).length, 1);
  assert.equal(r.gevraagd.filter((u) => u === r.muur).length, 1);
  assert.equal(r.gevraagd.filter((u) => u === r.feed).length, 0);
  assert.equal(r.gevraagd.filter((u) => u === r.dicht).length, 1);
  const brug = r.tekst("Brug");
  assert.ok(brug.includes(zin(10)) && brug.length <= 2000 && brug.length > 1500);
  assert.ok(!r.tekst("Station").includes("Alinea 1"));
  assert.ok(r.tekst("Zwembad").includes("Feedzin 10"));
  assert.ok(!r.uur.includes("Feedzin") && !r.uur.includes('"lang"'));
  const regel = r.logs.find((x) => x.startsWith("invoer "))!;
  assert.ok(regel.includes('"vierde.nl 403":1') && !regel.includes("Alinea"));
});

await t("run: ook uit de cache komt geen tekst van een beperkte pagina in de ruimere invoer", async () => {
  const r = await run(0, 2);
  assert.ok(r.tekst("Brug").includes(zin(10)));
  assert.ok(r.tekst("Station") && !r.tekst("Station").includes("Alinea 1"));
});

await t("run: boven 70% van het neuronenbudget blijft de invoer zoals voorheen", async () => {
  const r = await run(6500);
  assert.ok(!r.tekst("Brug").includes("Alinea") && !r.tekst("Zwembad").includes("Feedzin"));
});

await t("twee runs: getal voorbij teken 600 en artikel > 2400: geen tweede AI-aanroep, kaart blijft", async () => {
  assert.ok(zinnen(0, 7).join(" ").length > 600 && zinnen(0, 40).join(" ").length > ART_KERN);
  for (const bron of ["feed", "artikel"] as const) {
    const r = await run(0, 2, { bron });
    assert.ok(r.aanroepen[0] > 0, bron);
    assert.equal(r.aanroepen[1], 0, bron);
    assert.ok(r.uur.includes("4900 woningen"), bron);
  }
});

await t("run: zonder geslaagde samenvatting wordt vooraf opgehaalde tekst niet opnieuw opgehaald", async () => {
  const r = await run(0, 2);
  for (const u of [r.art, r.muur, r.dicht]) assert.equal(r.gevraagd.filter((x) => x === u).length, 1, u);
});

console.log(`\n${n} artikeltekst-tests geslaagd`);
