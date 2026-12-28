import { bronrechten } from "../src/bronrechten";
bronrechten.beeld.push("cdn-7.motorsport.com", "example.com", "image.trouw.nl", "image.volkskrant.nl", "images.ad.nl", "images.cdn.nos.nl", "images.nrc.nl", "images.nu.nl", "images.pubble.cloud", "prod-img.dvhn.nl", "prod-img.noordhollandsdagblad.nl", "prod-img.telegraaf.nl", "redactie.rtl.nl", "webp.br.cdn.pxr.nl", "www.linda.nl", "www.nos.nl");
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { DetailView } from "../src/detail";
import type { Item } from "../src/types";

// Server-render: effecten draaien niet, dus geen netwerk, klok of window nodig.
const basis: Item = {
  cat: "nl",
  kop: "Kop & <titel>",
  ai: "Korte samenvatting.",
  samenvatting: "Eerste alinea.\n\nTweede alinea.",
  punten: ["Punt een", "Punt twee"],
  tijd: "12:30",
  bronnen: [
    { site: "NOS", href: "https://www.nos.nl/artikel/1" },
    { site: "RTL", href: "javascript:alert(1)" },
  ],
};
const toon = (item: Item, bionic = false) => renderToStaticMarkup(createElement(DetailView, { item, onBack: () => {}, bionic, dag: "2026-11-04" }));

const html = toon(basis);
assert.match(html, /<article class="detail cat-nl">/);
assert.match(html, /Terug naar het nieuws/);
assert.match(html, /<h1 class="d-title" tabindex="-1">Kop &amp; &lt;titel&gt;<\/h1>/);
assert.match(html, /Nederland/);
assert.match(html, /<time class="tnum">12:30<\/time>/);
assert.match(html, /2 bronnen/);
assert.match(html, /<p class="d-lead bn">Korte samenvatting\.<\/p>/);
assert.match(html, /<p>Eerste alinea\.<\/p><p>Tweede alinea\.<\/p>/);
assert.match(html, /aria-label="Belangrijkste punten"/);
assert.match(html, /<li>Punt een<\/li><li>Punt twee<\/li>/);
assert.doesNotMatch(html, /aria-label="Uitgebreid"/);
assert.match(html, /href="https:\/\/www\.nos\.nl\/artikel\/1"/);
assert.match(html, /<span class="s-out">nos\.nl<\/span>/);
assert.doesNotMatch(html, /href="javascript:/);
assert.doesNotMatch(html, /nog niet samengevat|Meer tekst laden/);
console.log("Detail: kop, tekst, punten en bronnen geslaagd");

const kaal = toon({ ...basis, ai: "", samenvatting: "", punten: [], bronnen: [], tijd: "", ruw: true });
assert.match(kaal, /nog niet samengevat/);
assert.match(kaal, /Geen bronnen bij dit bericht\./);
assert.doesNotMatch(kaal, /d-lead|<time|Belangrijkste punten|\d bronnen?<\/span>/);
assert.equal(toon({ ...basis, bronnen: [basis.bronnen[0]] }).includes("1 bron<"), true);
console.log("Detail: lege velden en ruw geslaagd");

assert.match(toon({ ...basis, meer: "sleutel" }), /aria-busy="true" aria-label="Meer tekst laden"/);
assert.match(toon({ ...basis, cat: "voetbal" }), /class="detail cat-voetbal"/);
assert.match(toon({ ...basis, beelden: ["https://example.com/a.jpg"] }), /d-img/);
assert.doesNotMatch(toon(basis, true), /<p class="d-lead bn">Korte samenvatting\.<\/p>/);
console.log("Detail: laden, categorie, beelden en bionic geslaagd");

// #1329: elke link met target="_blank" meldt in de toegankelijke naam dat een nieuw tabblad opent, met behoud van de bronnaam.
{
  const h = toon({ ...basis, bronnen: [basis.bronnen[0]], punten: [] } as Item);
  const links = h.match(/<a [^>]*target="_blank"[^>]*>.*?<\/a>/g) || [];
  assert.ok(links.length >= 1, "bronlijst");
  for (const l of links) {
    assert.match(l, /<span class="sr-only"> \(opent in nieuw tabblad\)<\/span>/);
    assert.match(l, /NOS/);
  }
  assert.doesNotMatch(h, /aria-label="Opent in nieuw tabblad"/);
}
console.log("Detail: bronlinks melden nieuw tabblad geslaagd");

// Beide voorkomens van 02:30 tijdens de Amsterdamse wintertijdwissel.
for (const iso of ["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]) {
  const uitvoer = toon({ ...basis, tijd: "02:30", t: Date.parse(iso) });
  assert.match(uitvoer, new RegExp(`<time class="tnum" datetime="${iso.replace(/\./g, "\\.")}">02:30</time>`, "i"));
}
for (const t of [undefined, NaN, Infinity, 8.64e15 + 1, "ongeldig" as unknown as number]) {
  assert.match(toon({ ...basis, t }), /<time class="tnum">12:30<\/time>/);
}
assert.doesNotMatch(toon({ ...basis, tijd: "", t: Date.parse("2026-10-25T00:30:00Z") }), /<time/);
console.log("Detail: machineleesbare publicatietijd en terugval geslaagd");
// #1464: herhaalde bronnamen krijgen in de toegankelijke naam een volgnummer; unieke namen blijven ongewijzigd.
{
  const lijst = (h: string) => h.match(/<ul class="srclist">.*?<\/ul>/)?.[0] ?? "";
  const meerdere = toon({ ...basis, punten: [], bronnen: [
    { site: "NOS", href: "https://www.nos.nl/artikel/1" },
    { site: "RTL", href: "https://www.rtl.nl/a" },
    { site: "NOS", href: "https://www.nos.nl/artikel/2" },
    { site: "nos ", href: "https://www.nos.nl/artikel/3" },
  ] });
  const l = lijst(meerdere);
  // zichtbare tekst en bestemming blijven
  assert.equal((l.match(/<span class="s-title">NOS<\/span>/g) || []).length, 2);
  assert.match(l, /href="https:\/\/www\.nos\.nl\/artikel\/2"/);
  // elke herhaling is uniek te onderscheiden en noemt de totaalstand
  assert.match(l, /<span class="sr-only">, verwijzing 1 van 3<\/span>/);
  assert.match(l, /<span class="sr-only">, verwijzing 2 van 3<\/span>/);
  assert.match(l, /<span class="sr-only">, verwijzing 3 van 3<\/span>/);
  // de unieke bron RTL blijft kort: geen volgnummer
  const rtl = l.match(/<li><a [^>]*rtl\.nl.*?<\/li>/)?.[0] ?? "";
  assert.ok(rtl.includes("RTL"));
  assert.doesNotMatch(rtl, /verwijzing/);
  // nieuw-tabblad-melding blijft in elke link
  for (const a of l.match(/<a .*?<\/a>/g) || []) assert.match(a, /\(opent in nieuw tabblad\)/);
  // alleen unieke bronnen: niets verandert
  assert.doesNotMatch(lijst(toon(basis)), /verwijzing/);
  assert.doesNotMatch(lijst(toon({ ...basis, bronnen: [basis.bronnen[0]] })), /verwijzing/);
  // lege sitenamen worden niet samengenomen (geen verzonnen context)
  assert.doesNotMatch(lijst(toon({ ...basis, bronnen: [{ site: "", href: "https://a.nl/1" }, { site: "", href: "https://a.nl/2" }] })), /verwijzing/);
}
console.log("Detail: herhaalde bronnamen onderscheidbaar geslaagd");

// Serverrender (#2812): geen zwevende bronbalk meer; één deelknop in de actiebalk naast "Terug"; kop "Bronnen".
assert.doesNotMatch(html, /bronnen-balk|Vergelijk bronnen|Bronnen vergelijken/);
assert.equal((html.match(/class="deel-knop/g) ?? []).length, 1);
assert.match(html, /<div class="d-top">[\s\S]*class="d-acties"[\s\S]*class="deel-knop/);
assert.match(html, /<h2 class="d-h">Bronnen<\/h2>/);
console.log("Detail: server-render zonder bronbalk, met één deelknop en kop Bronnen geslaagd");
