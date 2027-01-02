import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sitemap } from "../functions/sitemap.xml";
import { nieuwsSitemap } from "../functions/sitemap-nieuws.xml";
import { artikelPad } from "../src/artikelid";
import { berichtHtml } from "../src/berichthtml";
import { maakBewaard } from "../src/bewaard";
import { merge } from "../src/dagdata";
import { homeNoscript } from "../src/homehtml";
import { ams } from "../src/tijd";
import type { Item } from "../src/types";
import { ARTIKEL_SEO, versieerArtikelen } from "../worker/src/artikel-seo";
import type { RunCtx } from "../worker/src/run-ctx";
import { kvOpslaan } from "../worker/src/run-opslaan";

const dag = "2026-11-04";
const t = Date.parse(`${dag}T10:00:00Z`), later = t + 3600000;
const versie = (items: Item[], nu: number, vorige?: ReturnType<typeof versieerArtikelen>["stand"]) =>
  versieerArtikelen(items, dag, nu, vorige);
const item: Item = {
  cat: "nl", id: "abcd1234", geverifieerd: true, t, tijd: "11:00",
  kop: "Treinen rijden weer", ai: "De storing op het spoor is voorbij.",
  samenvatting: "De verbinding is in beide richtingen hersteld.", punten: [],
  bronnen: [{ site: "NOS", href: "https://nos.nl/voorbeeld" }],
};
const sjabloon = readFileSync("index.html", "utf8");
const initieel = versie([item], t);
const herhaling = versie([{ ...item, t: later, tijd: "12:00", beelden: ["https://example.org/foto.jpg"] }], later, initieel.stand);
const pad = artikelPad(item, dag), iso = (ms: number) => new Date(ms).toISOString();

assert.equal(herhaling.veranderd, false);
assert.equal(herhaling.items[0].gepubliceerd, t);
assert.equal(herhaling.items[0].gewijzigd, undefined);
assert.equal(sitemap(herhaling.items, dag), sitemap(initieel.items, dag));

const wachtend = versie([], later, herhaling.stand);
const herzien = versie([{ ...item, kop: "Treinen rijden weer volgens dienstregeling" }], later, wachtend.stand);
const [nieuw] = herzien.items;
assert.equal(nieuw.gewijzigd, later);
assert.equal(artikelPad(nieuw, dag), pad);
assert.ok(homeNoscript({ items: [nieuw], gegenereerd: iso(later) }).includes(`href="${pad}"`));

const html = berichtHtml(sjabloon, nieuw, dag);
assert.ok(html.includes(`"datePublished":"${iso(t)}"`));
assert.ok(html.includes(`"dateModified":"${iso(later)}"`));
assert.ok(sitemap([nieuw], dag).includes(`<lastmod>${iso(later)}</lastmod>`));
assert.ok(nieuwsSitemap([nieuw], dag, later).includes(`<news:publication_date>${iso(t)}</news:publication_date>`));
assert.equal(versie([nieuw], later + 60000, herzien.stand).items[0].gewijzigd, later);
const bewaard = maakBewaard(nieuw, dag);
assert.equal(bewaard.adres, pad);
assert.equal(artikelPad(bewaard.item, dag), pad);

const uur = (items: Item[], nu: number) => ({ datum: dag, gegenereerd: iso(nu), items, filmpjes: [], meta: {} });
// De identieke tekst volgt de verhaalpass, terwijl de puntkomma de dagpass uitsluit.
const hoofd = { ...item, kop: "Treinstoring verholpen; dienstregeling hervat", bronnen: [...item.bronnen, { site: "NU.nl", href: "https://nu.nl/voorbeeld" }] };
const ander = { ...hoofd, id: "abcd4321", t: later, bronnen: [{ site: "RTL", href: "https://rtl.nl/voorbeeld" }] };
const eerstePublicatie = versie([hoofd, ander], later).items;
assert.equal(eerstePublicatie[0].gepubliceerd, t);
const [samengevoegd, ...rest] = merge(null, uur(eerstePublicatie, later), later).items;
assert.equal(rest.length, 0);
assert.equal(samengevoegd.id, hoofd.id);
assert.equal(samengevoegd.t, later);
assert.ok(berichtHtml(sjabloon, samengevoegd, dag).includes(`"datePublished":"${iso(t)}"`));
assert.ok(sitemap([samengevoegd], dag).includes(`<lastmod>${iso(t)}</lastmod>`));
assert.ok(nieuwsSitemap([samengevoegd], dag, later).includes(`<news:publication_date>${iso(t)}</news:publication_date>`));

const waarden = new Map<string, unknown>([["kvstand", { uur: { at: t } }]]);
let opgeslagenUur = uur([item], t);
let leesfout = true, seoFout = false, uurFout = false, uurLezingen = 0;
const opslag = {
  get: async (sleutel: string) => structuredClone(waarden.get(sleutel)),
  put: async (sleutel: string, waarde: unknown) => {
    if (seoFout && sleutel === ARTIKEL_SEO) throw new Error("test: artikelmetadata schrijven mislukt");
    waarden.set(sleutel, structuredClone(waarde));
  },
  delete: async (sleutel: string) => waarden.delete(sleutel),
  getAlarm: async () => null,
  setAlarm: async () => {},
};
const kv = {
  get: async (sleutel: string) => {
    assert.equal(sleutel, "uur");
    uurLezingen++;
    if (leesfout) throw new Error("test: uur lezen mislukt");
    return structuredClone(opgeslagenUur);
  },
  put: async (sleutel: string, json: string) => {
    if (sleutel !== "uur") return;
    assert.ok(waarden.has(ARTIKEL_SEO), "metadata staat vast vóór publicatie");
    if (uurFout) throw new Error("test: uur schrijven mislukt");
    opgeslagenUur = JSON.parse(json);
  },
};
const opslaan = (kaart: Item, nu: number) => kvOpslaan({
  A: ams(nu), U: dag, env: { NIEUWS: kv }, meer: {}, momenten: [], now: nu, opslag,
  out: uur([kaart], nu), st: {}, vorigeDelen: {}, stat: null, runner: {},
  tel: { kvN: () => 0, doN: () => 0, kvSleutels: () => [] },
} as unknown as RunCtx);
const gewijzigdeKaart = { ...item, kop: nieuw.kop, t: later };
await assert.rejects(opslaan(gewijzigdeKaart, later), /uur lezen mislukt/);
assert.equal(waarden.has(ARTIKEL_SEO), false);
assert.equal(opgeslagenUur.items[0].kop, item.kop);
leesfout = false;
seoFout = true;
await assert.rejects(opslaan(gewijzigdeKaart, later), /KV-schrijffout uur/);
assert.equal(opgeslagenUur.items[0].kop, item.kop);
seoFout = false;
uurFout = true;
await assert.rejects(opslaan(gewijzigdeKaart, later), /KV-schrijffout uur/);
assert.equal(waarden.has(ARTIKEL_SEO), false);
uurFout = false;
await opslaan(gewijzigdeKaart, later);
assert.equal(uurLezingen, 4);
assert.equal(opgeslagenUur.items[0].gepubliceerd, t);
assert.equal(opgeslagenUur.items[0].gewijzigd, later);
assert.equal(artikelPad(opgeslagenUur.items[0], dag), pad);
await opslaan({ ...gewijzigdeKaart, t: later + 15 * 60e3 }, later + 15 * 60e3);
assert.equal(uurLezingen, 4);
assert.equal(opgeslagenUur.items[0].gepubliceerd, t);
assert.equal(opgeslagenUur.items[0].gewijzigd, later);
assert.equal(artikelPad(opgeslagenUur.items[0], dag), pad);
