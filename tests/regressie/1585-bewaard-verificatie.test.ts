import { veiligeUrl } from "../../src/url";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { maakBewaard, leesBewaard, toonBewaard, werkBewaardBij, wisselBewaard, bewaardSleutel } from "../../src/bewaard";
import { DetailView } from "../../src/detail";
import type { Data, Item } from "../../src/types";

// Echte publicatiefixture, teruggelezen als oude lokale kopie zonder controlemarkering.
const fx = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8"));
const item: Item = { ...fx.item, id: "abcd1585", meer: "oude-uitleg", tijd: "10:15" };
delete item.geverifieerd;
const dag = "2026-12-27";
const oud = { item, dag, uitgebreid: { uitleg: ["Ongecontroleerde lokale uitleg."] } };
const lees = (b: unknown) => leesBewaard({ getItem: () => JSON.stringify([b]) })[0];
const data = (items: Item[]) => ({ gegenereerd: "2026-12-28T07:00:00+01:00", items }) as Data;
for (const b of [lees(oud), werkBewaardBij([lees(oud)], data([]))[0]]) {
  const veilig = toonBewaard(b);
  assert.equal(veilig.item.alleenLink, true);
  assert.match(veilig.item.ai, /^Lees bij /);
  assert.equal(veilig.item.samenvatting, "");
  assert.deepEqual(veilig.item.punten, []);
  assert.equal(veilig.item.meer, undefined);
  assert.equal(veilig.uitgebreid, undefined);
  assert.equal(bewaardSleutel(veilig), bewaardSleutel(b));
  assert.equal(wisselBewaard([b], veilig.item, dag).length, 0);
  const html = renderToStaticMarkup(createElement(DetailView, { item: b.item, bewaard: b, dag, bionic: false, onBack() {} }));
  assert.ok(html.split('id="artikel-bronnen"')[1]?.includes(`<a class="srcrow" href="${veiligeUrl(item.bronnen[0].href)}"`), "teruggevallen bericht houdt de bronlink onder Bronnen");
  assert.doesNotMatch(html, /class="btn ghost d-more"/);
  assert.ok(!html.includes("Ongecontroleerde lokale uitleg."));
  assert.ok(!html.includes('aria-label="In het kort"'));
}
const metKop = lees({ ...oud, item: { ...item, bronnen: [{ ...item.bronnen[0], ft: "Oorspronkelijke artikelkop" }] } });
assert.equal(toonBewaard(metKop).item.kop, "Oorspronkelijke artikelkop");
assert.equal(lees(maakBewaard(metKop.item, dag)).item.bronnen[0].ft, "Oorspronkelijke artikelkop");
for (const velden of [{ geverifieerd: true, alleenLink: false }, { geverifieerd: false, alleenLink: true }]) {
  const nieuw = { ...item, ...velden, bijgewerkt: "13:42" };
  const opgeslagen = lees(maakBewaard(nieuw, dag));
  const sync = werkBewaardBij([lees(oud)], data([nieuw]))[0];
  for (const b of [opgeslagen, lees(sync)]) {
    assert.equal(b.item.geverifieerd, velden.geverifieerd);
    assert.equal(b.item.alleenLink, velden.alleenLink);
    assert.equal(b.item.bijgewerkt, "13:42");
    const html = renderToStaticMarkup(createElement(DetailView, { item: b.item, bewaard: b, dag, bionic: false, onBack() {} }));
    assert.ok(html.includes("Bijgewerkt om 13:42"));
    if (velden.alleenLink) { assert.ok(html.split('id="artikel-bronnen"')[1]?.includes(`<a class="srcrow" href="${veiligeUrl(item.bronnen[0].href)}"`), "teruggevallen bericht houdt de bronlink onder Bronnen"); assert.doesNotMatch(html, /class="btn ghost d-more"/); }
    else assert.equal(toonBewaard(b).item.ai, opgeslagen.item.ai);
  }
}
// Ook als uitsluitend de controlevelden wijzigen, moet de synchronisatie schrijven.
const begin = maakBewaard({ ...item, geverifieerd: false }, dag);
const gecontroleerd = { ...begin.item, geverifieerd: true, bijgewerkt: "14:05" };
const bijgewerkt = werkBewaardBij([begin], data([gecontroleerd]))[0];
assert.equal(bijgewerkt.item.geverifieerd, true);
assert.equal(bijgewerkt.item.bijgewerkt, "14:05");
assert.equal(toonBewaard(bijgewerkt).item.ai, gecontroleerd.ai);
const alleenLink = werkBewaardBij([bijgewerkt], data([{ ...gecontroleerd, alleenLink: true }]))[0];
assert.equal(alleenLink.item.alleenLink, true);
assert.equal(toonBewaard(alleenLink).uitgebreid, undefined);
const redactie = readFileSync("src/redactie.tsx", "utf8");
assert.match(redactie, /opgeslagen\.map\(toonBewaard\)/, "lijst, detail en kaartfeed gebruiken dezelfde beveiligde lijst");
console.log("✓ oude bewaarde inhoud, dagwissel, oorspronkelijke kop, detail, verwijderen en verificatiemetadata");
