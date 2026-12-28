import assert from "node:assert/strict";
import { artikelId, artikelPad, artikelSlug, linkId, parsePad } from "../src/artikelid";
import { readFileSync } from "node:fs";
import { artikelUrl } from "../src/delen";
import { buildSources, filterArtikelBronnen, sourceKey } from "../src/sources";
import type { Item } from "../src/types";
import { merge } from "../src/dagdata";
import { normLink } from "../worker/src/cluster";
import { valideer } from "../src/valideer";
const a = { geverifieerd: true, kop: "Een café", bronnen: [{ href: "https://www.example.nl/a?utm_source=feed" }] };
assert.equal(artikelId(a), linkId("http://example.nl/a"));
assert.equal(artikelId({ ...a, id: linkId(a.bronnen[0].href), bronnen: [{ href: "https://example.nl/b" }] }), artikelId(a));
assert.equal(artikelSlug("Één café!"), "een-cafe");
assert.equal(artikelSlug("!!!"), "");
assert.equal(parsePad(artikelPad(a, "2026-11-04"))?.id, artikelId(a));
for (const id of [12345678, null, {}, ["abcdefgh"], "ABCDEFGH", "abc1234", "abc123456", "abc-1234"]) {
  const item = { ...a, id: id as any };
  assert.equal(artikelId(item), linkId(a.bronnen[0].href));
  assert.equal(parsePad(artikelPad(item, "2026-11-04"))?.id, artikelId(item));
  assert.equal(artikelId({ id: id as any }), "");
}
assert.equal(artikelId({ id: "abc12345" }), "abc12345");
assert.equal(artikelPad({ kop: "Bronloos", id: "ONGELDIG" }, "2026-11-04"), "");

// ---- samengevoegd uit tests/regressie/bronfilter-identiteit-1445.test.ts (eigen scope) ----
{
// #1445: een bericht zonder id houdt dezelfde artikel-, deel- en openroute na uit- en aanzetten van de eerste bron.







const basis = JSON.parse(readFileSync("tests/regressie/fixtures/artikel-bronnen-829.json", "utf8")) as Item;
const { id: _weg, ...zonderId } = basis;
const item = zonderId as Item;
const { index } = buildSources(null, null);
const sleutel = (i: number) => sourceKey(index, "nl", item.bronnen[i].site, item.bronnen[i].href);
const dag = "2026-11-04";
const open = (i: Item) => artikelId(i) || "";

assert.equal(item.id, undefined);
const bron = (uit: Set<string>) => filterArtikelBronnen(item, index, uit)!;
const aan = bron(new Set());
const eerstUit = bron(new Set([sleutel(0)]));
const weerAan = bron(new Set());
assert.deepEqual(eerstUit.bronnen, [item.bronnen[1]]); // uitgezette bron blijft verborgen
assert.equal(bron(new Set([sleutel(0), sleutel(1)])), null);
for (const i of [aan, eerstUit, weerAan]) {
  assert.equal(artikelId(i), artikelId(item));
  assert.equal(artikelPad(i, dag), artikelPad(item, dag));
  assert.equal(artikelUrl(i, dag), artikelUrl(item, dag)); // delen
  assert.equal(open(i), open(item)); // openen (route-id)
}
// Tweede bron uitzetten verandert niets aan de identiteit; het gefilterde bericht wordt zelf stabiel.
assert.equal(artikelId(bron(new Set([sleutel(1)]))), artikelId(item));
assert.equal(artikelId(filterArtikelBronnen(eerstUit, index, new Set())!), artikelId(item));
// Bronloos bericht blijft ongewijzigd.
const bronloos = { ...item, bronnen: [] } as Item;
assert.equal(filterArtikelBronnen(bronloos, index, new Set([sleutel(0)])), bronloos);
assert.equal(artikelId(bronloos), "");
}

// ---- samengevoegd uit tests/regressie/queryparameters-707.test.ts (eigen scope) ----
{
const nu = new Date().toISOString();
const item = (kop: string, href: string) => ({ geverifieerd: true, kop, ai: "Korte uitleg bij het nieuwsbericht.", cat: "nl", t: Date.now(), bronnen: [{ href }] });
const een = "https://voorbeeld.nl/artikel?id=1&utm_source=rss";
const twee = "https://voorbeeld.nl/artikel?id=2&fbclid=abc";
const sleutel = normLink(een);
const uit = merge({ gegenereerd: nu, items: [item("Eerste bericht", een)] }, {
  gegenereerd: nu, items: [item("Tweede nieuws", twee), item("Dubbele versie", "https://voorbeeld.nl/artikel?utm_medium=social&id=1")],
  meerKeys: [sleutel, normLink(twee)],
});
assert.deepEqual(uit.items.map((i: { kop: string }) => i.kop), ["Tweede nieuws", "Eerste bericht"]);
assert.deepEqual(uit.items.map((i: { meer: string }) => i.meer), [normLink(twee), sleutel]);
assert.notEqual(linkId(een), linkId(twee));
assert.equal(normLink("https://voorbeeld.nl/artikel?b=2&id=AbC&utm_campaign=x&a=1#deel"), normLink("https://voorbeeld.nl/artikel?a=1&id=AbC&b=2&gclid=y"));
assert.notEqual(normLink("https://voorbeeld.nl/artikel?id=AbC"), normLink("https://voorbeeld.nl/artikel?id=abc"));
}

// ---- samengevoegd uit tests/valideer.test.ts (eigen scope) ----
{
const bron = JSON.parse(readFileSync("public/data.json", "utf8"));
const geldig = valideer(bron);
assert.equal(geldig.afgewezen, 0);
assert.deepEqual(geldig.data, bron);
const stuk = { ...bron, items: [bron.items[0], null, { ...bron.items[0], punten: [1] }, { ...bron.items[0], bronnen: [null] }], filmpjes: [bron.filmpjes[0], { ...bron.filmpjes[0], titel: 5 }], dumpert: [null] };
const resultaat = valideer(stuk);
assert.equal(resultaat.afgewezen, 5);
assert.deepEqual(resultaat.data.items, [bron.items[0]]);
assert.deepEqual(resultaat.data.filmpjes, [bron.filmpjes[0]]);
assert.deepEqual(resultaat.data.dumpert, []);
for (const waarde of [null, [], { ...bron, items: {} }]) assert.throws(() => valideer(waarde));
for (const datum of [undefined, null, "", "ongeldig", 123]) assert.throws(() => valideer({ ...bron, gegenereerd: datum }));
for (const datum of ["2026-01-01T22:59:59Z", "2026-01-01T23:00:00Z"]) assert.equal(valideer({ ...bron, gegenereerd: datum }).data.gegenereerd, datum);
// Optionele velden (id, t, gisteren): ongeldig = weglaten, bericht blijft; ontbrekend blijft ontbrekend.
const basis = bron.items[0], vid = bron.filmpjes[0];
const zonder = (o: any) => { const { id, t, gisteren, ...rest } = o; return rest; };
const goed = valideer({ ...bron, items: [{ ...zonder(basis), id: "abcd1234", t: 5, gisteren: true }], filmpjes: [{ ...zonder(vid), t: 7 }], dumpert: [] });
assert.equal(goed.afgewezen, 0);
assert.deepEqual([goed.data.items[0].id, goed.data.items[0].t, (goed.data.items[0] as any).gisteren, goed.data.filmpjes[0].t], ["abcd1234", 5, true, 7]);
const oud = valideer({ ...bron, items: [zonder(basis)], filmpjes: [zonder(vid)], dumpert: [] });
assert.equal(oud.afgewezen, 0);
for (const k of ["id", "t", "gisteren"]) assert.ok(!(k in oud.data.items[0]));
for (const id of [123, "../x", "ABCD1234", "abc", "abcd12345", null, ""]) {
  const r = valideer({ ...bron, items: [{ ...basis, id }], filmpjes: [], dumpert: [] });
  assert.equal(r.afgewezen, 0);
  assert.ok(!("id" in r.data.items[0]));
  assert.equal(artikelPad(r.data.items[0], "2026-01-01").split("/")[3].slice(0, 8), linkId(basis.bronnen[0].href));
}
for (const t of ["5", NaN, Infinity, null, {}]) {
  const r = valideer({ ...bron, items: [{ ...basis, t }], filmpjes: [{ ...vid, t }], dumpert: [{ ...vid, t }] });
  assert.equal(r.afgewezen, 0);
  assert.ok(!("t" in r.data.items[0]) && !("t" in r.data.filmpjes[0]) && !("t" in r.data.dumpert[0]));
}
for (const gisteren of ["ja", 1, null]) assert.ok(!("gisteren" in valideer({ ...bron, items: [{ ...basis, gisteren }], filmpjes: [], dumpert: [] }).data.items[0]));
console.log("✓ data.json-validatie en ongeldige berichten");
}
