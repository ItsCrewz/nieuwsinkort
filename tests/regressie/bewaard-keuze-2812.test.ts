// #2812: bewaarde berichten migreren, blijven leesbaar na 06:00, volgen correcties en intrekkingen en melden opslagfouten.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { zetNepDom } from "../hulp/nepdom";
import type { Data, Item } from "../../src/types";

const antwoorden: Record<string, unknown> = { "/meer": { uitleg: ["Dit is de uitgebreide uitleg bij het bericht."] } };
const dom = zetNepDom(antwoorden);
const g = globalThis as any;
g.window.setTimeout = (f: () => void, ms?: number) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
const { createRoot } = await import("react-dom/client");
const B = await import("../../src/bewaard");
const K = await import("../../src/bewaar-knop");
const { BRAND_AI } = await import("../../src/correcties");
const { metHoofdselectie, merge } = await import("../../src/dagdata");

const dag = "2026-12-27";
const item: Item = { id: "abc12345", cat: "nl", geverifieerd: true, kop: "Treinen rijden weer na de storing", ai: "Het treinverkeer komt weer op gang.", samenvatting: "De storing is verholpen.", punten: ["Reizigers kunnen weer reizen."], tijd: "12:30", bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1" }], meer: "meer-1", feitContext: ["intern"] };
const tweede: Item = { ...item, id: "def67890", kop: "Brug in Haarlem gaat morgen dicht", meer: undefined };
const data = (items: Item[], tijd = "2026-12-27T13:00:00+01:00", extra: Partial<Data> = {}): Data => ({
  datum: tijd.slice(0, 10), gegenereerd: tijd, dag_samenvatting: "", items, filmpjes: [],
  weer: { plaats: "Nederland", bijgewerkt: "", verwachting: "", waarschuwing: "", dagen: [], bronnen: [] }, ...extra,
});
const opslag = window.localStorage;
const zet = (v: unknown) => opslag.setItem(B.BEWAARD_SLEUTEL, JSON.stringify(v));
const lees = () => B.leesBewaard(opslag);
let n = 0;
const t = async (naam: string, f: () => void | Promise<void>) => { await f(); n++; console.log("✓", naam); };

await t("migratie van bestaande ids en volledige items behoudt alle bewaarde berichten", () => {
  zet([
    item.id,
    { id: tweede.id, dag },
    { id: "zzzzzzzz" },
    { item: { ...tweede, id: "aaaa1111" }, dag },
    { ...tweede, id: "bbbb2222", dag },
    { kapot: true },
  ]);
  let lijst = lees();
  assert.equal(lijst.length, 5);
  assert.equal(lijst[0].ontbreekt, true);
  K.synchroniseerBewaard(data([item, tweede]), true);
  lijst = lees();
  assert.equal(lijst.length, 5);
  assert.equal(lijst[0].item.kop, item.kop);
  assert.equal(lijst[0].dag, dag);
  assert.equal(lijst[0].adres, "/bericht/2026-12-27/abc12345-treinen-rijden-weer-na-de-storing");
  assert.equal(lijst[1].item.kop, tweede.kop);
  assert.equal(lijst[2].ontbreekt, true, "een onvindbaar oud id blijft staan zodat de gebruiker het kan verwijderen");
  assert.equal(lijst[3].item.id, "aaaa1111");
  assert.equal(lijst[4].item.id, "bbbb2222");
  const ruw = JSON.parse(opslag.getItem(B.BEWAARD_SLEUTEL)!);
  assert.deepEqual(ruw[5], { kapot: true }, "onleesbare invoer wordt niet stil verwijderd");
  assert.equal(B.wisselBewaard(lijst, lijst[2].item, "").length, 4);
});

await t("bewaard bericht blijft leesbaar na de dagwissel en na 06:00", async () => {
  zet([]);
  K.synchroniseerBewaard(null, false);
  // Leeg geheugen en opslag gelijkzetten via een nieuwe synchronisatie.
  let api!: ReturnType<typeof K.useBewaard>;
  function Proef() { api = K.useBewaard(); return null; }
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => root.render(createElement(Proef)));
  await act(async () => { assert.equal(api.wissel(item, dag), true); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  let b = lees()[0];
  assert.equal(b.item.kop, item.kop);
  assert.equal(b.item.ai, item.ai);
  assert.equal(b.item.samenvatting, item.samenvatting);
  assert.deepEqual(b.item.punten, item.punten);
  assert.deepEqual(b.item.bronnen, item.bronnen);
  assert.deepEqual(b.uitgebreid?.uitleg, ["Dit is de uitgebreide uitleg bij het bericht."]);
  assert.equal(b.datum, dag);
  assert.equal(b.adres, "/bericht/2026-12-27/abc12345-treinen-rijden-weer-na-de-storing");
  assert.equal(b.item.feitContext, undefined);

  for (const tijd of ["2026-12-28T00:00:00+01:00", "2026-12-28T05:59:00+01:00", "2026-12-28T06:00:00+01:00", "2026-12-28T06:01:00+01:00"]) {
    await act(async () => K.synchroniseerBewaard(data([tweede], tijd), true));
    b = lees()[0];
    assert.equal(b.item.kop, item.kop, tijd);
    assert.equal(b.status, undefined, "verdwijnen door de dagwissel is geen intrekking");
    assert.equal(b.dag, dag);
    assert.deepEqual(b.uitgebreid?.uitleg, ["Dit is de uitgebreide uitleg bij het bericht."]);
  }
  await act(async () => root.unmount());
});

await t("correcties uit correcties.ts en live data vervangen de bewaarde versie", () => {
  const fx = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8"));
  zet([{ item: fx.item, dag }]);
  K.synchroniseerBewaard(data([], "2026-12-28T07:00:00+01:00"), true);
  assert.equal(lees()[0].item.ai, BRAND_AI);
  assert.equal(lees()[0].status, "gecorrigeerd");

  zet([{ ...B.maakBewaard(item, dag), uitgebreid: { uitleg: ["Oude uitgebreide uitleg."] } }]);
  const nieuw = { ...item, kop: "Treinen rijden weer volgens de normale dienstregeling", ai: "Alle treinen rijden weer normaal." };
  K.synchroniseerBewaard(data([nieuw]), false);
  assert.equal(lees()[0].item.kop, item.kop, "offline gegevens overschrijven de bewaarde versie niet");
  K.synchroniseerBewaard(data([nieuw]), true);
  let b = lees()[0];
  assert.equal(b.item.kop, nieuw.kop);
  assert.equal(b.status, "gecorrigeerd");
  assert.equal(b.dag, dag);
  assert.equal(b.adres, "/bericht/2026-12-27/abc12345-treinen-rijden-weer-na-de-storing", "het opgeslagen adres blijft vast");
  assert.notDeepEqual(b.uitgebreid?.uitleg, ["Oude uitgebreide uitleg."]);

  K.synchroniseerBewaard(data([], "2026-12-29T07:00:00+01:00", { bewaardeCorrecties: [{ id: item.id!, dag, item: { ai: "Een latere correctie van het bericht." } }] }), true);
  b = lees()[0];
  assert.equal(b.item.ai, "Een latere correctie van het bericht.");
  assert.equal(b.dag, dag);
});

await t("ingetrokken bericht toont een melding en blijft ingetrokken", () => {
  zet([B.maakBewaard(item, dag), B.maakBewaard(tweede, dag)]);
  const d = data([tweede], "2026-12-28T07:00:00+01:00", { ingetrokken: [{ id: item.id!, dag }] });
  K.synchroniseerBewaard(d, true);
  let lijst = lees();
  assert.equal(lijst[0].status, "ingetrokken");
  assert.equal(lijst[0].item.ai, "");
  assert.equal(lijst[1].status, undefined);
  K.synchroniseerBewaard(data([item, tweede]), true);
  lijst = lees();
  assert.equal(lijst[0].status, "ingetrokken");

  const nu = Date.parse("2026-12-27T13:00:00+01:00");
  const server: any = metHoofdselectie(data([item, tweede], undefined, { ingetrokken: [item.id!] }), nu);
  assert.deepEqual(server.items.map((i: Item) => i.id), [tweede.id]);
  assert.deepEqual(server.ingetrokken, [item.id]);

  zet([B.maakBewaard(item, dag)]);
  const perItem: any = metHoofdselectie(data([{ ...item, ingetrokken: true }, tweede]), nu);
  assert.deepEqual(perItem.items.map((i: Item) => i.id), [tweede.id]);
  assert.deepEqual(perItem.ingetrokken, [item.id]);
  K.synchroniseerBewaard(perItem, true);
  assert.equal(lees()[0].status, "ingetrokken", "intrekking op het bericht zelf bereikt de bewaarde kopie");

  const later = "2026-12-28T07:00:00+01:00";
  zet([B.maakBewaard(item, dag)]);
  K.synchroniseerBewaard(data([{ ...item, ai: "Een gecorrigeerde samenvatting van de volgende dag." }], later), true);
  assert.equal(lees()[0].item.ai, "Een gecorrigeerde samenvatting van de volgende dag.");
  assert.equal(lees()[0].status, "gecorrigeerd");
  assert.equal(lees()[0].dag, dag);
  const laterIngetrokken: any = metHoofdselectie(data([{ ...item, ingetrokken: true }, tweede], later), Date.parse(later));
  K.synchroniseerBewaard(laterIngetrokken, true);
  assert.equal(lees()[0].status, "ingetrokken");

  const echt = Date.now;
  try {
    Date.now = () => nu;
    const samen: any = merge(data([item, tweede]), data([], undefined, { ingetrokken: [item.id!] }));
    assert.deepEqual(samen.ingetrokken, [item.id!]);
    const samenItem: any = merge(data([item, tweede]), data([{ ...item, ingetrokken: true }]));
    assert.ok(samenItem.ingetrokken.includes(item.id));
  } finally { Date.now = echt; }
});

await t("de nieuwste correctie wint bij samengevoegde routine- en uurdata", () => {
  const echt = Date.now;
  try {
    Date.now = () => Date.parse("2026-12-27T13:05:00+01:00");
    const oud = { id: item.id!, dag, item: { ai: "Correctie van twaalf uur." } };
    const nieuw = { id: item.id!, dag, item: { ai: "Correctie van één uur." } };
    const a = data([item], "2026-12-27T12:00:00+01:00", { bewaardeCorrecties: [oud] });
    const b = data([item], "2026-12-27T13:00:00+01:00", { bewaardeCorrecties: [nieuw] });
    for (const samen of [merge(a, b), merge(b, a)]) {
      const uit = B.werkBewaardBij([B.maakBewaard(item, dag)], samen as Data, true);
      assert.equal(uit[0].item.ai, nieuw.item.ai);
    }
  } finally { Date.now = echt; }
});

await t("opeenvolgende gedeeltelijke correcties gelden samen met de nieuwste waarde per veld", () => {
  const echt = Date.now;
  try {
    Date.now = () => Date.parse("2026-12-28T13:05:00+01:00");
    const a = data([], "2026-12-28T12:00:00+01:00", { bewaardeCorrecties: [
      { id: item.id!, dag, item: { ai: "Eerste gecorrigeerde samenvatting.", punten: ["Gecorrigeerd kernpunt."] } },
      { id: item.id!, dag, item: { ai: "Tweede gecorrigeerde samenvatting." } },
      { id: tweede.id!, dag, item: { samenvatting: "Alleen voor een ander bericht." } },
      { id: item.id!, dag: "2026-12-26", item: { samenvatting: "Alleen voor een andere dag." } },
    ] });
    const b = data([], "2026-12-28T13:00:00+01:00", { bewaardeCorrecties: [
      { id: item.id!, dag, item: { kop: "Gecorrigeerde kop over de treinen" } },
      null as any,
      { id: item.id!, dag, item: null as any },
    ] });
    const controleer = (uit: ReturnType<typeof B.leesBewaard>) => {
      assert.equal(uit[0].item.ai, "Tweede gecorrigeerde samenvatting.");
      assert.equal(uit[0].item.kop, "Gecorrigeerde kop over de treinen");
      assert.deepEqual(uit[0].item.punten, ["Gecorrigeerd kernpunt."]);
      assert.equal(uit[0].item.samenvatting, item.samenvatting);
      assert.equal(uit[0].item.id, item.id);
      assert.equal(uit[0].status, "gecorrigeerd");
    };
    for (const samen of [merge(a, b), merge(b, a)]) {
      const uit = B.werkBewaardBij([B.maakBewaard(item, dag)], samen as Data, true);
      controleer(uit);
      assert.equal(B.werkBewaardBij(uit, samen as Data, true), uit, "opnieuw verwerken verandert niets");
      zet([B.maakBewaard(item, dag)]);
      K.synchroniseerBewaard(samen as Data, true);
      controleer(lees());
    }
    let apart = B.werkBewaardBij([B.maakBewaard(item, dag)], a, true);
    apart = B.werkBewaardBij(apart, b, true);
    controleer(apart);
    const ingetrokken = B.werkBewaardBij([B.maakBewaard(item, dag)], data([], "2026-12-28T13:00:00+01:00", { bewaardeCorrecties: [
      { id: item.id!, dag, item: { ingetrokken: true } },
      { id: item.id!, dag, item: { kop: "Latere kop", ingetrokken: false } },
    ] }), true);
    assert.equal(ingetrokken[0].status, "ingetrokken");
    assert.equal(ingetrokken[0].item.ai, "");
  } finally { Date.now = echt; }
});

await t("expliciete correcties van alleen afbeeldingen, tijd en ruwe status worden bewaard", () => {
  const wijzigingen: Partial<Item>[] = [
    { beeld: "https://example.com/nieuw.jpg" },
    { beelden: ["https://example.com/1.jpg", "https://example.com/2.jpg"] },
    { tijd: "14:45" },
    { t: Date.parse("2026-12-27T14:45:00+01:00") },
    { ruw: true },
    { beeld: "https://example.com/samen.jpg", tijd: "15:00" },
  ];
  for (const wijziging of wijzigingen) {
    const begin = { ...B.maakBewaard(item, dag), uitgebreid: { uitleg: ["Bewaarde uitgebreide uitleg."] } };
    zet([begin]);
    const d = data([], "2026-12-29T07:00:00+01:00", { bewaardeCorrecties: [{ id: item.id!, dag, item: wijziging }] });
    K.synchroniseerBewaard(d, true);
    const uit = lees();
    for (const [veld, waarde] of Object.entries(wijziging)) assert.deepEqual(uit[0].item[veld as keyof Item], waarde, veld);
    assert.equal(uit[0].status, "gecorrigeerd");
    assert.equal(uit[0].item.kop, item.kop);
    assert.equal(uit[0].adres, begin.adres);
    assert.equal(uit[0].dag, dag);
    assert.deepEqual(uit[0].uitgebreid, begin.uitgebreid, "ongewijzigde uitgebreide tekst blijft behouden");
    assert.equal(B.werkBewaardBij(uit, d, true), uit);
  }
});

await t("de nieuwste beeldcorrectie vervangt zowel het oude beeld als de oude beeldenlijst", async () => {
  const { fotos } = await import("../../src/leesverder");
  const { bronrechten } = await import("../../src/bronrechten");
  const host = bronrechten.beeld[0];
  const oudFoto = `https://${host}/oud.jpg`, nieuwFoto = `https://${host}/nieuw.jpg`, laatsteFoto = `https://${host}/laatste.jpg`;
  const begin = B.maakBewaard({ ...item, beeld: oudFoto, beelden: [oudFoto] }, dag);
  const correctie = (...wijzigingen: Partial<Item>[]) => data([], "2026-12-29T07:00:00+01:00", {
    bewaardeCorrecties: wijzigingen.map((w) => ({ id: item.id!, dag, item: w })),
  });
  assert.deepEqual(fotos(begin.item), [oudFoto]);
  const gevallen: { d: Data; verwacht: string[] }[] = [
    { d: correctie({ beeld: nieuwFoto }), verwacht: [nieuwFoto] },
    { d: correctie({ beelden: [nieuwFoto] }), verwacht: [nieuwFoto] },
    { d: correctie({ beelden: [nieuwFoto] }, { beeld: laatsteFoto }, { kop: "Nieuwe kop over de treinen" }), verwacht: [laatsteFoto] },
    { d: correctie({ beeld: nieuwFoto }, { beelden: [laatsteFoto] }), verwacht: [laatsteFoto] },
    { d: correctie({ beeld: "" }), verwacht: [] },
    { d: correctie({ beelden: [] }), verwacht: [] },
    { d: correctie({ tijd: "16:00" }), verwacht: [oudFoto] },
  ];
  for (const { d, verwacht } of gevallen) {
    zet([begin]);
    K.synchroniseerBewaard(d, true);
    const uit = lees();
    assert.deepEqual(fotos(uit[0].item), verwacht);
    assert.equal(B.werkBewaardBij(uit, d, true), uit);
  }
});

await t("opslagfout toont een duidelijke melding en verandert de bewaarde lijst niet", async () => {
  zet([B.maakBewaard(tweede, dag)]);
  K.synchroniseerBewaard(null, false);
  let api!: ReturnType<typeof K.useBewaard>;
  function Proef() { api = K.useBewaard(); return createElement(K.BewaarKnop, { item, dag }); }
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => root.render(createElement(Proef)));
  const origineel = opslag.setItem;
  for (const naam of ["QuotaExceededError", "SecurityError"]) {
    opslag.setItem = () => { throw new DOMException("geweigerd", naam); };
    await act(async () => { assert.equal(api.wissel(item, dag), false); });
    assert.match(dom.doc.body.textContent, /Opslaan is niet gelukt/);
    assert.deepEqual(api.lijst.map((b) => b.item.id), [tweede.id]);
    assert.deepEqual(lees().map((b) => b.item.id), [tweede.id]);
  }
  opslag.setItem = origineel;
  const win = window as any;
  const vorige = win.localStorage;
  Object.defineProperty(win, "localStorage", { configurable: true, get() { throw new DOMException("geblokkeerd", "SecurityError"); } });
  try {
    await act(async () => { assert.equal(api.wissel(item, dag), false); });
    assert.match(dom.doc.body.textContent, /Opslaan is niet gelukt/);
  } finally {
    Object.defineProperty(win, "localStorage", { configurable: true, writable: true, value: vorige });
  }
  await act(async () => root.unmount());
});

await t("privacytekst op /over noemt de lokale opslag van bewaarde berichten", () => {
  const html = readFileSync("public/over.html", "utf8");
  assert.match(html, /lokale opslag van deze browser/);
  assert.match(html, /Wis je je browsergegevens/);
});
console.log(n + " tests");
