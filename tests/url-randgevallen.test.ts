import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { berichtHtml } from "../src/berichthtml";
import { veiligeUrl } from "../src/url";
import { externeUrl } from "../worker/src/url";
import { beschrijving } from "../src/berichthtml";

let n = 0;
const t = (naam: string, fn: () => void) => {
  fn();
  n++;
  console.log("✓", naam);
};

t("veilige URL geeft de opgeschoonde URL terug", () => {
  for (const [url, verwacht] of [
    [" https://voorbeeld.nl/pad ", "https://voorbeeld.nl/pad"],
    ["\tHTTP://voorbeeld.nl\n", "http://voorbeeld.nl/"],
    ["HtTpS://voorbeeld.nl/", "https://voorbeeld.nl/"],
    ["https://voorbeeld.nl/a?x=1&y=2#deel", "https://voorbeeld.nl/a?x=1&y=2#deel"],
    ["https://bücher.example/pad", "https://xn--bcher-kva.example/pad"],
    ["http://voorbeeld.nl:8080/x", "http://voorbeeld.nl:8080/x"],
  ]) assert.equal(veiligeUrl(url), verwacht, url);
});

t("veilige URL weigert onvolledige of ongeldige http(s)-URL's", () => {
  for (const url of ["https://", "http://", "https:///pad", "https://:80", "https://voor beeld.nl", "https://?x=1", "https://#a"]) {
    assert.equal(veiligeUrl(url), undefined, url);
  }
});

t("berichtHtml rendert geen link voor ongeldige bronnen", () => {
  const goed = "https://voorbeeld.nl/a?b=1#c";
  const item = { kop: "Nieuws", ai: "Een samenvatting", t: Date.parse("2026-11-04T12:00:00Z"), bronnen: [{ site: "a", href: "https://" }, { site: "b", href: "https:///pad" }, { site: "c", href: "https://:80" }, { site: "d", href: goed }] };
  const html = berichtHtml(readFileSync("index.html", "utf8"), item, "2026-11-04");
  assert.deepEqual([...html.matchAll(/<li><a href="([^"]*)" rel="noopener nofollow">/g)].map((m) => m[1]), [goed]);
  const json = JSON.parse([...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)][0][1]);
  assert.deepEqual(json.isBasedOn, [goed]);
});

t("veilige URL weigert ontbrekende invoer en andere schema's", () => {
  for (const url of [undefined, "", "   ", " javascript:alert(1)", "DATA:text/html,tekst", "/relatief", "https ://voorbeeld.nl"]) {
    assert.equal(veiligeUrl(url), undefined, url);
  }
});

t("externe URL accepteert en normaliseert poorten 80 en 443", () => {
  for (const [url, verwacht] of [
    ["HTTP://Voorbeeld.nl:80/pad", "http://voorbeeld.nl/pad"],
    ["https://voorbeeld.nl:443/pad", "https://voorbeeld.nl/pad"],
    ["http://voorbeeld.nl:443/pad", "http://voorbeeld.nl:443/pad"],
    ["https://voorbeeld.nl:80/pad", "https://voorbeeld.nl:80/pad"],
  ]) assert.equal(externeUrl(url), verwacht, url);
});

t("externe URL weigert andere en ongeldige poorten", () => {
  for (const url of ["http://voorbeeld.nl:0/", "https://voorbeeld.nl:81/", "https://voorbeeld.nl:8443/", "http://voorbeeld.nl:65536/", "http://voorbeeld.nl:abc/"]) {
    assert.equal(externeUrl(url), null, url);
  }
});

t("externe URL weigert IPv4, alternatieve IPv4-notaties en IPv6", () => {
  for (const url of ["http://8.8.8.8/", "http://127.1/", "http://0177.0.0.1/", "http://0x7f000001/", "https://[2001:4860:4860::8888]/", "http://[::ffff:127.0.0.1]/"]) {
    assert.equal(externeUrl(url), null, url);
  }
});

t("externe URL weigert lokale en interne hostnamen", () => {
  for (const url of ["http://LOCALHOST/", "http://sub.localhost./", "https://local/", "https://sub.local./", "https://internal/", "https://sub.internal./"]) {
    assert.equal(externeUrl(url), null, url);
  }
});

t("externe URL weigert ongeldige invoer en andere schema's", () => {
  for (const url of ["", "   ", "/relatief", "voorbeeld.nl/pad", "https://", "https://voorbeeld.nl:443:80/", "javascript:alert(1)", "data:text/plain,tekst", "ftp://voorbeeld.nl/"]) {
    assert.equal(externeUrl(url), null, url);
  }
});

t("externe URL accepteert openbare namen die op lokale namen lijken", () => {
  for (const [url, verwacht] of [
    [" https://LOCALHOST.voorbeeld.nl/pad ", "https://localhost.voorbeeld.nl/pad"],
    ["https://localhost-voorbeeld.nl/", "https://localhost-voorbeeld.nl/"],
    ["https://voorbeeld.local.nl/", "https://voorbeeld.local.nl/"],
    ["https://internal-voorbeeld.nl/", "https://internal-voorbeeld.nl/"],
  ]) assert.equal(externeUrl(url), verwacht, url);
});

console.log(`\n${n} tests geslaagd`);

// ---- samengevoegd uit tests/regressie/999-unicode-metadata.test.ts (eigen scope) ----
{
const sjabloon = '<html><head><title></title><script type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>';
for (const teken of ["😀", "𐐷"]) {
  for (const lengte of [152, 153, 154]) {
    const tekst = "a".repeat(lengte) + teken + "b".repeat(10);
    const resultaat = beschrijving(tekst);
    assert.equal(resultaat, "a".repeat(lengte <= 152 ? lengte : 153) + (lengte === 152 ? teken : lengte === 154 ? "a" : "") + "…");
    assert.ok((resultaat as string & { isWellFormed(): boolean }).isWellFormed());
    assert.ok(resultaat.length <= 155);
  }
  for (const lengte of [108, 109, 110]) {
    const kop = "a".repeat(lengte) + teken + '</script> & "nieuws"';
    const html = berichtHtml(sjabloon, { geverifieerd: true, kop, ai: "b".repeat(153) + teken + "verder" }, "2026-11-15");
    const inhoud = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1];
    const json = JSON.parse(inhoud);
    assert.equal(json.headline, "a".repeat(lengte === 109 ? 109 : 108) + (lengte === 108 ? teken : lengte === 110 ? "aa" : ""));
    assert.ok(json.headline.isWellFormed());
    assert.ok(json.description.isWellFormed());
    assert.ok(!inhoud.includes("</script>"));
    assert.ok(html.includes(`<h1>${"a".repeat(lengte)}${teken}&lt;/script&gt; &amp; &quot;nieuws&quot;</h1>`));
    assert.ok(html.includes(`name="description" content="${"a".repeat(lengte)}${teken}&lt;/script&gt; &amp; &quot;nieuws&quot;"`));
  }
}
assert.ok(beschrijving("Nederlandse tekst ".repeat(20)).length <= 155);
}
