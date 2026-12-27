// Draai: npm test  (beeld-URL's en og:image, src/beeld.ts)
import assert from "node:assert/strict";
import { schoon } from "../src/schoon";
import { beeldKey, beterBeeld, bruikbareAfmeting, goedBeeld, ogImage, uniekeBeelden } from "../src/beeld";
import { beeldViaProxy } from "../src/beeldhost";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log("✓", name); };

t("goedBeeld accepteert bruikbare URLs en weigert ongeldige afbeeldingen", () => {
  assert.equal(goedBeeld("https://nieuws.nl/foto.jpg"), true);
  assert.equal(goedBeeld("http://nieuws.nl/foto.webp"), true);
  assert.equal(goedBeeld("ftp://nieuws.nl/foto.jpg"), false);
  assert.equal(goedBeeld("https://nieuws.nl/logo.png"), false);
  assert.equal(goedBeeld("https://nieuws.nl/foto.jpg?width=120"), false);
  assert.equal(goedBeeld("https://youtube.com/watch?v=abc"), false);
});

t("afgebakende kleine afmetingen blokkeren geen grotere foto (#1183)", () => {
  for (const url of ["https://nieuws.nl/2021x1234/foto.jpg", "https://nieuws.nl/foto.jpg?versie=2021x1234", "https://nieuws.nl/16x9/foto.jpg", "https://nieuws.nl/foto-4x3.jpg", "https://nieuws.nl/foto.jpg?ratio=16x9", "https://nieuws.nl/3x2/foto.jpg"]) {
    assert.deepEqual(uniekeBeelden([url]), [url]);
  }
  for (const url of ["https://nieuws.nl/1x1/foto.jpg", "https://nieuws.nl/foto-1x1.jpg", "https://nieuws.nl/foto.jpg?resize=1x1", "https://nieuws.nl/100x100/foto.jpg", "https://nieuws.nl/foto.jpg?width=120", "https://nieuws.nl/foto.jpg?width=100x100","https://nieuws.nl/1X1/foto.jpg", "https://nieuws.nl/foto.jpg?size=1X1", "https://nieuws.nl/track/1X1.png", "https://nieuws.nl/img1x1.png", "https://nieuws.nl/t1x1.png", "https://nieuws.nl/beacon1x1.jpg"]) {
    assert.equal(goedBeeld(url), false, url);
  }
});

t("small als onderwerp blijft bruikbaar, als maatsuffix niet (#1164)", () => {
  for (const naam of ["small-business.jpg", "report-small-business.jpg"]) {
    assert.equal(goedBeeld(`https://example.org/news/${naam}`), true);
  }
  assert.equal(goedBeeld("https://example.org/news/report-small.jpg"), false);
  assert.equal(goedBeeld("https://example.org/news/report-small.jpg?v=1"), false);
});

t("avatar als onderwerp blijft bruikbaar, profielavatars niet (#1280)", () => {
  for (const url of [
    "https://nieuws.nl/media/avatar-fire-and-ash-trailer-1200x675.jpg",
    "https://nieuws.nl/2025/12/nieuwe-avatar-film-recensie.jpg",
    "https://nieuws.nl/avatar-the-way-of-water.webp",
  ]) assert.equal(goedBeeld(url), true, url);
  for (const url of [
    "https://avatars.githubusercontent.com/u/1234.jpg",
    "https://nieuws.nl/avatars/42/foto.jpg",
    "https://nieuws.nl/uploads/avatar.png",
    "https://nieuws.nl/uploads/avatar_42.jpg",
    "https://nieuws.nl/img/user-avatar.jpg",
    "https://nieuws.nl/img/default-avatar.jpg",
    "https://nieuws.nl/foto.jpg?avatar=1",
    "https://nieuws.nl/gravatar/abc.jpg",
  ]) assert.equal(goedBeeld(url), false, url);
});

t("gedeelde selectie: nieuwsfoto blijft, avatars vallen weg (uniekeBeelden, schoon, ogImage) (#1280)", () => {
  const foto = "https://nieuws.nl/media/avatar-fire-and-ash-trailer-1200x675.jpg";
  const avatars = [
    "https://avatars.githubusercontent.com/u/1234.jpg",
    "https://nieuws.nl/uploads/avatar_42.jpg",
    "https://nieuws.nl/foto.jpg?avatar=1",
  ];
  assert.deepEqual(uniekeBeelden([foto]), [foto]);
  assert.deepEqual(uniekeBeelden(avatars), []);
  assert.deepEqual(uniekeBeelden([avatars[0], foto, avatars[1], avatars[2]]), [foto]);
  const bron = [{ site: "NU.nl", href: "https://nu.nl/1" }];
  const d: any = schoon({ gegenereerd: new Date().toISOString(), items: [
    { cat: "nl", kop: "A", bronnen: bron, beeld: avatars[0], beelden: [foto, avatars[1]] },
    { cat: "nl", kop: "B", bronnen: bron, beeld: avatars[0] },
  ] } as any);
  assert.deepEqual(d.items[0].beelden, [foto]);
  assert.equal("beelden" in d.items[1], false);
  const og = (u: string) => `<meta property="og:image" content="${u}">`;
  assert.equal(ogImage(og(foto), "https://nieuws.nl/a"), foto);
  assert.equal(ogImage(og(avatars[0]), "https://nieuws.nl/a"), "");
});

t("beeldKey herkent varianten van hetzelfde beeld", () => {
  assert.equal(
    beeldKey("https://cdn1.voorbeeld.nl/foto-1200x675.jpg?quality=80"),
    beeldKey("https://www.voorbeeld.nl/foto-600x338.jpg?width=600"),
  );
});

t("beterBeeld normaliseert gecodeerde Nu.nl-thumbnails", () => {
  assert.equal(
    beterBeeld(" https://images.nu.nl/m/abc123_sqr256/foto.jpg?x&#x3D;1&amp;y&#61;2 "),
    "https://images.nu.nl/m/abc123_sqr256/foto.jpg?x=1&y=2",
  );
  assert.equal(beterBeeld(" https://nieuws.nl/foto.jpg?x&#x3D;1&amp;y&#61;2 "), "https://nieuws.nl/foto.jpg?x=1&y=2");
});

t("uniekeBeelden behoudt de eerste bron, verwijdert dubbelen en respecteert max", () => {
  const urls = [
    "http://nieuws.nl/foto-1200x675.jpg",
    "https://cdn.nieuws.nl/foto-600x338.jpg",
    "https://nieuws.nl/logo.png",
    "https://nieuws.nl/andere-foto.jpg",
  ];
  assert.deepEqual(uniekeBeelden(urls), ["https://cdn.nieuws.nl/foto-600x338.jpg", "https://nieuws.nl/andere-foto.jpg"]);
  assert.deepEqual(uniekeBeelden(urls, 1), ["https://cdn.nieuws.nl/foto-600x338.jpg"]);
});

t("ogImage leest een relatieve og:image ten opzichte van de basis-URL", () => {
  assert.equal(
    ogImage('<meta property="og:image" content="/beelden/foto.jpg?bron=a&amp;maat=breed">', "https://nieuws.nl/artikelen/123"),
    "https://nieuws.nl/beelden/foto.jpg?bron=a&maat=breed",
  );
});

t("bruikbareAfmeting: staande foto blijft, icoon en banner niet (#996)", () => {
  assert.equal(bruikbareAfmeting(400, 1000), true);
  assert.equal(bruikbareAfmeting(400, 1400), true);
  assert.equal(bruikbareAfmeting(400, 1401), false);
  assert.equal(bruikbareAfmeting(100, 1000), false);
  assert.equal(bruikbareAfmeting(199, 300), false);
  assert.equal(bruikbareAfmeting(300, 119), false);
  assert.equal(bruikbareAfmeting(1200, 300), true);
  assert.equal(bruikbareAfmeting(1200, 299), false);
});

t("imgix: w × dpr telt als effectieve breedte; andere hosts en slechte dpr niet (#1224)", () => {
  const i = "https://voorbeeld.imgix.net/foto.jpg";
  for (const q of ["w=200&dpr=2", "w=150&dpr=2", "width=300&dpr=1", "w=100&dpr=3"]) assert.equal(goedBeeld(`${i}?${q}`), true, q);
  for (const q of ["w=100&dpr=2", "w=200", "w=200&dpr=1", "w=200&dpr=0", "w=200&dpr=-2", "w=200&dpr=99", "w=200&dpr=abc", "w=200&dpr=", "w=200&dpr=2&dpr=3", "w=200&dpr=2&h=100", "w=50&dpr=5"]) assert.equal(goedBeeld(`${i}?${q}`), false, q);
  assert.equal(goedBeeld(`${i}?dpr=2&w=200`), true);
  for (const q of ["w=100&imwidth=200&dpr=2", "imwidth=200&w=100&dpr=2", "resize=200&dpr=2", "im_w=200&dpr=2", "w=200&dpr=2&fit=max", "w=200&dpr=2&fit=clip&h=400", "w=200&dpr=2&ar=1:1", "w=200&dpr=2&max-w=100", "w=200&dpr=2&w=400", "w=200&dpr=2&rect=0,0,50,50", "w=200&dpr=2&crop=faces"]) assert.equal(goedBeeld(`${i}?${q}`), false, q);
  assert.equal(goedBeeld("https://nieuws.nl/foto.jpg?w=200&dpr=2"), false);
  assert.equal(goedBeeld("https://imgix.net.evil.nl/foto.jpg?w=200&dpr=2"), false);
  assert.equal(goedBeeld(`${i.replace("https", "ftp")}?w=200&dpr=2`), false);
  assert.equal(goedBeeld("https://voorbeeld.imgix.net/logo.png?w=200&dpr=2"), false);
});

console.log(`\n${n} tests geslaagd`);

// ---- samengevoegd uit tests/beeld-pixel.test.ts (eigen scope) ----
{
const foto = "https://example.nl/nieuws/google-pixel-9.jpg";
const metQuery = `${foto}?width=1200&bron=nieuws`;
const ander = "https://example.nl/nieuws/andere-foto.jpg";
const uitgesloten = [
  "https://example.nl/pixel.png?event=1",
  "https://example.nl/track/1x1.png",
  "https://example.nl/nieuws/foto.jpg?width=120",
  "https://example.nl/placeholder.jpg",
  "https://example.nl/fallback.jpg",
  "https://example.nl/logo.png",
];
assert.deepEqual(uniekeBeelden([foto]), [foto]);
assert.deepEqual(uniekeBeelden([metQuery]), [metQuery]);
assert.deepEqual(uniekeBeelden(uitgesloten), []);
assert.deepEqual(uniekeBeelden([ander, metQuery, foto, ...uitgesloten, ander]), [ander, metQuery]);
console.log("✓ Pixel-nieuwsfoto, tracking en ontdubbeling (#971)");
}

// ---- samengevoegd uit tests/regressie/1011-beeld-tracking.test.ts (eigen scope) ----
{
const foto = "https://example.nl/nieuws/foto.jpg?tracking=1";
for (const url of [foto, "https://example.nl/nieuws/foto.jpg?utm_source=tracking&pixel=1", "https://example.nl/nieuws/foto.jpg?ref=placeholder", "https://example.nl/nieuws/foto.jpg?utm_logo=1", "https://example.nl/nieuws/foto.jpg?ref=logo"]) {
  assert.equal(goedBeeld(url), true, url);
}
for (const url of ["https://tracking.example.nl/foto.jpg", "https://doubleclick.net/foto.jpg", "https://feeds.feedburner.com/foto.jpg", "https://example.nl/placeholder.jpg?tracking=1", "https://example.nl/pixel.gif?x=1"]) {
  assert.equal(goedBeeld(url), false, url);
}
const beelden = [foto, "https://example.nl/nieuws/foto.jpg?tracking=2", "https://example.nl/nieuws/andere.jpg"];
assert.deepEqual(uniekeBeelden(beelden), [foto, beelden[2]]);
assert.deepEqual(schoon({ items: [{ beelden }] }).items[0].beelden, [foto, beelden[2]]);
}

// ---- samengevoegd uit tests/regressie/1083-beeldmetadata.test.ts (eigen scope) ----
{
const pagina = "https://nieuws.example/artikel/bericht";
const meta = (naam: string, waarde: string) => `<meta property="${naam}" content="${waarde}">`;
const twitter = '<meta content="/twitter.jpg" name="twitter:image:src">';

for (const ongeldig of ["", " ", "http://[", "javascript:alert(1)", "http://nieuws.example/foto.jpg", "/logo.svg"]) {
  const html = twitter + meta("og:image", ongeldig) + '<meta content="../foto.jpg?a=1&amp;b=2" property="og:image:url">';
  const beeld = ogImage(html, pagina);
  assert.equal(beeld, "https://nieuws.example/foto.jpg?a=1&b=2");
  assert.deepEqual(uniekeBeelden([beeld]), [beeld]);
}
assert.equal(ogImage(meta("og:image", "http://[") + twitter, pagina), "https://nieuws.example/twitter.jpg");
assert.equal(ogImage(meta("og:image", "data:image/png,test") + meta("twitter:image", "ftp://example.com/foto.jpg"), pagina), "");
assert.equal(ogImage(meta("og:image", "http://[") + meta("og:image:secure_url", "https://cdn.example/foto.jpg"), pagina), "https://cdn.example/foto.jpg");
}

// ---- samengevoegd uit tests/regressie/1098-beeldpaden.test.ts (eigen scope) ----
{
const eerste = "https://cdn.voorbeeld.nl/nieuws/artikel-een/1200x675/persfoto-stadhuis.jpg";
const tweede = "https://cdn.voorbeeld.nl/nieuws/artikel-twee/1200x675/persfoto-stadhuis.jpg";
const variant = "https://www.voorbeeld.nl/nieuws/artikel-een/600x338/persfoto-stadhuis.jpg";
const jetpack = "https://i0.wp.com/voorbeeld.nl/nieuws/artikel-een/persfoto-stadhuis-600x338.jpg";
const resizer = `https://wsrv.nl/?url=${encodeURIComponent(eerste)}&w=800`;
const invoer = [eerste, variant, jetpack, resizer, tweede];

assert.deepEqual(uniekeBeelden(invoer), [eerste, tweede]);
assert.deepEqual(uniekeBeelden(invoer, 1), [eerste]);
assert.deepEqual(schoon({ items: [{ beelden: invoer }] }).items[0].beelden, [eerste, tweede]);
const fotos = Array.from({ length: 14 }, (_, i) => `https://voorbeeld.nl/nieuws/artikel-${i}/persfoto-stadhuis.jpg`);
assert.deepEqual(uniekeBeelden(fotos), fotos.slice(0, 12));
}

// ---- samengevoegd uit tests/regressie/1129-geneste-beeldurls.test.ts (eigen scope) ----
{
const foto = "https://voorbeeld.nl/nieuws/foto.jpg";
const proxy = (url: string) => `https://wsrv.nl/?url=${encodeURIComponent(url)}`;
const normaal = proxy(`https://site.nl/_next/image?src=${encodeURIComponent(foto)}&w=800`);
assert.equal(beeldKey(normaal), beeldKey(foto));
assert.deepEqual(uniekeBeelden([normaal, foto]), [normaal]);

// Zonder codering kan metadata een zeer lange keten vormen zonder exponentiële groei.
const diep = "https://wsrv.nl/?url=".repeat(10000) + foto;
assert.equal(beeldKey(diep), diep);
assert.equal(beeldKey(diep), beeldKey(diep));
const ander = diep + "?ander=1";
assert.notEqual(beeldKey(diep), beeldKey(ander));
assert.equal(beeldKey("https://wsrv.nl/?url=https://["), "https://[");
}

// ---- samengevoegd uit tests/regressie/1164-small-onderwerp.test.ts (eigen scope) ----
{
const fotos = [
  "https://example.org/news/small-business.jpg",
  "https://example.org/news/report-small-business.jpg",
];
assert.deepEqual(uniekeBeelden([...fotos, "https://example.org/news/report-small.jpg"]), fotos);
}

// ---- samengevoegd uit tests/regressie/985-brandbeeld.test.ts (eigen scope) ----
{
// Een bericht over brand is geen merkbeeld; varianten blijven ontdubbeld.
const brand = "https://example.nl/nieuws/grote-brand-in-woning.jpg";
const andere = "https://example.nl/nieuws/brand-in-schuur.jpg?width=1200";
assert.deepEqual(uniekeBeelden([
  brand,
  "https://example.nl/nieuws/grote-brand-in-woning.jpg?width=1200",
  "https://example.nl/assets/brand-logo.png",
  "https://example.nl/media/brandlogo_v2.png",
  "https://example.nl/img/brands/acme.png",
  "https://example.nl/img/brand/acme.png",
  "https://example.nl/static/brandmark.png",
  "https://example.nl/uploads/brand-watermark.png",
  "https://example.nl/assets/brand-asset.png",
  "https://example.nl/assets/brand_kit.png",
  "https://example.nl/assets/placeholder.jpg",
  andere,
  "https://example.nl/nieuws/brand-in-schuur.jpg?width=800",
]), [brand, andere]);
}

// ---- samengevoegd uit tests/regressie/beeld-http-770.test.ts (eigen scope) ----
{
// De voorbeelden worden lokaal gecontroleerd, zonder netwerkverzoeken.




const http = "http://voorbeeld.invalid/nieuws/foto.jpg";
const https = "https://images.nu.nl/m/voorbeeld/foto.jpg";
assert.deepEqual(uniekeBeelden([http, https]), [https]);
assert.deepEqual(uniekeBeelden([http, "https://voorbeeld.invalid/nieuws/foto.jpg"]), ["https://voorbeeld.invalid/nieuws/foto.jpg"]);
assert.equal(beeldViaProxy(https), "/media/beeld/images.nu.nl/m/voorbeeld/foto.jpg");
}

// ---- samengevoegd uit tests/regressie/beeld-logo.test.ts (eigen scope) ----
{
const foto = "https://example.nl/blogoverzicht/foto.jpg";
for (const url of [foto, "https://example.nl/foto-blogoverzicht.jpg", "https://example.nl/catalogo/foto.jpg", "https://example.nl/catalogo.jpg", "https://example.nl/foto.jpg?type=logo"]) {
  assert.equal(goedBeeld(url), true, url);
}
for (const url of [
  "https://example.nl/logo.png", "https://example.nl/LOGO/foto.jpg",
  "https://example.nl/site-logo_klein.png",
  "https://example.nl/logos/foto.jpg", "https://example.nl/logo2.png",
  "https://example.nl/mylogo.png", "https://example.nl/siteLogo.png", "https://example.nl/logotype.png",
  "https://example.nl/placeholder.jpg", "https://example.nl/foto.svg", "https://example.nl/foto.gif",
  "https://example.nl/foto.jpg?w=120", "https://example.nl/100x100/foto.jpg",
]) {
  assert.equal(goedBeeld(url), false, url);
}
assert.deepEqual(uniekeBeelden(["https://example.nl/logo.png", foto]), [foto]);
assert.deepEqual(schoon({ items: [{ beelden: ["https://example.nl/logo.png", foto] }] }).items[0].beelden, [foto]);
}

// ---- samengevoegd uit tests/regressie/meta-afbeeldingen-734.test.ts (eigen scope) ----
{
// #734: geldige witruimte rond meta-attributen mag artikelbeelden niet verbergen.



const pagina = "https://nieuws.example/artikelen/2026/bericht";
const voorbeelden = [
  [`<html><head><meta property = "og:image" content = "../foto.jpg?w=800&amp;h=450"></head></html>`, "https://nieuws.example/artikelen/foto.jpg?w=800&h=450"],
  [`<meta content\n= '/foto.jpg' property\t=\t'og:image:secure_url'>`, "https://nieuws.example/foto.jpg"],
  [`<meta name = 'twitter:image:src' content= 'https://cdn.example/foto.jpg'>`, "https://cdn.example/foto.jpg"],
  [`<meta content = "foto.jpg" name = "twitter:image">`, "https://nieuws.example/artikelen/2026/foto.jpg"],
  [`<meta property="og:image:url" content="/bestaand.jpg">`, "https://nieuws.example/bestaand.jpg"],
];
for (const [html, verwacht] of voorbeelden) assert.equal(ogImage(html, pagina), verwacht);

for (const html of ["<meta property = 'og:image'>", "<meta property = 'og:image' content = ''>", "<meta property = 'og:image' content = '  '>", "<meta property = 'og:image' content = 'http://['>"]) {
  assert.equal(ogImage(html, pagina), "");
}
assert.equal(ogImage("<meta property = 'og:image' content = '/logo.svg'>", pagina), "");
assert.equal(ogImage('<meta name="twitter:image" content="/eerste.jpg"><meta property="og:image" content="/tweede.jpg">', pagina), "https://nieuws.example/tweede.jpg");
}
