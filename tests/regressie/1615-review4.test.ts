import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ontdubbelDag } from "../../src/dagontdubbel";
import { ontdubbelVerhalen } from "../../src/verhaaldubbel";
import { indexeerbaar } from "../../src/indexeerbaar";
import { berichtHtml } from "../../src/berichthtml";
import { normLink } from "../../src/linknorm";
import { parseFeed } from "../../worker/src/parse";
import { runArt } from "../../worker/src/ophalen";
import { MAX_OFFICIELE_TEKST, primaireArtikelTekst } from "../../worker/src/primair-regels";
import { budget, items, samenvattingen, voorafArtikels } from "../../worker/src/run-samenvatten";
import { haalPrimaireArtikelen } from "../../worker/src/primair-run";
import { uitspraakTekst } from "../../worker/src/tekstbron";
import { bronTekstKern, tekstHash, verificatieMerk } from "../../worker/src/verificatie";

const fixture = (naam: string) => readFileSync("tests/fixtures/1615/" + naam, "utf8");
const afmFeed = "https://www.afm.nl/nl-nl/sector/actueel";
const bericht = parseFeed(fixture("afm.xml"), afmFeed).find((b) => b.l.includes("sb-toetsrente-hypotheken"))!;
const now = Date.parse("2026-12-29T11:00:00Z");
const afm = { site: "AFM", href: bericht.l, t: bericht.t, s: bericht.s, d: now - 60_000 };
const nos = { ...afm, site: "NOS", href: "https://nos.nl/artikel/1", t: "Toetsrente hypotheken blijft in januari op 5 procent" };
const rtl = { ...afm, site: "RTL Nieuws", href: "https://www.rtl.nl/nieuws/economie/artikel/1" };
const oudArtikel = [bericht.s];
const link = (b: { href: string }) => normLink(b.href);
const bronId = (b: { href: string }) => tekstHash(link(b));
const som = { kop: "Toetsrente voor hypotheken blijft gelijk", ai: "De AFM houdt voor het eerste kwartaal van 2027 een toetsrente van 5 procent aan.",
  samenvatting: "De toetsrente geldt alleen voor hypotheken met een rentevastperiode korter dan tien jaar.", punten: [] };
const cache = (bron: typeof rtl) => ({ ...som, at: now - 3600e3, geverifieerd: verificatieMerk(som),
  bronVersie: { rss: { [bronId(bron)]: bronTekstKern(bron.t + "\n" + bron.s) }, art: {} as Record<string, string> } });
const cluster = (c: (typeof afm)[]) => ({ c, cat: "nl", key: link(c[0]), tok: new Set(), tokS: new Set(), leden: [] });
const context = (k: ReturnType<typeof cluster>) => ({
  clusters: [k], now, since: 0, A: { iso: "2026-12-29" }, U: "2026-12-29", tel: {}, runner: {},
  BUDGET: 9000, CAP: 40, interval: 60, force: true, model: "@cf/google/gemma-4-26b-a4b-it",
  env: { NIEUWS: { get: async () => null }, FETCHER: undefined as any, AI: undefined as any },
  st: { neurons: 0, links: {} as Record<string, string>, sums: {} as Record<string, ReturnType<typeof cache> & { officieelGeverifieerd?: string }>,
    hashes: {}, art: {} as Record<string, string[]>, llm: {} },
});
const fetcher = (haal: (url: string) => unknown | Promise<unknown>) => ({
  idFromName: (x: string) => x, get: () => ({ fetch: async (_: string, init: { body: string }) =>
    Response.json(await Promise.all(JSON.parse(init.body).jobs.map((j: { url: string }) => haal(j.url)))) }),
});

{
  // De eerste nieuwsbron biedt geen bruikbare cache. RTL draagt wel de volledige tekst.
  for (const eerste of ["ontbreekt", "afhankelijk", "verouderd", "vreemde-bron", "alias"]) {
    const k = cluster([nos, rtl, afm]), c: any = context(k);
    c.env.FETCHER = fetcher((url) => ({ url, ok: true, json: [] }));
    c.st.links[link(rtl)] = link(rtl);
    c.st.sums[link(rtl)] = cache(rtl);
    if (eerste !== "ontbreekt") {
      const kandidaat = cache(nos);
      if (eerste === "afhankelijk" || eerste === "alias") kandidaat.bronVersie.art[bronId(afm)] = bronTekstKern(bericht.s);
      if (eerste === "alias") c.st.links[link(rtl)] = link(nos);
      if (eerste === "verouderd") kandidaat.bronVersie.rss[bronId(nos)] = bronTekstKern("Een eerdere versie.");
      if (eerste === "vreemde-bron") kandidaat.bronVersie.art[tekstHash("elders.nl/artikel")] = bronTekstKern("Van een ander artikel.");
      c.st.links[link(nos)] = link(nos);
      c.st.sums[link(nos)] = kandidaat;
    }
    await samenvattingen(c);
    await voorafArtikels(c);
    await items(c);
    assert.deepEqual(k.c, [nos, rtl], eerste);
    assert.deepEqual(c.shown, [k], eerste);
    assert.equal(c.sumOf(k)?.samenvatting, som.samenvatting, eerste);
    assert.deepEqual(Object.keys(c.sumOf(k).bronVersie.rss), [bronId(rtl)], eerste);
  }
  console.log("✓ Bij een onbruikbare AFM-bron blijft de onafhankelijke cache van RTL beschikbaar");
}

{
  const k = cluster([nos, rtl, afm]), los = cluster([afm]), c: any = context(k);
  c.clusters.push(los);
  c.st.art[link(afm)] = oudArtikel;
  c.st.links = { [link(nos)]: link(nos), [link(rtl)]: link(rtl), [link(afm)]: link(afm) };
  c.st.sums = { [link(nos)]: { ...cache(nos), officieelGeverifieerd: link(afm) }, [link(rtl)]: cache(rtl),
    [link(afm)]: { ...cache(afm), officieelGeverifieerd: link(afm) }, oud: { ...cache(nos),
      bronVersie: { ...cache(nos).bronVersie, art: { [bronId(afm)]: bronTekstKern(bericht.s) } } } };
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<article><p>" + bericht.s + "</p><p>© Alle rechten <b>voorbehouden</b>.</p></article>", { headers: { "content-type": "text/html" } });
  try {
    c.env.FETCHER = fetcher((url) => runArt({ url, kind: "art" }, now));
    assert.equal((await runArt({ url: afm.href, kind: "art" }, now)).auteursrecht, true);
    await samenvattingen(c);
    await voorafArtikels(c);
    await items(c);
    assert.equal(c.st.art[link(afm)], undefined);
    assert.deepEqual(Object.keys(c.st.sums), [link(rtl)]);
    assert.deepEqual(c.shown, [k]);
    assert.deepEqual(k.c, [nos, rtl]);
    assert.equal(c.sumOf(k)?.samenvatting, som.samenvatting);
    delete c.st.sums[link(rtl)];
    await items(c);
    assert.deepEqual(c.shown, [k], "zonder onafhankelijke samenvatting blijft alleen de nieuwskoppeling over");
    assert.equal(c.sumOf(k), null);
  } finally { globalThis.fetch = fetch; }
  console.log("✓ Bij auteursrechtweigering vervallen de AFM-link en afhankelijke caches");
}

{
  const voorwaarde = "Wie de hypotheekrente tien jaar vastzet, valt buiten deze regeling.";
  const inleiding = "De AFM stelt voor hypotheken de toetsrente op 5 procent vast voor het eerste kwartaal van 2027.";
  const al = Array.from({ length: 60 }, (_, i) => `Toelichting ${i + 1}. De toezichthouder licht de achtergrond van de publicatie toe.`);
  const html = "<article>" + [inleiding, ...al, voorwaarde].map((p) => "<p>" + p + "</p>").join("") + "</article>";
  const tekst = primaireArtikelTekst(html, afm.href);
  const tweedeBepaling = "De rente bij een langere looptijd wordt afzonderlijk vastgesteld.";
  const metLijst = primaireArtikelTekst(html.replace("</article>",
    `<h2>Uitzonderingen</h2><ul><li>De bepaling begint in januari.</li><li>${tweedeBepaling}</li></ul></article>`), afm.href);
  assert.ok(metLijst.includes(tweedeBepaling));
  assert.deepEqual(tekst, [inleiding, ...al, voorwaarde]);
  assert.ok(tekst.join("\n").length > 3500 && tekst.join("\n").length <= MAX_OFFICIELE_TEKST);
  const onvolledig = primaireArtikelTekst(html.replace("</article>", al.map((r) => "<p>Uitzondering: " + r + "</p>").join("") + "</article>"), afm.href);
  assert.deepEqual(onvolledig, []);
  const xml = fixture("uitspraak.xml").replace("</inhoudsindicatie>", al.map((p) => "<para>" + p + "</para>").join("") + "</inhoudsindicatie>");
  const uitspraak = uitspraakTekst(xml);
  assert.deepEqual(uitspraak, [], "afgebroken beslissing wordt geweigerd");

  const k = cluster([{ ...afm, s: inleiding }]), c: any = context(k);
  c.env.FETCHER = fetcher((url) => ({ url, ok: true, json: tekst }));
  let controles = 0;
  c.env.AI = { run: async (_model: string, aanvraag: any) => {
    const prompt = aanvraag.messages[1].content as string;
    if (prompt.startsWith("Controleer")) {
      controles++;
      const [paar] = JSON.parse(prompt.split("Te controleren:\n")[1]);
      assert.equal(paar.brontekst, tekst.join("\n"));
      assert.doesNotMatch(paar.samenvatting.samenvatting, /korter dan tien jaar/);
      return { response: JSON.stringify({ items: [{ id: 1, ok: false }] }) };
    }
    assert.equal(JSON.parse(prompt.split("Berichten:\n")[1].split("\nVolg per")[0])[0].tekst, tekst.join("\n"));
    return { response: JSON.stringify({ items: [{ id: 1, ...som, samenvatting: "De toetsrente wordt gebruikt om te bepalen hoeveel huishoudens kunnen lenen." }] }) };
  } };
  await samenvattingen(c);
  await voorafArtikels(c);
  await budget(c);
  assert.ok(controles > 0);
  assert.equal(c.sumOf(k), null);
  const c2: any = context(k);
  c2.env.FETCHER = fetcher((url) => ({ url, ok: true, json: onvolledig }));
  c2.env.AI = { run: async () => { controles++; return { response: "" }; } };
  const eerdereControles = controles;
  await samenvattingen(c2);
  await voorafArtikels(c2);
  await budget(c2);
  assert.equal(controles, eerdereControles, "onvolledige bron kost geen AI-aanroep");
  const volgende = cluster([{ ...afm, href: afm.href + "-vervolg", d: afm.d - 10_000 }]);
  const c3: any = context(k);
  c3.clusters = c3.todo = [k, volgende];
  c3.env.FETCHER = fetcher((url) => ({ url, ok: true, json: url === afm.href ? onvolledig : tekst }));
  await haalPrimaireArtikelen(c3);
  assert.deepEqual(c3.todo, [volgende]);
  console.log("✓ Late bepalingen uit lange artikelen en documenten blijven binnen het invoerplafond");
}

const kaart = (bronnen: { site: string; href: string }[], aanvulling?: string[]) => ({ ...som, bronnen, aanvulling, geverifieerd: true, cat: "nl" });
{
  const zes = Array.from({ length: 6 }, (_, i) => ({ site: "Redactie " + i, href: "https://nieuws.nl/" + i }));
  const [samen, ...over] = ontdubbelVerhalen([kaart(zes), kaart([afm], [bericht.s])]);
  assert.equal(over.length, 0);
  assert.deepEqual(samen.aanvulling, [bericht.s]);
  assert.deepEqual(samen.bronnen, [afm, ...zes.slice(0, 5)]);
  assert.equal(indexeerbaar(samen), false);
  assert.match(berichtHtml("<head></head><div id=\"root\"></div>", samen, "2026-12-29"), /name="robots" content="noindex"/);
  console.log("✓ De officiële tekstbron blijft binnen zes bronlinks en de gemengde kaart houdt noindex");
}

{
  const los = { ...kaart([afm]), t: now };
  const gemengd = { ...kaart([nos, { ...afm, href: afm.href.replace("www.", "") + "/?utm_source=feed#tekst" }]), kop: "Hypotheekregels van toezichthouder blijven van kracht", ai: "Woningkopers krijgen opnieuw met dezelfde norm te maken.", samenvatting: "De toezichthouder heeft het percentage voor het voorjaar bekendgemaakt.", t: now };
  const passes: ((kaarten: (typeof los)[]) => (typeof los)[])[] = [ontdubbelDag, ontdubbelVerhalen];
  for (const ontdubbel of passes) {
    const [samen, ...over] = ontdubbel([los, gemengd]);
    assert.equal(over.length, 0);
    assert.deepEqual(samen.bronnen?.map(link), [link(nos), link(afm)]);
    const ander = { ...los, bronnen: [{ ...afm, href: afm.href + "?id=ander" }] };
    assert.equal(ontdubbel([gemengd, ander]).length, 2);
  }
  console.log("✓ Dezelfde genormaliseerde AFM-link levert één kaart op en verschillende stukken blijven apart");
}
