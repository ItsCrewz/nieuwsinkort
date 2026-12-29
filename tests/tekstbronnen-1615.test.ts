// #1615: Tweede Kamer, AFM, Autoriteit Persoonsgegevens en Rechtspraak.nl, met ingekorte echte antwoorden (tests/fixtures/1615).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dagSleutel, primairVan, publiekePrimaireKaart } from "../src/primaire-bronnen";
import { indexeerbaar } from "../src/indexeerbaar";
import { berichtHtml } from "../src/berichthtml";
import { homeNoscript } from "../src/homehtml";
import { buildSources, filterArtikelBronnen, sourceKey } from "../src/sources";
import { bronLabel } from "../src/nieuws-hulp";
import { metHoofdselectie } from "../src/dagdata";
import { ontdubbelDag, voegDagSamen } from "../src/dagontdubbel";
import { bronTekstKern, tekstHash, verificatieMerk } from "../worker/src/verificatie";
import { summarizeMetVerificatie, type Usage } from "../worker/src/ai";
import { ontdubbelVerhalen } from "../src/verhaaldubbel";
import { parseFeed } from "../worker/src/parse";
import { cluster, normLink } from "../worker/src/cluster";
import { documentBron, docxTekst, uitspraakTekst } from "../worker/src/tekstbron";
import { binnenDagmaximum, haalPrimaireArtikelen, registreerDag } from "../worker/src/primair-run";
import { pasRegelsToe, primaireArtikelTekst, promptRegels } from "../worker/src/primair-regels";
import { budget, items, kandidaten, samenvattingen, voorafArtikels } from "../worker/src/run-samenvatten";
import { runArt } from "../worker/src/ophalen";

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", naam); };
const fixture = (f: string) => readFileSync("tests/fixtures/1615/" + f, "utf8");
const feeds: any[] = JSON.parse(readFileSync("scripts/pipeline/feeds.json", "utf8"));
const catalogus: any[] = JSON.parse(readFileSync("public/bronnen.json", "utf8")).groepen.flatMap((g: any) => g.bronnen);
const feedUrl = (deel: string): string => feeds.find((f) => f.url.includes(deel)).url;
const TK_API = feedUrl("gegevensmagazijn");
const kamerstukken = () => parseFeed(fixture("kamerstukken.json"), TK_API);
const DOC_URL = () => kamerstukken().find((e) => e.l.includes("&doc=") && !e.l.includes("&xml=1"))!.l;

await t("vier bronnen geregistreerd met voorwaarden, licentie, alleen tekst en laag dagmaximum", () => {
  const nieuw = feeds.filter((f) => f.notitie?.includes("29-12-2026") && /tweedekamer|afm\.nl|persoonsgegevens|rechtspraak/.test(f.url));
  assert.equal(nieuw.length, 5);
  for (const f of nieuw) {
    assert.equal(f.cat, "nl");
    assert.equal(f.alleenTekst, true);
    assert.equal(f.primair, true);
    assert.equal(f.ua, "bot");
    assert.ok(f.licentie && f.voorwaarden.startsWith("https://"));
    assert.ok(f.dagMax >= 2 && f.dagMax <= 3);
  }
  for (const naam of ["Tweede Kamer", "AFM", "Autoriteit Persoonsgegevens", "Rechtspraak.nl"]) assert.equal(catalogus.filter((b) => b.naam === naam).length, 1, naam);
  assert.ok(!feeds.some((f) => /pvv\.nl|fvd\.nl|denk\.nl|sp\.nl|boerburgerbeweging|dnb\.nl|acm\.nl|rivm\.nl/.test(f.url) && f.notitie?.includes("29-12-2026")));
});

await t("feedparsing per bron", () => {
  const tk = parseFeed(fixture("tweedekamer.xml"), feedUrl("tweedekamer.nl/rss"));
  assert.ok(tk.length && tk.every((e) => !e.l.includes("woo-besluiten") && !(e as any).img));
  const afm = parseFeed(fixture("afm.xml"), feedUrl("afm.nl"));
  assert.ok(afm.length >= 2 && afm.every((e) => !/\/art-(column|blog)/.test(e.l) && e.d && primairVan(e.l)?.id === "afm"));
  const ap = parseFeed(fixture("ap.xml"), feedUrl("persoonsgegevens"));
  assert.ok(ap.length >= 2 && ap.every((e) => primairVan(e.l)?.id === "ap" && e.d && !(e as any).img));
  const rs = parseFeed(fixture("rechtspraak.xml"), feedUrl("rechtspraak"));
  assert.equal(rs.length, 3, "zonder inhoudsindicatie, asiel en arbeidszaak vallen af");
  assert.ok(rs.every((e) => !e.t.startsWith("ECLI") && primairVan(e.l)?.id === "rechtspraak"));
});

await t("elke fractie krijgt hetzelfde standpuntlabel, dezelfde regels en hetzelfde maximum", () => {
  const es = kamerstukken();
  const partijen = [...new Set(es.map((e) => primairVan(e.l)!.partij!))];
  assert.deepEqual(partijen.sort(), ["CDA", "FVD", "Groep Markuszower", "PVV", "SP", "VVD"]);
  assert.equal(es.filter((e) => primairVan(e.l)!.partij === "PVV").length, 4, "feed per fractie begrensd");
  for (const e of es) {
    const p = primairVan(e.l)!;
    assert.equal(p.dagMax, 1);
    assert.equal(p.volgens, p.partij === "Groep Markuszower" ? "Groep Markuszower" : "de " + p.partij);
    assert.equal(dagSleutel(p), "tweedekamer:" + p.partij);
    assert.match(promptRegels(p), /standpunt/);
    assert.ok(e.s.includes(`(${p.partij}), eerste ondertekenaar`));
    const uit = pasRegelsToe({ kop: "Kabinet moet ingrijpen", ai: "Het kabinet moet ingrijpen.", samenvatting: "Er is actie nodig.", punten: [] }, e.l, e.s, ["Vragen aan het kabinet over het onderwerp."])!;
    assert.equal(uit.kop, p.partij + ": Kabinet moet ingrijpen");
    assert.equal(uit.ai, `Volgens ${p.volgens}: Het kabinet moet ingrijpen.`);
  }
  // één stuk per fractie per dag, voor elke fractie apart
  const clusters = cluster(es.map((e) => ({ cat: "nl", site: "x", href: e.l, t: e.t, s: e.s, d: e.d! })));
  assert.equal(clusters.length, es.length, "stukken worden nooit onderling samengevoegd");
  const c: any = { st: {} };
  const gekozen = binnenDagmaximum(c, clusters);
  for (const partij of partijen) assert.equal(gekozen.filter((k) => primairVan(k.c[0].href)!.partij === partij).length, 1);
  for (const k of gekozen) registreerDag(c, k);
  assert.equal(c.st.primairDag["tweedekamer:PVV"].length, 1);
});

await t("documenttekst: Kamervragen uit docx en uitspraak uit de open-data-API", async () => {
  const bin = readFileSync("tests/fixtures/1615/kamervragen.docx");
  const tekst = await docxTekst(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
  assert.match(tekst.join(" "), /Vragen van het lid Voorbeeld \(SP\)/);
  assert.deepEqual(await docxTekst(new TextEncoder().encode("geen zip, maar wel lang genoeg").buffer as ArrayBuffer), []);
  assert.deepEqual(uitspraakTekst(fixture("uitspraak.xml")), [], "afgekapt echt voorbeeld blijft buiten publicatie");
  assert.deepEqual(uitspraakTekst("<open-rechtspraak/>"), []);
  const rs = documentBron("https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:GHARL:2026:7800");
  assert.ok(rs && rs.url === "https://data.rechtspraak.nl/uitspraken/content?id=ECLI:NL:GHARL:2026:7800");
  assert.equal(documentBron("https://www.afm.nl/nl-nl/sector/actueel/x"), null);
  const oud = globalThis.fetch, gezien: string[] = [];
  globalThis.fetch = (async (url: any) => { gezien.push(String(url)); return new Response(bin); }) as any;
  try {
    const r = await runArt({ url: DOC_URL(), kind: "art" }, Date.now());
    assert.equal(r.ok, true);
    assert.ok(r.json.length > 3);
    assert.match(gezien[0], /^https:\/\/gegevensmagazijn\.tweedekamer\.nl\/OData\/v4\/2\.0\/Document\([0-9a-f-]+\)\/resource$/);
  } finally { globalThis.fetch = oud; }
});

await t("Kamerstuk zonder leesbaar document valt af", async () => {
  const e = kamerstukken().find((x) => x.l.includes("&xml=1"))!;
  const k = cluster([{ cat: "nl", site: "x", href: e.l, t: e.t, s: e.s, d: e.d!, volledig: e.volledig }]);
  const env = { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([{ url: e.l, ok: true, json: [] }]) }) } };
  const c: any = { st: { art: {} }, env, since: 0, now: Date.now(), clusters: k, todo: [...k] };
  await haalPrimaireArtikelen(c);
  assert.equal(c.st.art[normLink(e.l)], undefined);
  assert.equal(c.todo.length, 0);
  assert.equal(c.clusters.length, 0);
});

await t("uitspraken: een verdachte wordt niet als dader neergezet", () => {
  const url = "https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:RBAMS:2026:1";
  const uit = pasRegelsToe({ kop: "Rechtbank over brand", ai: "De rechtbank sprak over de dader.", samenvatting: "De rechtbank hield de zaak aan.", punten: [] }, url, "De verdachte staat terecht.", ["De verdachte staat terecht."])!;
  assert.ok(!/dader/.test(uit.ai));
  assert.equal(pasRegelsToe({ kop: "Man stak brand", ai: "De man heeft de brand gepleegd.", samenvatting: "De rechtbank kijkt ernaar.", punten: [] }, url, "De verdachte staat terecht.", ["De verdachte staat terecht."]), null);
});

await t("AFM: een geldwaarschuwing houdt de volledige voorwaarden als details", () => {
  const url = "https://www.afm.nl/nl-nl/sector/actueel/2026/dec/waarschuwing";
  const artikel = primaireArtikelTekst("<main><p>De AFM waarschuwt voor een aanbieder zonder vergunning.</p><p>Maak geen geld over en doe aangifte.</p></main>", url);
  assert.deepEqual(primaireArtikelTekst("<article><p>Maak geen geld over.</p><p>© Alle rechten <b>voorbehouden</b>.</p></article>", url), []);
  const uit = pasRegelsToe({ kop: "AFM waarschuwt voor aanbieder", ai: "De AFM waarschuwt voor een aanbieder.", samenvatting: "De aanbieder heeft geen vergunning.", punten: [] }, url, artikel.join("\n"), artikel, "AFM waarschuwt voor aanbieder") as { aanvulling?: string[] };
  assert.ok(uit.aanvulling!.includes("Maak geen geld over en doe aangifte."));
});

const nu = Date.now();
const nieuws = { cat: "nl", site: "NOS", href: "https://nos.nl/artikel/1", t: "AFM legt accountantskantoor Baran Audit dwangsom op", s: "Toezichthouder AFM grijpt in bij Baran Audit.", d: nu - 3600e3, img: "https://images.cdn.nos.nl/a.jpg" };
const afmBericht = { cat: "nl", site: "AFM", href: "https://www.afm.nl/nl-nl/sector/actueel/2026/dec/mr-lod-baran-audit", t: "AFM legt drie lasten onder dwangsom op aan Baran Audit", s: "De AFM legt Baran Audit een dwangsom op vanwege tekortkomingen.", d: nu - 7200e3 };

await t("zelfde feit: één kaart, nieuws leidend, officiële bron als extra link en geen foto's", () => {
  const [k, ...rest] = cluster([{ ...afmBericht }, { ...nieuws }]);
  assert.equal(rest.length, 0);
  assert.deepEqual(k.c.map((x) => x.site), ["NOS", "AFM"]);
  assert.equal(k.key, normLink(nieuws.href));
  const item = { cat: "nl", kop: "AFM straft Baran Audit", ai: "De AFM legt een dwangsom op.", samenvatting: "Het kantoor moet tekortkomingen herstellen.", bronnen: k.c.map((x) => ({ site: x.site, href: x.href })), beelden: ["https://images.cdn.nos.nl/a.jpg"] };
  const uit: any = publiekePrimaireKaart(item);
  assert.equal(uit.beelden, undefined);
  assert.equal(uit.bronnen.length, 2);
  assert.match(uit.bronnen[1].vermelding, /^Bron: AFM, met bronvermelding\./);
  assert.equal(uit.bronnen[0].vermelding, undefined);
});

await t("dagontdubbeling doet mee, maar twee officiële stukken blijven apart", () => {
  const kaart = (href: string, site: string) => ({ kop: "AFM legt Baran Audit dwangsom op", ai: "De AFM legt Baran Audit een dwangsom op.", samenvatting: "Het kantoor moet tekortkomingen herstellen.", t: nu, cat: "nl", bronnen: [{ site, href }] });
  assert.equal(ontdubbelDag([kaart(nieuws.href, "NOS"), kaart(afmBericht.href, "AFM")] as any).length, 1);
  const es = kamerstukken();
  const twee = [kaart(es[0].l, "Standpunt van de SP"), kaart(es[1].l, "Standpunt van de VVD")];
  assert.equal(ontdubbelDag(twee as any).length, 2);
  assert.equal(ontdubbelVerhalen(twee as any).length, 2);
});

await t("noindex voor standpunten en gemengde kaarten; bronvermelding altijd zichtbaar", () => {
  const basis = { id: "abcd1234", cat: "nl", kop: "SP stelt vragen", ai: "Volgens de SP is actie nodig.", samenvatting: "De SP stelt vragen aan de minister.", geverifieerd: true, t: nu };
  const standpunt = { ...basis, bronnen: [{ site: "Standpunt van de SP", href: DOC_URL() }] };
  const officieel = { ...basis, bronnen: [{ site: "AFM", href: afmBericht.href }] };
  const gemengd = { ...basis, bronnen: [{ site: "NOS", href: nieuws.href }, { site: "AFM", href: afmBericht.href }] };
  assert.equal(indexeerbaar(standpunt), false);
  assert.equal(indexeerbaar(officieel), true);
  assert.equal(indexeerbaar({ ...officieel, geverifieerd: undefined }), false);
  assert.equal(indexeerbaar({ ...officieel, geverifieerd: false }), false);
  assert.equal(indexeerbaar({ ...officieel, alleenLink: true }), false);
  assert.equal(indexeerbaar(gemengd), false);
  assert.equal(indexeerbaar({ ...basis, geverifieerd: undefined, bronnen: [{ href: nieuws.href }] }), true, "bestaand nieuws blijft indexeerbaar");
  const sjabloon = '<head></head><div id="root"></div>';
  const html = berichtHtml(sjabloon, standpunt, "2026-12-29");
  assert.match(html, /name="robots" content="noindex"/);
  assert.match(berichtHtml(sjabloon, { ...officieel, geverifieerd: undefined }, "2026-12-29"), /name="robots" content="noindex"/);
  assert.ok(html.includes("Standpunt van de SP") && html.includes("Standpunt uit een Kamerstuk."));
  assert.ok(berichtHtml(sjabloon, officieel, "2026-12-29").includes("Bron: AFM, met bronvermelding."));
  assert.ok(homeNoscript({ gegenereerd: new Date(nu).toISOString(), items: [officieel] }).includes("Bron: AFM"));
  const data: any = metHoofdselectie({ items: [standpunt] }, nu);
  assert.match(data.items[0].bronnen[0].vermelding, /Tweede Kamer, CC0 1\.0/);
  assert.match(bronLabel(data.items[0].bronnen), /^Standpunt van de SP/);
});

await t("Worker: standpunt wacht op een gecontroleerde samenvatting; nieuws met AFM blijft één cluster", async () => {
  const stukken = kamerstukken().slice(0, 1);
  const rij = (url: string, entries: any[], naam: string) => ({ key: "nl|" + naam, g: "nl", s: { id: naam, naam, info: "", feeds: [{ url }] }, urls: [url], entries });
  const bronnen = [rij(TK_API, stukken, "Tweede Kamer"), rij("https://feeds.nos.nl/x", [{ t: nieuws.t, l: nieuws.href, s: nieuws.s, d: nieuws.d }], "NOS"), rij(feedUrl("afm.nl"), [{ t: afmBericht.t, l: afmBericht.href, s: afmBericht.s, d: afmBericht.d }], "AFM")];
  const c: any = { srcFeeds: bronnen, R: new Map(bronnen.map((b) => [b.urls[0], { url: b.urls[0], ok: true, entries: b.entries }])) };
  await kandidaten(c);
  assert.equal(c.clusters.length, 2);
  assert.ok(c.cands.some((x: any) => x.site === "Standpunt van de " + primairVan(stukken[0].l)!.partij));
  Object.assign(c, { U: "2026-12-29", env: { NIEUWS: { get: async () => null } }, now: nu, tel: {}, runner: {}, st: { sums: {}, links: {}, hashes: {}, llm: {} } });
  await samenvattingen(c);
  assert.equal(c.todo.length, 2);

  const partij = primairVan(stukken[0].l)!.partij!;
  const ai = { run: async (_m: string, o: any) => {
    const prompt: string = o.messages[1].content;
    const lijst = JSON.parse(prompt.slice(prompt.indexOf("\n[") + 1).split("\n")[0]);
    if (prompt.startsWith("Controleer")) return { response: JSON.stringify({ items: lijst.map((x: any) => ({ id: x.id, ok: true })) }) };
    return { response: JSON.stringify({ items: lijst.map((x: any) => x.bron.includes("Standpunt")
      ? { id: x.id, kop: "Vragen over Amerikaanse aanval op Cuba", ai: "De partij wil weten wat het kabinet van de aanval vindt.", samenvatting: "De partij vraagt de minister om de aanval duidelijk te veroordelen.", punten: [] }
      : { id: x.id, kop: "Toezichthouder AFM straft accountantskantoor", ai: "Baran Audit krijgt drie lasten onder dwangsom van de AFM.", samenvatting: "Het kantoor moet ernstige tekortkomingen in zijn werk herstellen.", punten: [] }) }) };
  } };
  Object.assign(c.env, { AI: ai, FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => Response.json(JSON.parse(init.body).jobs.map((j: any) => ({ url: j.url, ok: true, status: 200, ms: 1, json: ["Vragen van een lid (" + partij + ") aan de minister over de Amerikaanse aanval op Cuba. Wat vindt het kabinet daarvan?"] }))) }) } });
  Object.assign(c, { BUDGET: 9000, CAP: 40, interval: 60, force: true, model: "@cf/google/gemma-4-26b-a4b-it", since: 0, vidN: 0 });
  c.st.neurons = 0;
  await voorafArtikels(c);
  await budget(c);
  await items(c);
  assert.equal(c.shown.length, 2);
  const nieuwskaart = c.shown.find((k: any) => k.c[0].href === nieuws.href);
  assert.equal(c.sumOf(nieuwskaart)?.officieelGeverifieerd, normLink(afmBericht.href));
  assert.equal(c.st.links[normLink(nieuws.href)], nieuwskaart.key);
  assert.equal(c.st.links[normLink(afmBericht.href)], undefined);
  const standpunt = c.shown.find((k: any) => primairVan(k.c[0].href)?.partij);
  const som = c.sumOf(standpunt)!;
  assert.ok(som.kop.startsWith(partij + ": "));
  assert.ok(som.ai.startsWith("Volgens de " + partij + ": "));
  assert.equal(c.st.primairDag["tweedekamer:" + partij].length, 1);
  // zonder gecontroleerde samenvatting geen kaart, ook geen terugval
  c.sumOf = () => null;
  c.controleUitval = new Set(c.clusters.map((k: any) => k.key));
  await items(c);
  assert.ok(c.shown.every((k: any) => !primairVan(k.c[0].href)?.partij));
});

await t("Bronnen-paneel: nieuwe bronnen en standpunten, ook met oude voorkeuren", () => {
  const cat = JSON.parse(readFileSync("public/bronnen.json", "utf8"));
  const items: any[] = [
    { cat: "nl", bronnen: [{ site: "Standpunt van de SP", href: DOC_URL() }] },
    { cat: "nl", bronnen: [{ site: "AFM", href: afmBericht.href }] },
    { cat: "nl", bronnen: [{ site: "Rechtspraak.nl", href: "https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:HR:2026:1" }] },
  ];
  const { index } = buildSources(cat, { items } as any);
  assert.deepEqual(items.map((i) => sourceKey(index, "nl", i.bronnen[0].site, i.bronnen[0].href)), ["nl|tweedekamer", "nl|afm", "nl|rechtspraaknl"]);
  const uit = new Set(["nl|nu", "nl|tweedekamer"]);
  assert.equal(filterArtikelBronnen(items[0], index, uit), null);
  assert.ok(filterArtikelBronnen(items[1], index, uit));
});

await t("brug: twee officiële stukken komen ook via later nieuws niet op één kaart", () => {
  const kand = (href: string, site: string, titel: string, uur: number) => ({ cat: "nl", site, href, t: titel, s: titel, d: nu - uur * 3600e3 });
  const motie = (nr: number, partij: string, titel: string, uur: number) => kand(`https://www.tweedekamer.nl/kamerstukken/detail?id=${nr}&partij=${partij}`, "Standpunt van de " + partij, titel, uur);
  const gevallen = [
    [motie(1, "SP", "Motie over hogere huurtoeslag voor gezinnen", 3), motie(2, "VVD", "Motie over hogere huurtoeslag voor gezinnen", 2), kand(nieuws.href, "NOS", "Kamer stemt over hogere huurtoeslag voor gezinnen", 1)],
    [kand(afmBericht.href, "AFM", "Boete voor Voorbeeldbank om klantgegevens", 3), kand("https://www.autoriteitpersoonsgegevens.nl/actueel/voorbeeld", "Autoriteit Persoonsgegevens", "Boete voor Voorbeeldbank om klantgegevens", 2), kand(nieuws.href, "NOS", "Voorbeeldbank krijgt boete om klantgegevens", 1)],
  ];
  for (const g of gevallen) {
    const uit = cluster(g);
    assert.equal(uit.length, 2);
    assert.ok(uit.every((k) => k.c.filter((x) => primairVan(x.href)).length <= 1));
  }
});

await t("Keijzer en Groep Keijzer zijn één fractie", () => {
  const doc = (nr: number, fractie: string) => ({ Id: `00000000-0000-0000-0000-00000000000${nr}`, DocumentNummer: "2026D" + nr, Soort: "Motie", Onderwerp: "Motie " + nr, Datum: "2026-12-29T00:00:00+01:00", DocumentActor: [{ Relatie: "Eerste ondertekenaar", ActorNaam: "A", ActorFractie: fractie }] });
  const es = parseFeed(JSON.stringify({ value: [doc(1, "Keijzer"), doc(2, "Groep Keijzer"), doc(3, "Keijzer"), doc(4, "Groep Keijzer"), doc(5, "Keijzer")] }), TK_API);
  assert.equal(es.length, 4, "één maximum voor beide varianten");
  for (const e of es) {
    assert.equal(primairVan(e.l)!.partij, "Groep Keijzer");
    assert.equal(primairVan(e.l)!.volgens, "Groep Keijzer");
    assert.ok(e.s.includes("(Groep Keijzer)"));
  }
});

await t("gemengd cluster: regels van de officiële bron gelden, zonder het nieuws toe te schrijven", () => {
  const url = "https://www.afm.nl/nl-nl/sector/actueel/2026/dec/waarschuwing";
  const som = { kop: "Aanbieder zonder vergunning", ai: "Een aanbieder heeft geen vergunning.", samenvatting: "Klanten lopen risico.", punten: [] };
  const uit: any = pasRegelsToe(som, url, "", ["Maak geen geld over."], "AFM waarschuwt voor aanbieder", true);
  assert.equal(uit.ai, som.ai);
  assert.deepEqual(uit.aanvulling, ["Maak geen geld over."]);
  assert.equal(pasRegelsToe(som, url, "", [], "AFM waarschuwt voor aanbieder", true), null);
});

await t("dagontdubbeling: standpunt levert alleen de bronlink, aanvulling blijft", () => {
  const basis = { kop: "AFM legt Baran Audit dwangsom op", ai: "De AFM legt Baran Audit een dwangsom op.", t: nu, cat: "nl" };
  const nws = { ...basis, samenvatting: "Het kantoor moet tekortkomingen herstellen.", bronnen: [{ site: "NOS", href: nieuws.href }] };
  const partij = { ...basis, samenvatting: "Het kantoor moet tekortkomingen herstellen, vindt de SP, en snel ook.", punten: ["SP wil actie"], bronnen: [{ site: "Standpunt van de SP", href: DOC_URL() }] };
  const [k, ...rest] = ontdubbelDag([nws, partij] as any) as any[];
  assert.equal(rest.length, 0);
  assert.equal(k.samenvatting, nws.samenvatting);
  assert.equal(k.punten, undefined);
  assert.equal(k.bronnen.length, 2);
  const [a] = ontdubbelDag([nws, { ...nws, aanvulling: ["Advies."], bronnen: [{ site: "AFM", href: afmBericht.href }] }] as any) as any[];
  assert.deepEqual(a.aanvulling, ["Advies."]);
});

await t("gemengd cluster: de rubriek van het nieuws geldt, ook als het officiële stuk ouder is", () => {
  for (const cat of ["haarlem", "tech"]) {
    const [k, ...rest] = cluster([{ ...afmBericht }, { ...nieuws, cat }]);
    assert.equal(rest.length, 0);
    assert.equal(k.cat, cat);
  }
});

await t("Worker: behoud alleen onafhankelijke nieuwstekst als de AFM-bron wegvalt", async () => {
  const url = "https://www.afm.nl/nl-nl/sector/actueel/2026/dec/waarschuwing-baran";
  const afm = { ...afmBericht, href: url, t: "AFM waarschuwt: Baran Audit krijgt dwangsom" };
  const bronTekst = { kop: "Toezichthouder straft accountantskantoor", ai: "Baran Audit krijgt een dwangsom van de toezichthouder.", samenvatting: "Het kantoor moet ernstige tekortkomingen in zijn werk herstellen.", punten: [] as string[] };
  const draai = async (art: Record<string, string[]>, afhankelijk = false, nieuwMerk = false) => {
    const [k] = cluster([{ ...afm }, { ...nieuws }]);
    assert.equal(k.c.length, 2);
    const rss = { [tekstHash(normLink(nieuws.href))]: bronTekstKern(nieuws.t + "\n" + nieuws.s) };
    if (afhankelijk) rss[tekstHash(normLink(url))] = bronTekstKern(afm.t + "\n" + afm.s);
    const som = { ...bronTekst, at: nu, bronVersie: { rss, art: {} }, geverifieerd: verificatieMerk(bronTekst),
      ...(nieuwMerk ? { officieelGeverifieerd: normLink(url) } : {}) };
    const env = {
      NIEUWS: { get: async () => null },
      FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([{ url, ok: true, json: [] }]) }) },
    };
    const c: any = { clusters: [k], U: "2026-12-29", env, now: nu, tel: {}, runner: {}, st: { sums: { [k.key]: som }, links: { [normLink(nieuws.href)]: k.key }, hashes: {}, llm: {}, art, artAt: Object.fromEntries(Object.keys(art).map((l) => [l, nu])) } };
    await samenvattingen(c);
    await voorafArtikels(c);
    await items(c);
    if (afhankelijk) {
      assert.equal(c.sumOf(k), null);
      assert.deepEqual(c.shown[0].c.map((x: any) => x.site), ["NOS"]);
      return [];
    }
    assert.equal(c.shown.length, 1);
    assert.equal(c.sumOf(c.shown[0])?.samenvatting, bronTekst.samenvatting);
    assert.equal(c.sumOf(c.shown[0])?.aanvulling, undefined);
    return c.shown[0].c.map((x: any) => x.site);
  };
  assert.deepEqual(await draai({}), ["NOS"]);
  assert.deepEqual(await draai({ [normLink(url)]: ["Maak geen geld over en doe aangifte."] }), ["NOS", "AFM"]);
  assert.deepEqual(await draai({ [normLink(url)]: ["Maak geen geld over. Alle rechten voorbehouden."] }), ["NOS"]);
  assert.deepEqual(await draai({}, true), []);
  assert.deepEqual(await draai({}, true, true), []);
});

await t("Worker: een gecachet Kamerstandpunt levert geen nieuwstekst", async () => {
  const partij = { ...nieuws, href: DOC_URL(), site: "Standpunt van de SP", d: nieuws.d - 1000 };
  const [k, ...rest] = cluster([partij, nieuws]);
  assert.equal(rest.length, 0);
  assert.equal(k.c[0].href, nieuws.href);
  const tekst = { kop: "SP wil strengere eisen voor accountantskantoren", ai: "De SP wil het toezicht op accountants verder aanscherpen.", samenvatting: "De fractie vraagt het kabinet om strengere eisen te stellen aan accountantskantoren.", punten: [] };
  const link = normLink(partij.href);
  const som = { ...tekst, at: nu, geverifieerd: verificatieMerk(tekst), bronVersie: { rss: { [tekstHash(link)]: bronTekstKern(partij.t + "\n" + partij.s) }, art: {} } };
  const c: any = { clusters: [k], U: "2026-12-29", env: { NIEUWS: { get: async () => null } }, now: nu, tel: {}, runner: {}, st: { sums: { [link]: som }, links: { [link]: link }, hashes: {}, llm: {} } };
  await samenvattingen(c);
  assert.equal(c.sumOf(k), null);
  assert.deepEqual(c.todo, [k]);
  await items(c);
  assert.equal(c.shown.length, 0);
});

await t("feitencontrole van #1615-bronnen keurt weggelaten financiële en juridische voorwaarden af", async () => {
  const tekst = { kop: "AFM stelt toetsrente voor hypotheken vast", ai: "De AFM stelt de toetsrente voor hypotheken vast op 5 procent.", samenvatting: "Met de toetsrente berekenen geldverstrekkers hoeveel klanten kunnen lenen.", punten: [] };
  const artikel = "De AFM stelt de toetsrente voor hypotheken vast op 5 procent. Deze toetsrente geldt bij een rentevastperiode van minder dan tien jaar. Met de toetsrente berekenen geldverstrekkers hoeveel klanten kunnen lenen.";
  for (const [url, verwacht] of [[afmBericht.href, true], [DOC_URL(), true], ["https://autoriteitpersoonsgegevens.nl/actueel/voorbeeld", true], ["https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:HR:2026:1", true], [nieuws.href, false]] as const) {
    let controles = 0;
    const ai = { run: async (_m: string, o: any) => {
      const prompt = o.messages[1].content as string;
      if (!prompt.startsWith("Controleer")) return { response: JSON.stringify({ items: [{ id: 1, ...tekst }] }) };
      controles++;
      const [paar] = JSON.parse(prompt.split("Te controleren:\n")[1]);
      assert.equal(typeof paar.extraControle === "string", verwacht);
      if (verwacht) {
        assert.match(paar.extraControle, /Keur AF.*essentiële voorwaarde.*minder dan tien jaar/);
        assert.match(paar.brontekst, /rentevastperiode van minder dan tien jaar/);
      }
      const ok = !paar.extraControle || JSON.stringify(paar.samenvatting).includes("minder dan tien jaar");
      return { response: JSON.stringify({ items: [{ id: 1, ok, reden: "Rentevastperiode ontbreekt" }] }) };
    } };
    const afgekeurd = new Set<number>();
    const sommen = await summarizeMetVerificatie(ai as any, "m", [{ id: 1, cat: "nl", bronnen: ["Bron"], titels: [tekst.kop], tekst: artikel, url, artikel: [artikel] }], { neurons: 0, calls: 0, fails: 0 } as Usage, { afgekeurd });
    assert.equal(controles, verwacht ? 2 : 1);
    assert.equal(afgekeurd.has(1), verwacht);
    assert.equal(sommen.has(1), !verwacht);
  }
});

await t("dagontdubbeling: standpuntlinks volgen één per uitgever en hooguit zes links", () => {
  const basis = { kop: "AFM legt Baran Audit dwangsom op", ai: "De AFM legt Baran Audit een dwangsom op.", samenvatting: "Het kantoor moet tekortkomingen herstellen.", t: nu, cat: "nl" };
  const partij = (site: string, nr: number) => ({ ...basis, bronnen: [{ site, href: "https://www.tweedekamer.nl/kamerstukken/detail?id=" + nr + "&partij=x" }] });
  const nws = (aantal: number) => ({ ...basis, bronnen: Array.from({ length: aantal }, (_, i) => ({ site: "Bron " + i, href: "https://a.nl/" + i })) });
  const dubbel: any = voegDagSamen([nws(1), partij("Standpunt van de SP", 1), partij("Standpunt van de SP", 2)] as any);
  assert.equal(dubbel.bronnen.length, 2);
  const vol: any = voegDagSamen([nws(5), partij("Standpunt van de SP", 1), partij("Standpunt van de VVD", 2)] as any);
  assert.equal(vol.bronnen.length, 6);
  const eerste = nws(4), tweede = { ...nws(4), bronnen: [
    { site: "Bron 0", href: "https://a.nl/ander" },
    ...nws(3).bronnen.map((b) => ({ site: b.site + " elders", href: b.href + "/elders" })),
  ] };
  const nieuwskaarten = [eerste, tweede];
  assert.equal(voegDagSamen(nieuwskaarten).bronnen.length, 8);
  const samen = voegDagSamen([...nieuwskaarten, partij("Standpunt van de SP", 1)]);
  assert.deepEqual(samen.bronnen, [...eerste.bronnen, ...tweede.bronnen.slice(1, 3)]);
});

await t("documenttekst: te grote download of uitpakking levert niets", async () => {
  const rs = documentBron("https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:HR:2026:1");
  assert.ok(rs);
  assert.deepEqual(await rs.lees(new Response(fixture("uitspraak.xml") + " ".repeat(2_000_001))), []);
  // kleine zip die groter uitpakt dan hij opgeeft
  const naam = "word/document.xml";
  const xml = "<w:p><w:t>" + "a".repeat(3_000_000) + "</w:t></w:p>";
  const data = new Uint8Array(await new Response(new Blob([xml]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const cd = 30 + naam.length + data.length, eind = cd + 46 + naam.length;
  const zip = Buffer.alloc(eind + 22);
  zip.writeUInt16LE(naam.length, 26);
  zip.write(naam, 30);
  zip.set(data, 30 + naam.length);
  zip.writeUInt16LE(8, cd + 10);
  zip.writeUInt32LE(data.length, cd + 20);
  zip.writeUInt32LE(10, cd + 24);
  zip.writeUInt16LE(naam.length, cd + 28);
  zip.write(naam, cd + 46);
  zip.writeUInt32LE(0x06054b50, eind);
  zip.writeUInt16LE(1, eind + 10);
  zip.writeUInt32LE(cd, eind + 16);
  assert.deepEqual(await docxTekst(new Uint8Array(zip).buffer), []);
});

console.log(n + " tests geslaagd");
