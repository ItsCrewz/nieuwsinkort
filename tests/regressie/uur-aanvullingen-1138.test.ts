import assert from "node:assert/strict";
import { berekenBody } from "../../src/dagdata";

const nu = Date.parse("2026-11-17T12:00:00Z");
const origineel = Date.now;
Date.now = () => nu;
try {
  const bron = { site: "NOS", href: "https://nos.nl/artikel/123" };
  const extra = { site: "Hart van Nederland", href: "https://www.hartvannederland.nl/artikel/456" };
  const item = { cat: "nl", kop: "Een bericht", ai: "Oude kern.", samenvatting: "Oude samenvatting.", punten: ["Bestaand punt"], bronnen: [bron], t: nu - 3600000 };
  const routine = { gegenereerd: "2026-11-17T09:00:00Z", items: [item] };
  const uur = { gegenereerd: "2026-11-17T11:00:00Z", items: [{ ...item, ai: "Nieuwe kern.", samenvatting: "Nieuwe samenvatting.", punten: [], bronnen: [{ ...bron, href: `${bron.href}?utm_source=test` }, extra] }, { ...item, kop: "Ander verhaal", bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/ander" }] }] };
  const lees = async (s: any, h: any) => JSON.parse(await berekenBody(s, h, null, nu));
  const uit = await lees(routine, uur);
  assert.equal(uit.items.length, 2);
  const samen = uit.items.find((i: any) => i.kop === item.kop);
  assert.equal(samen.samenvatting, "Nieuwe samenvatting.");
  assert.equal(samen.ai, "Nieuwe kern.");
  assert.deepEqual(samen.punten, item.punten);
  assert.deepEqual(samen.bronnen, [bron, extra]);
  const ander = { ...item, kop: "Een ander verhaal", ai: "Verkeerde kern.", samenvatting: "Verkeerde samenvatting.", punten: ["Verkeerd punt"], beeld: "https://voorbeeld.nl/ander.jpg", beelden: ["https://voorbeeld.nl/ander2.jpg"], bronnen: [bron, extra] };
  const gedeeld = await lees(routine, { ...uur, items: [ander] });
  assert.equal(gedeeld.items[0].ai, item.ai);
  assert.equal(gedeeld.items[0].samenvatting, item.samenvatting);
  assert.deepEqual(gedeeld.items[0].punten, item.punten);
  assert.equal(gedeeld.items[0].beeld, undefined);
  // Gedeelde bronlinks dragen sinds #1558 ook beelden van een Worker-bundel over.
  assert.deepEqual(gedeeld.items[0].beelden, [ander.beelden[0], ander.beeld]);
  assert.deepEqual(gedeeld.items[0].bronnen, [bron, extra]);
  const tweedeBron = { site: "Hart van Nederland", href: "https://www.hartvannederland.nl/artikel/789" };
  const tweede = { ...item, kop: "Tweede routinebericht", bronnen: [tweedeBron] };
  const meerdere = await lees({ ...routine, items: [item, tweede] }, { ...uur, items: [{ ...ander, bronnen: [bron, tweedeBron, extra] }] });
  assert.equal(meerdere.items.length, 2);
  for (const bericht of meerdere.items) {
    assert.equal(bericht.ai, item.ai);
    assert.ok(bericht.bronnen.some((b: any) => b.href === extra.href));
  }
  const oud = await lees(routine, { ...uur, gegenereerd: "2026-11-17T08:00:00Z" });
  assert.equal(oud.items.find((i: any) => i.kop === item.kop).samenvatting, item.samenvatting);
  const ruw = await lees(routine, { ...uur, items: [{ ...uur.items[0], ruw: true }] });
  assert.equal(ruw.items[0].samenvatting, item.samenvatting);
  const gisteren = await lees(routine, { ...uur, gegenereerd: "2026-11-16T11:00:00Z" });
  assert.deepEqual(gisteren.items[0].bronnen, [bron]);
} finally { Date.now = origineel; }
console.log("✓ #1138 uurdata vult routinebericht aan zonder oudere inhoud terug te zetten");
