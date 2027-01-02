import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet, onRequestHead } from "../functions/[rubriek]";
import { vandaagHtml } from "../functions/vandaag";
import { artikelPad } from "../src/artikelid";
import { CATS } from "../src/rubrieken-config";
import { ams } from "../src/tijd";

const origineel = Date.now;
const nu = Date.parse("2026-12-29T11:00:00Z");
Date.now = () => nu;
try {
  const sjabloon = readFileSync("index.html", "utf8");
  const dag = ams(nu).iso;
  const items = CATS.map(({ id }, n) => ({
    id: `rubriek${n}`, kop: `Bericht uit rubriek ${id} <&>`, cat: id, geverifieerd: true, t: nu,
    ai: "De betrokkenen laten deze week van zich horen.",
    samenvatting: "De informatie is gecontroleerd en de betrokkenen krijgen snel meer duidelijkheid.",
    bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${n}` }],
  }));
  const haal = (pad: string, lijst = items, head = false) => (head ? onRequestHead : onRequestGet)({
    request: new Request(`https://nieuwsinkort.nl${pad}`, { method: head ? "HEAD" : "GET" }),
    env: {
      ASSETS: { fetch: async () => new Response(sjabloon, { headers: { "Content-Type": "text/html", ETag: '"sjabloon"' } }) },
      NIEUWS: { get: async () => `${dag}\nW/"0000000000000000000000000000000000000000" klaar=${nu + 60000} v=8 rubriek=3 selectie=2\n${JSON.stringify({ gegenereerd: new Date(nu).toISOString(), items: lijst })}` },
    },
    next: async () => new Response("Niet gevonden", { status: 404 }),
    waitUntil() {},
  });

  for (const [n, { id, slug, label }] of CATS.entries()) {
    const r = await haal(`/${slug}?test=1`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("ETag"), null);
    const html = await r.text();
    const inhoud = html.split('<div id="root">')[1];
    const labelHtml = label.replace("&", "&amp;");
    assert.ok(html.includes(`<title>${labelHtml} · Nieuws in Kort</title>`));
    assert.ok(html.includes(`<link rel="canonical" href="https://nieuwsinkort.nl/${slug}"`));
    assert.ok(html.includes(`name="robots" content="${id === "politiek" ? "noindex" : "max-image-preview:large"}"`));
    assert.equal(html.match(/<h1[ >]/g)?.length, 1);
    assert.ok(inhoud.includes(`Bericht uit rubriek ${id} &lt;&amp;&gt;`));
    assert.ok(inhoud.includes(artikelPad(items[n], dag)));
    assert.ok(items.every((i) => i.cat === id || !inhoud.includes(`Bericht uit rubriek ${i.cat} `)));
    assert.ok(vandaagHtml([], dag).includes(`href="/${slug}"`));
  }
  const linkkaart = { ...items[8], geverifieerd: false, alleenLink: true, ai: "Lees bij NOS", samenvatting: "" };
  const links = await (await haal("/haarlem", [linkkaart])).text();
  assert.ok(links.includes('<meta name="robots" content="noindex"'));
  assert.ok(links.includes('href="https://nos.nl/artikel/8" rel="noopener nofollow"'));
  assert.ok((await (await haal("/haarlem", [])).text()).includes("Er zijn nog geen berichten in deze rubriek."));
  assert.equal((await haal("/onbekend")).status, 404);
  const slash = await haal("/haarlem/?test=1");
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get("Location"), "/haarlem?test=1");
  const head = await haal("/haarlem", items, true);
  assert.equal(head.status, 200);
  assert.match(head.headers.get("Content-Type") ?? "", /text\/html/);
  assert.equal(await head.text(), "");
} finally {
  Date.now = origineel;
}
