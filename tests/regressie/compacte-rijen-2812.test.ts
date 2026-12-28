import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import Redactie from "../../src/redactie";
import type { Data, Item, View } from "../../src/types";

const items: Item[] = Array.from({ length: 14 }, (_, i) => ({
  id: i.toString(16).padStart(8, "0"), cat: "nl", kop: `Bericht ${i}`, ai: "Samenvatting.", samenvatting: "Samenvatting.",
  punten: [], tijd: "12:30", bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }],
}));
const data: Data = { datum: "2026-12-28", gegenereerd: "2026-12-28T12:00:00Z", dag_samenvatting: "", items, filmpjes: [], dumpert: [], weer: { plaats: "Nederland", bijgewerkt: "", verwachting: "", waarschuwing: "", dagen: [], bronnen: [] } };
for (const view of ["alles", "nl"] as View[]) {
  const html = renderToStaticMarkup(createElement(Redactie, { data, items, view, bionic: false, onOpen() {}, keepOrder: true, zoekterm: "", children: null, footer: null }));
  const rijen = [...html.matchAll(/<article class="verhaal nc kaart rij[^"]*"[\s\S]*?<\/article>/g)].map((m) => m[0]);
  assert.ok(rijen.length > 0, view);
  for (const rij of rijen) {
    assert.equal(rij.includes('class="rij-rubriek"'), view === "alles", view);
    assert.match(rij, /<h2[^>]*>[\s\S]*?<\/h2><div class="rij-onder"><span class="bronchips"><span class="bron">NOS<\/span><\/span><time>12:30<\/time><\/div>/);
    assert.match(rij, /<\/a><button[^>]*class="bewaar"/);
    assert.doesNotMatch(rij, /row-img/);
  }
}
console.log("✓ compacte rijen: bron en tijd onder de kop, rubriek alleen in gemengde lijsten");
