import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sitemap } from "../functions/sitemap.xml";
import { nieuwsSitemap } from "../functions/sitemap-nieuws.xml";
import { artikelPad } from "../src/artikelid";
import { berichtHtml } from "../src/berichthtml";
import { homeNoscript } from "../src/homehtml";
import type { Item } from "../src/types";
import { versieerArtikelen } from "../worker/src/artikel-seo";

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
