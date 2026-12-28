// #2812: pxr.nl (AD en verwanten) geeft 400 (via de proxy 502) bij een andere breedte dan het origineel: nooit herschrijven. Allowlist blijft strikt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THUMB_BREEDTE, beeldPadToegestaan, beeldProxyPad } from "../../src/beeldhost";

let fouten = 0;
const t = (naam: string, f: () => void) => { try { f(); console.log("ok", naam); } catch (e) { fouten++; console.error("FOUT", naam, e); } };

t("echte pxr-miniatuur uit de browseraudit behoudt de originele URL", () => {
  const fixture = JSON.parse(readFileSync("tests/regressie/fixtures/pxr-miniatuur-2812.json", "utf8"));
  const pad = beeldProxyPad(fixture.origineel, true, THUMB_BREEDTE);
  assert.equal(pad, "/media/beeld/" + fixture.origineel.slice("https://".length));
  assert.notEqual(pad, "/media/beeld/" + fixture.ongeldigeMiniatuur.slice("https://".length));
});

t("pxr.nl houdt de oorspronkelijke breedte, ook voor miniaturen en boven 1200", () => {
  for (const b of [200, 400, 800, 1200, 1920]) {
    const src = `https://webp.ab.cdn.pxr.nl/x/y/z.jpg?width=${b}`;
    assert.equal(beeldProxyPad(src, true, THUMB_BREEDTE), `/media/beeld/webp.ab.cdn.pxr.nl/x/y/z.jpg?width=${b}`);
    assert.equal(beeldProxyPad(src, true), `/media/beeld/webp.ab.cdn.pxr.nl/x/y/z.jpg?width=${b}`);
    assert.equal(beeldProxyPad(src, false), `/media/beeld/webp.ab.cdn.pxr.nl/x/y/z.jpg?width=${b}`);
  }
  assert.equal(beeldProxyPad("https://webp.ab.cdn.pxr.nl/x.jpg?w=900&h=500", true, THUMB_BREEDTE), "/media/beeld/webp.ab.cdn.pxr.nl/x.jpg?w=900&h=500");
});

t("andere hosts worden nog steeds verkleind", () => {
  assert.equal(beeldProxyPad("https://redactie.rtl.nl/x.jpg?width=1600", true), "/media/beeld/redactie.rtl.nl/x.jpg?width=1200");
  assert.equal(beeldProxyPad("https://prod-img.telegraaf.nl/x.jpg?width=1000", true, THUMB_BREEDTE), "/media/beeld/prod-img.telegraaf.nl/x.jpg?width=400");
});

t("allowlist en padcontrole zijn niet verzwakt", () => {
  for (const u of ["https://webp.ab.cdn.pxr.nl.evil.com/a.jpg?width=400", "https://webp.abc.cdn.pxr.nl/a.jpg", "https://xwebp.ab.cdn.pxr.nl/a.jpg", "http://webp.ab.cdn.pxr.nl/a.jpg", "https://webp.ab.cdn.pxr.nl:8443/a.jpg", "https://u:p@webp.ab.cdn.pxr.nl/a.jpg", "https://pxr.nl/a.jpg"]) assert.equal(beeldProxyPad(u, true, THUMB_BREEDTE), null, u);
  assert.equal(beeldPadToegestaan("webp.ab.cdn.pxr.nl", "/a/../b.jpg", "?width=400"), false);
  assert.equal(beeldPadToegestaan("webp.ab.cdn.pxr.nl", "/a%2fb.jpg", ""), false);
  assert.equal(beeldPadToegestaan("webp.ab.cdn.pxr.nl", "/a.jpg", "?width=400\\x"), false);
});

if (fouten) process.exit(1);
