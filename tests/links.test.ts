// Draai: npm run test  (bundelt met esbuild en draait met node)
import assert from "node:assert/strict";
import { hostVan, isNL } from "../src/bronlink";
import { parseFeed } from "../worker/src/parse";
import { schoon } from "../src/schoon";

let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => {
  const klaar = () => { n++; console.log("✓", name); };
  const resultaat = fn();
  if (resultaat instanceof Promise) return resultaat.then(klaar);
  klaar();
};

t("bronlinks: ongeldige en relatieve links zijn geen Nederlandse bron", () => {
  for (const href of ["/relatief", "rommel", "www.site.nl/a", "javascript:x", "", "https://nos.nl.evil.com/a", "https://example.com/nos.nl/a"]) {
    assert.equal(isNL({ c: [{ href }] }), false, href);
  }
  assert.equal(hostVan("/relatief"), "");
  assert.equal(hostVan("rommel"), "");
  assert.equal(hostVan("javascript:x"), "");
  assert.equal(hostVan("https://nos.nl/a"), "nos.nl");
  assert.equal(isNL({ c: [{ href: "https://nos.nl/a" }] }), true);
});

t("bronlinks: fallback zonder AI gaat door na een ongeldige bron", () => {
  const clusters = [
    { c: [{ href: "/relatief", s: "Feedtekst" }] },
    { c: [{ href: "rommel", s: "Feedtekst" }, { href: "https://nos.nl/a", s: "Nieuws" }] },
  ];
  const noAI = true;
  const shown = clusters.filter((k) => noAI && isNL(k) && k.c[0].s);
  assert.deepEqual(shown, [clusters[1]]);
  assert.equal(isNL({ c: [] }), false);
});

t("parseFeed: javascript:-link (ook als entity) wordt leeg, relatieve link absoluut", () => {
  const rss = (l: string) => `<rss><channel><item><title>x</title><link>${l}</link></item></channel></rss>`;
  assert.equal(parseFeed(rss("javascript:alert(1)"), "https://x.nl/rss")[0].l, "");
  assert.equal(parseFeed(rss("&#106;avascript:alert(1)"), "https://x.nl/rss")[0].l, "");
  assert.equal(parseFeed(rss("/nieuws/1"), "https://x.nl/rss")[0].l, "https://x.nl/nieuws/1");
  assert.equal(parseFeed(JSON.stringify([{ title: "a", url: "javascript:alert(1)" }]), "https://x.nl/api")[0].l, "");
  for (const body of [rss(""), '<feed><entry><title>x</title></entry></feed>', JSON.stringify([{ title: "x" }])]) {
    assert.equal(parseFeed(body, "https://x.nl/feed")[0].l, "");
  }
});

t("schoon: bronnen met niet-http(s) href vallen weg", () => {
  const r = schoon({ items: [{ bronnen: [{ naam: "a", href: "javascript:alert(1)" }, { naam: "b", href: "https://x.nl/b" }, { naam: "c" }] }] });
  assert.deepEqual(r.items[0].bronnen.map((b: any) => b.naam), ["b"]);
});

// #702: bronloze berichten zonder id delen geen gedeelde artikellink
import { artikelId, artikelPad, heeftArtikelId } from "../src/artikelid";
import { artikelUrl } from "../src/delen";
import { nieuwsSitemap } from "../functions/sitemap-nieuws.xml";
import { sitemap } from "../functions/sitemap.xml";
import { vandaagHtml } from "../functions/vandaag";
t("bronloze berichten zonder id: geen artikellink, delen en indexen slaan ze over", () => {
  const a: any = { kop: "Bericht A", cat: "nl", t: "2026-01-01T10:00:00Z" }, b: any = { kop: "Bericht B", cat: "nl", t: "2026-01-01T11:00:00Z", bronnen: [] as { href: string }[] };
  const metId: any = { id: "abcd1234", kop: "Met id", cat: "nl", t: "2026-01-01T12:00:00Z" }, metBron = { kop: "Met bron", cat: "nl", t: "2026-01-01T13:00:00Z", bronnen: [{ href: "https://x.nl/a" }] };
  assert.equal(artikelId(a), ""); assert.equal(artikelPad(a, "2026-01-01"), ""); assert.equal(artikelUrl(b, "2026-01-01"), "");
  assert.equal(heeftArtikelId(a), false);
  assert.equal(artikelPad(metId, "2026-01-01"), "/bericht/2026-01-01/abcd1234-met-id");
  assert.match(artikelPad(metBron, "2026-01-01"), /^\/bericht\/2026-01-01\/[a-z0-9]{8}-met-bron$/);
  assert.match(artikelUrl(metBron, "2026-01-01"), /^https:\/\/nieuwsinkort\.nl\/bericht\//);
  const items = [a, b, metId, metBron];
  for (const x of [nieuwsSitemap(items, "2026-01-01", Date.parse("2026-01-01T14:00:00Z")), sitemap(items, "2026-01-01", "2026-01-01T14:00:00Z"), vandaagHtml(items, "2026-01-01")]) {
    assert.ok(!x.includes("Bericht A") && !x.includes("Bericht B") && !x.includes("/bericht/2026-01-01/-"));
    assert.ok(x.includes("abcd1234-met-id"));
  }
});

console.log(`\n${n} tests geslaagd`);
