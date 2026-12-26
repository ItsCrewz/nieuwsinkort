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

// Aanroeper src/meer.ts: verzamelpagina blokkeert de verdieping; artikel op andere host en gewoon Computable-pad niet.
// Gemockte fetch levert per sleutel een geldig antwoord; resultaat wordt gecontroleerd, niet alleen de aanroep.
const item = (meer: string, href: string) => ({ meer, bronnen: [{ href }] }) as any;
const aangevraagd: string[] = [];
const echt = globalThis.fetch;
globalThis.fetch = (async (u: any) => {
  const k = decodeURIComponent(String(u).split("k=")[1]);
  aangevraagd.push(k);
  return Response.json({ uitleg: [`verdieping ${k}.`] });
}) as any;
try {
  assert.equal(await prefetchMeer(item("a/verzamel", verzamel)), null);
  assert.deepEqual(aangevraagd, [], "verzamelpagina doet geen verdiepingsaanvraag");
  const anders = await prefetchMeer(item("b/anders", "https://voorbeeld.nl/kort-nieuws-en-meer"));
  assert.deepEqual(anders?.uitleg, ["verdieping b/anders."]);
  const gewoon = await prefetchMeer(item("c/gewoon", "https://www.computable.nl/2026/11/04/gewoon-artikel/"));
  assert.deepEqual(gewoon?.uitleg, ["verdieping c/gewoon."]);
  assert.deepEqual(aangevraagd, ["b/anders", "c/gewoon"]);
} finally { globalThis.fetch = echt; }
console.log("ok - verzamelpagina's worden alleen op de bedoelde uitgever herkend (#1351)");
