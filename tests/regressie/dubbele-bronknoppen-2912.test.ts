// Artikelpagina: elke uitgever staat één keer onder Bronnen, ook bij een teruggevallen bericht.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { DetailView } from "../../src/detail";
import { maakControleTerugval } from "../../src/controle-terugval";
import type { Item } from "../../src/types";

const bronnen = [
  { site: "NOS", href: "https://www.nos.nl/artikel/1", vermelding: "Bron: NOS", licentie: "CC BY 4.0", licentieUrl: "https://creativecommons.org/licenses/by/4.0/" },
  { site: "RTL", href: "https://www.rtl.nl/artikel/2" },
];
const render = (item: Item) => renderToStaticMarkup(createElement(DetailView, { item, onBack() {}, bionic: false, dag: "2026-12-29" }));
for (const aantal of [1, 2]) {
  const item: Item = { cat: "nl", kop: "Gemeente opent nieuwe brug", ai: "De brug is open.", samenvatting: "Twee wijken zijn nu verbonden.", punten: [], tijd: "12:30", bronnen: bronnen.slice(0, aantal) };
  const terugval = maakControleTerugval(item, "Oorspronkelijke kop") as Item;
  for (const variant of [item, terugval]) {
    const html = render(variant);
    assert.doesNotMatch(html, /Lees het hele artikel bij|class="btn ghost d-more"|aria-label="Lees bij de uitgever"/);
    const [boven, onder] = html.split('id="artikel-bronnen"');
    assert.ok(onder, "Bronnen is altijd aanwezig");
    for (const b of variant.bronnen) {
      const needle = `href="${b.href}"`;
      assert.equal(html.split(needle).length - 1, 1, b.href);
      assert.ok(onder.includes(needle));
      assert.ok(!boven.includes(needle));
      assert.ok(onder.includes(`<span class="s-title">${b.site}</span>`));
    }
    if (variant === item) {
      assert.ok(onder.includes("Bron: NOS"));
      assert.ok(onder.includes("https://creativecommons.org/licenses/by/4.0/"));
    } else {
      assert.ok(html.includes("Oorspronkelijke kop"));
      assert.ok(!html.includes("De brug is open."));
    }
  }
}

// De bestaande videoknop boven een videoartikel blijft behouden.
{
  const html = render({ cat: "nl", kop: "Video", ai: "Een video.", samenvatting: "", punten: [], tijd: "12:30", bronnen: [{ site: "NOS", href: "https://nos.nl/video/123" }] });
  assert.match(html, /Bekijk video bij NOS/);
}
console.log("✓ één en meerdere bronnen, terugval, bronvermelding en videoknop");
