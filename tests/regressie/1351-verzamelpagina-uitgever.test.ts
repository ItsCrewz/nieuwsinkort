import assert from "node:assert/strict";
import { invoerBijKop, verzamelUrl } from "../../src/puntenrelevantie";
import { prefetchMeer } from "../../src/meer";

const verzamel = "https://www.computable.nl/2026/11/04/kort-aanval-kost-ahold-en-meer/";
// Bedoelde verzamelpagina (Computable) blijft beschermd, ook zonder www en met hoofdletters.
assert.equal(verzamelUrl(verzamel), true);
assert.equal(verzamelUrl("https://computable.nl/2026/11/04/kort-x-en-meer"), true);
assert.equal(verzamelUrl("https://WWW.Computable.nl/2026/11/04/Kort-X-en-Meer/"), true);
// Zelfde padpatroon op een andere host is een gewoon artikel.
assert.equal(verzamelUrl("https://voorbeeld.nl/kort-nieuws-en-meer"), false);
assert.equal(verzamelUrl("https://www.nrc.nl/nieuws/2026/11/04/kort-iets-en-meer/"), false);
// Hosts die slechts lijken op de bedoelde host tellen niet mee.
assert.equal(verzamelUrl("https://computable.nl.evil.example/kort-x-en-meer"), false);
assert.equal(verzamelUrl("https://notcomputable.nl/kort-x-en-meer"), false);
// Gewone paden op de bedoelde host blijven gewone artikelen.
assert.equal(verzamelUrl("https://www.computable.nl/2026/11/04/gewoon-artikel/"), false);
assert.equal(verzamelUrl("https://www.computable.nl/kort-x-en-meer/extra"), false);
// De invoer wordt alleen op de bedoelde host afgekapt.
const tekst = "Ahold verliest geld. Delft organiseert een festival.";
assert.equal(invoerBijKop(tekst, verzamel), "Ahold verliest geld.");
assert.equal(invoerBijKop(tekst, "https://voorbeeld.nl/kort-nieuws-en-meer"), tekst);

// Aanroeper src/meer.ts: verzamelpagina blokkeert de verdieping, een artikel op een andere host niet.
const item = (href: string) => ({ meer: "x/y", bronnen: [{ href }] }) as any;
assert.equal(await prefetchMeer(item(verzamel)), null);
let aangeroepen = 0;
const echt = globalThis.fetch;
globalThis.fetch = (async () => { aangeroepen++; return new Response("nee", { status: 404 }); }) as any;
try {
  await prefetchMeer(item("https://voorbeeld.nl/kort-nieuws-en-meer")).catch(() => null);
} finally { globalThis.fetch = echt; }
assert.ok(aangeroepen > 0, "artikel op andere host krijgt verdieping");
console.log("ok - verzamelpagina's worden alleen op de bedoelde uitgever herkend (#1351)");
