import assert from "node:assert/strict";
import { bekendmakingFallback, isOfficieleHost, toonBekendmaking } from "../src/bekendmaking";
import items from "./fixtures/joey/bekendmaking-510.json";
import { bekendmakingTekst } from "../src/bekendmaking";

const item = (site: string, href: string) => ({ ruw: true, ai: "", samenvatting: "", bronnen: [{ site, href }] });
const geldig = ["https://officielebekendmakingen.nl/stcrt-1", "https://zoek.officielebekendmakingen.nl/x", "HTTPS://OfficieleBekendmakingen.NL:443/x?y=1", "https://officielebekendmakingen.nl./x", "http://officielebekendmakingen.nl"];
const misleidend = ["https://evil.example/officielebekendmakingen.nl/x", "https://evil.example/?u=officielebekendmakingen.nl", "https://officielebekendmakingen.nl.evil.example/x", "https://xofficielebekendmakingen.nl/x", "https://officielebekendmakingen.nl@evil.example/x", "javascript:officielebekendmakingen.nl", "officielebekendmakingen.nl/x", "/officielebekendmakingen.nl", "geen url", ""];

for (const h of geldig) {
  assert.equal(isOfficieleHost(h), true, h);
  assert.equal(toonBekendmaking(item("Gemeente", h)).ai, bekendmakingFallback, h);
}
for (const h of misleidend) {
  assert.equal(isOfficieleHost(h), false, h);
  const i = item("Gemeente", h);
  assert.equal(toonBekendmaking(i), i, h);
}
assert.equal(toonBekendmaking(item("Officiële Bekendmakingen", "https://evil.example/x")).ai, bekendmakingFallback);
assert.equal(toonBekendmaking(item("Officiële Bekendmakingen", "geen url")).ai, bekendmakingFallback);
console.log("ok");

// ---- samengevoegd uit tests/regressie/997-bekendmaking-entiteiten.test.ts (eigen scope) ----
{
assert.equal(bekendmakingTekst("Cr&egrave;me, caf&eacute;, &Eacute;&eacute;n en &euml; &iuml; &ouml; &uuml;"), "Crème, café, Één en ë ï ö ü");
assert.equal(bekendmakingTekst("&amp;egrave; &#233; &#x1F600; &amp;#xE8; &mdash; &euro;"), "è é 😀 è — €");
assert.equal(bekendmakingTekst("&onbekend; &#xZZ; &#999999999999; &#55296;"), "&onbekend; &#xZZ;");
assert.equal(bekendmakingTekst("&constructor; &toString; &__proto__; &amp;constructor;"), "&constructor; &toString; &__proto__; &constructor;");
assert.equal(bekendmakingTekst("&amp;lt;strong&amp;gt;Melding:&amp;lt;/strong&amp;gt;"), "");
assert.equal(bekendmakingTekst("&lt;img src=x onerror=alert(1)&gt;Tekst"), "Tekst");
assert.equal(toonBekendmaking({ ...items[0], ai: "&amp;lt;b&amp;gt;Melding&amp;lt;/b&amp;gt;", samenvatting: "" }).ai, bekendmakingFallback);
assert.equal(toonBekendmaking({ ...items[0], ai: "Cr&egrave;me", samenvatting: "caf&amp;eacute;" }).samenvatting, "café");
}
