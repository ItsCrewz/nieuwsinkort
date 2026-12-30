import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ontdubbelDag } from "../../src/dagontdubbel";
import { ontdubbelVerhalen } from "../../src/verhaaldubbel";
import { normLink } from "../../src/linknorm";
import { parseFeed } from "../../worker/src/parse";
import { runArt } from "../../worker/src/ophalen";
import { MAX_OFFICIELE_TEKST, primaireArtikelTekst } from "../../worker/src/primair-regels";
import { items, samenvattingen } from "../../worker/src/run-samenvatten";
import { officieleKaarten, ruimOudeOfficieleCaches, type OfficieleStand } from "../../worker/src/officieel-run";
import { uitspraakTekst } from "../../worker/src/tekstbron";
import { bronTekstKern, tekstHash, verificatieMerk } from "../../worker/src/verificatie";

const fixture = (naam: string) => readFileSync("tests/fixtures/1615/" + naam, "utf8");
const afmFeed = "https://www.afm.nl/nl-nl/sector/actueel";
const bericht = parseFeed(fixture("afm.xml"), afmFeed).find((b) => b.l.includes("sb-toetsrente-hypotheken"))!;
const now = Date.parse("2026-12-29T11:00:00Z");
const afm = { site: "AFM", href: bericht.l, t: bericht.t, s: bericht.s, d: now - 60_000 };
const nos = { ...afm, site: "NOS", href: "https://nos.nl/artikel/1", t: "Toetsrente hypotheken blijft in januari op 5 procent" };
const rtl = { ...afm, site: "RTL Nieuws", href: "https://www.rtl.nl/nieuws/economie/artikel/1" };
const link = (b: { href: string }) => normLink(b.href);
const bronId = (b: { href: string }) => tekstHash(link(b));
const som = { kop: "Toetsrente voor hypotheken blijft gelijk", ai: "De AFM houdt de toetsrente op 5 procent bij rentevaste periodes korter dan tien jaar.",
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
  for (const eerste of ["ontbreekt", "afhankelijk", "alias"]) {
    const k = cluster([nos, rtl]), c: any = context(k);
    c.st.links[link(afm)] = link(nos);
    c.env.FETCHER = fetcher((url) => ({ url, ok: true, json: [] }));
    c.st.links[link(rtl)] = link(rtl);
    c.st.sums[link(rtl)] = cache(rtl);
    if (eerste !== "ontbreekt") {
      const kandidaat = cache(nos);
      if (eerste === "afhankelijk" || eerste === "alias") kandidaat.bronVersie.art[bronId(afm)] = bronTekstKern(bericht.s);
      if (eerste === "alias") c.st.hashes = { oud: link(nos) };
      c.st.links[link(nos)] = link(nos);
      c.st.sums[link(nos)] = kandidaat;
    }
    ruimOudeOfficieleCaches(c.st);
    await samenvattingen(c);
    await items(c);
    assert.deepEqual(k.c, [nos, rtl], eerste);
    assert.deepEqual(c.shown, [k], eerste);
    assert.equal(c.sumOf(k)?.samenvatting, som.samenvatting, eerste);
    assert.ok(Object.keys(c.sumOf(k).bronVersie.rss).includes(bronId(rtl)), eerste);
    assert.ok(!(bronId(afm) in c.sumOf(k).bronVersie.art), eerste);
  }
  console.log("✓ Bij een onbruikbare AFM-bron blijft de onafhankelijke cache van RTL beschikbaar");
}

{
  const k = cluster([nos, rtl]), c: any = context(k);
  c.st.links = { [link(nos)]: link(nos), [link(rtl)]: link(rtl), [link(afm)]: link(afm) };
  c.st.sums = { [link(nos)]: { ...cache(nos), officieelGeverifieerd: link(afm) }, [link(rtl)]: cache(rtl),
    [link(afm)]: { ...cache(afm), officieelGeverifieerd: link(afm) }, oud: { ...cache(nos),
      bronVersie: { ...cache(nos).bronVersie, art: { [bronId(afm)]: bronTekstKern(bericht.s) } } } };
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<article><p>" + bericht.s + "</p><p>© Alle rechten <b>voorbehouden</b>.</p></article>", { headers: { "content-type": "text/html" } });
  try {
    c.env.FETCHER = fetcher((url) => runArt({ url, kind: "art" }, now));
    assert.equal((await runArt({ url: afm.href, kind: "art" }, now)).auteursrecht, true);
    ruimOudeOfficieleCaches(c.st);
    await samenvattingen(c);
    await items(c);
    assert.deepEqual(Object.keys(c.st.sums), [link(rtl)]);
    assert.deepEqual(c.shown, [k]);
    assert.deepEqual(k.c, [nos, rtl]);
    assert.equal(c.sumOf(k)?.samenvatting, som.samenvatting);
    delete c.st.sums[link(rtl)];
    await items(c);
    assert.deepEqual(c.shown, [], "zonder onafhankelijke samenvatting verschijnt geen kaart");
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
  const xml = fixture("uitspraak-volledig.xml").replace("</inhoudsindicatie>", al.map((p) => "<para>" + p + "</para>").join("") + "</inhoudsindicatie>");
  const uitspraak = uitspraakTekst(xml);
  assert.deepEqual(uitspraakTekst(xml.replace("</uitspraak>", "")), [], "afgebroken beslissing wordt geweigerd");
  assert.ok(uitspraak.length, "een lange volledige beslissing blijft intact");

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
  let stand: OfficieleStand | undefined;
  const opslag = { put: async (_: string, waarde: OfficieleStand) => { stand = waarde; } };
  const taak = { dag: "2026-12-29", utc: "2026-12-29", now, since: 0, model: c.model, ruimte: 175,
    kandidaten: k.c.map((b) => ({ ...b, cat: "nl" })) };
  await officieleKaarten(c.env, opslag as any, taak);
  assert.equal(controles, 1);
  assert.equal(Object.values(stand!.stukken).some((stuk) => stuk.kaart), false);
  c.env.FETCHER = fetcher((url) => ({ url, ok: true, json: onvolledig }));
  c.env.AI = { run: async () => { controles++; return { response: "" }; } };
  await officieleKaarten(c.env, opslag as any, taak);
  assert.equal(controles, 1, "onvolledige bron kost geen AI-aanroep");
  console.log("✓ Late bepalingen komen in de samenvatting en feitencontrole, of het hele stuk valt af");
}

{
  const zes = Array.from({ length: 6 }, (_, i) => ({ site: "Redactie " + i, href: "https://nieuws.nl/" + i }));
  const nieuws = { ...som, bronnen: zes, t: now };
  const los = { ...som, bronnen: [afm], t: now };
  const passes = [ontdubbelDag as (kaarten: any[]) => any[], ontdubbelVerhalen as (kaarten: any[]) => any[]];
  for (const ontdubbel of passes) {
    const kaarten = ontdubbel([nieuws, los]);
    assert.deepEqual(kaarten, [nieuws, los]);
  }
  console.log("✓ Zes nieuwslinks en een officiële bron behouden hun eigen kaarten");
}
