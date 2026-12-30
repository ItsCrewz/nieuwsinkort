import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRAND_AI, BRAND_SAMENVATTING } from "../../src/correcties";
import { feitVelden, gewisseldeNaam, voorwaardeFout } from "../../src/feitcontrole";
import { meetOpname } from "../../src/feitmeting";
import { veiligGepubliceerdItem, veiligePublicatie } from "../../src/publicatie-verificatie";
import { dagdata, merge, metHoofdselectie } from "../../src/dagdata";
import { berichtHtml } from "../../src/berichthtml";
import { ams } from "../../src/tijd";
import { budget, items, samenvattingen } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { summarizeMetVerificatie, type In, type Sum, type Usage } from "../../worker/src/ai";
import { controleerSom, telefoonnummerFout } from "../../worker/src/somcheck";
import { bronTekstKern, isGeverifieerd, leesVerificatie, tekstHash, verificatieMerk } from "../../worker/src/verificatie";
import { normLink } from "../../src/linknorm";
import { parseFeed } from "../../worker/src/parse";

const brandweer = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8")).item;
const medisch = "Het geneesmiddel kan ernstige longinfecties voorkomen, maar is alleen voor volwassenen. De onderzoekers volgen deelnemers twee jaar.";
const geld = "De subsidie bedraagt vanaf 1 januari 2027 500 euro, alleen voor huurders. De gemeente behandelt alle aanvragen digitaal.";
const wet = "Het kabinet wil een verbod op dieselauto’s invoeren. Het wetsvoorstel voor het verbod op dieselauto’s ligt bij de Tweede Kamer.";
const ontkenning = "De Inspectie heeft geen ernstige tekortkomingen gevonden bij de controle. Zij controleerde vorige maand drie gebouwen.";
const toeschrijving = "Volgens het KNMI neemt de kans op zware windstoten langs de kust toe. Het weerinstituut werkt de verwachting vanavond bij.";
const naamBron = "De raad benoemt wethouder Anna Jansen voor een tweede termijn. Zij beheert de portefeuille wonen.";
const afmFeed = "https://www.afm.nl/nl-nl/sector/actueel";
const afmBron = parseFeed(readFileSync("tests/fixtures/1615/afm.xml", "utf8"), afmFeed)
  .find((r) => r.l.includes("/sb-toetsrente-hypotheken"))!.s;
const paren = [
  ["spoed", BRAND_AI + " " + BRAND_SAMENVATTING, BRAND_AI, brandweer.ai, "spoedvoorwaarde"],
  ["medische onzekerheid", medisch, "Het geneesmiddel kan ernstige longinfecties voorkomen, alleen voor volwassenen.", "Het geneesmiddel voorkomt ernstige longinfecties, alleen voor volwassenen.", "medische onzekerheid"],
  ["medische doelgroep", medisch, "Alleen voor volwassenen kan het geneesmiddel ernstige longinfecties voorkomen.", "Het geneesmiddel kan ernstige longinfecties voorkomen.", "medische doelgroep"],
  ["ingangsdatum", geld, "Vanaf 1 januari 2027 bedraagt de subsidie 500 euro, alleen voor huurders.", "De subsidie voor huurders bedraagt 500 euro.", "geldigheidsvoorwaarde"],
  ["geldige doelgroep", geld, "Vanaf 1 januari 2027 bedraagt de subsidie 500 euro, alleen voor huurders.", "Vanaf 1 januari 2027 bedraagt de subsidie 500 euro.", "geldigheidsvoorwaarde"],
  ["einddatum", "De vergoeding bedraagt 250 euro tot en met 30 juni 2027.", "Tot en met 30 juni 2027 bedraagt de vergoeding 250 euro.", "De vergoeding bedraagt 250 euro tot en met 30 juni.", "geldigheidsvoorwaarde"],
  ["rentevastperiode uit AFM-feed", afmBron, "De toetsrente blijft 5 procent bij rentevaste periodes korter dan tien jaar.", "De toetsrente voor hypotheken is 5 procent.", "geldigheidsvoorwaarde"],
  ["wetsvoorstel", wet, "Het kabinet wil een verbod op dieselauto’s invoeren.", "Het verbod op dieselauto’s geldt.", "wetsstatus"],
  ["ontkenning", ontkenning, "De Inspectie heeft geen ernstige tekortkomingen gevonden bij de controle.", "De Inspectie heeft ernstige tekortkomingen gevonden bij de controle.", "ontkenning"],
  ["toeschrijving", toeschrijving, "Volgens het KNMI neemt de kans op zware windstoten langs de kust toe.", "Volgens de politie neemt de kans op zware windstoten langs de kust toe.", "toeschrijving"],
] as const;
for (const [label, bron, goed, fout, reden] of paren) {
  for (const veld of ["kop", "ai", "samenvatting", "punten"] as const) {
    const maak = (tekst: string) => veld === "punten" ? { punten: [tekst] } : { [veld]: tekst };
    assert.equal(voorwaardeFout(maak(goed), bron), null, label + ": goed " + veld);
    assert.equal(voorwaardeFout(maak(fout), bron), reden, label + ": fout " + veld);
  }
}
assert.equal(voorwaardeFout({ kop: "Bel niet 112 bij acuut gevaar" }, BRAND_AI), "spoedvoorwaarde");
assert.equal(voorwaardeFout({ kop: "Het wetsvoorstel voor het verbod op dieselauto’s is aangenomen" }, wet), "wetsstatus");
assert.equal(voorwaardeFout({ kop: "Het verbod op dieselauto’s geldt" }, "Het wetsvoorstel voor het verbod op dieselauto’s is aangenomen."), "wetsstatus");
assert.equal(gewisseldeNaam({ kop: "Anna Jansen wordt wethouder" }, naamBron), false);
assert.equal(gewisseldeNaam({ kop: "Eva Jansen wordt wethouder" }, naamBron), true);
assert.equal(telefoonnummerFout({ ...brandweer, ai: BRAND_AI, samenvatting: BRAND_SAMENVATTING }, BRAND_AI + " " + BRAND_SAMENVATTING), false);
const geldSom = {
  kop: "Gemeente opent aanvraagloket voor subsidie",
  ai: "Vanaf 1 januari 2027 bedraagt de subsidie 500 euro, alleen voor huurders.",
  samenvatting: "De gemeente behandelt alle aanvragen digitaal. Huurders kunnen het aanvraagformulier online invullen.",
  punten: ["De regeling is aangekondigd door de gemeente."],
} satisfies Sum;
assert.ok(controleerSom(geldSom, geld).ok);
const verkeerdBedrag = controleerSom({ ...geldSom, ai: geldSom.ai.replace("500", "550") }, geld);
assert.deepEqual(verkeerdBedrag, { ok: false, reden: "verzonnen cijfer vs bron" });
assert.deepEqual(controleerSom({ ...geldSom, ai: paren[3][3] }, geld), { ok: false, reden: "geldigheidsvoorwaarde" });
const somNaam = { ...geldSom, kop: "De raad benoemt Anna Jansen tot wethouder",
  ai: "De wethouder krijgt een tweede termijn van de gemeenteraad.",
  samenvatting: "Anna Jansen beheert tijdens haar benoeming de portefeuille wonen.", punten: [] };
assert.ok(controleerSom(somNaam, naamBron).ok);
assert.deepEqual(controleerSom({ ...somNaam, kop: somNaam.kop.replace("Anna", "Eva") }, naamBron), { ok: false, reden: "gewisselde naam vs bron" });
console.log("✓ 10 voorwaardenparen in 4 velden, plus naam, bedrag en alarmnummers");

const bestaande = JSON.parse(readFileSync("tests/fixtures/sommen-goed.json", "utf8")) as (Sum & { titels: string[] })[];
const extraAfgekeurd = bestaande.filter((s) => voorwaardeFout(s, s.titels.join("\n")) || gewisseldeNaam(s, s.titels.join("\n")));
assert.deepEqual(extraAfgekeurd.map((s) => s.kop), []);
assert.equal(bestaande.filter((s) => controleerSom(s).ok).length, bestaande.length);
console.log(`✓ 0 van ${bestaande.length} bestaande goede sommen extra afgekeurd (beschikbaar bronbewijs: feedtitels)`);

const FIX = '<html><head><title>Leeg</title><script type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>';
const nu = Date.parse("2026-12-30T12:00:00+01:00"), dag = ams(nu).iso;
const href = "https://voorbeeld.nl/nieuws/subsidie";
const b = { site: "Voorbeeld", href };
const pub = { ...geldSom, id: "subsidie", cat: "nl", geverifieerd: true, t: nu - 120_000, bronnen: [b] };
const lang = "De gemeente maakt via het digitale aanvraagloket bekend dat mensen een vergoeding van 500 euro kunnen aanvragen voor energiebesparende maatregelen, alleen voor huurders met een laag inkomen.";
const omschrijving = (html: string) => /<meta name="description" content="([^"]*)"/.exec(html)?.[1];
assert.equal(omschrijving(berichtHtml(FIX, { ...pub, ai: lang, samenvatting: geldSom.ai }, dag)), geldSom.ai);
assert.equal(omschrijving(berichtHtml(FIX, pub, dag)), geldSom.ai);
const samengesteld = { ...pub, ai: paren[3][3], bronnen: [{ ...b, ft: "De subsidie voor huurders", fd: geld }] };
const uit = veiligePublicatie({ items: [samengesteld], hoofdselectie: { items: [{ ...samengesteld, bronnen: [b] }] } });
assert.equal(uit.hoofdselectie.items.length, 0);
assert.deepEqual(feitVelden(uit.items[0]), ["De subsidie voor huurders", "Lees bij Voorbeeld"]);
assert.equal(omschrijving(berichtHtml(FIX, uit.items[0], dag)), "Het nieuws van vandaag in het kort.");
assert.doesNotMatch(berichtHtml(FIX, uit.items[0], dag), /500 euro|aanvragen digitaal|aangekondigd door/);
const link = veiligGepubliceerdItem({ ...pub, alleenLink: true, geverifieerd: false });
assert.deepEqual(feitVelden(link), ["Lees bij Voorbeeld", "Lees bij Voorbeeld"]);
assert.equal(omschrijving(berichtHtml(FIX, link, dag)), "Het nieuws van vandaag in het kort.");

const vorigeNu = Date.now;
Date.now = () => nu;
try {
  const respons = await dagdata({
    request: new Request("https://nieuwsinkort.nl/data.json"),
    env: { ASSETS: { fetch: async () => Response.json({ items: [] }) },
      NIEUWS: { get: async () => `${dag}\nW/"${"a".repeat(40)}" klaar=${nu + 60000} v=3 rubriek=3\n${JSON.stringify({
        items: [samengesteld], hoofdselectie: { items: [samengesteld] }, gegenereerd: new Date(nu).toISOString(),
      })}` } },
  });
  const body = await respons.json() as typeof uit;
  assert.equal(body.hoofdselectie.items.length, 0, "oude kant-en-klare selectie wordt opnieuw gecontroleerd");
  assert.doesNotMatch(JSON.stringify(body), /500 euro|aanvragen digitaal|aangekondigd door/);
} finally { Date.now = vorigeNu; }

const usage = (): Usage => ({ calls: 0, fails: 0, neurons: 0, inTok: 0, outTok: 0 });
const invoer: In[] = [{ id: 1, cat: "nl", bronnen: [b.site], titels: [], tekst: geld + " Huurders kunnen het aanvraagformulier online invullen." }];
const voorbeeldSom: Pick<Sum, "kop" | "ai" | "samenvatting" | "punten"> = { ...geldSom, punten: [] };
const uitvoer = (s: object) => ({ response: JSON.stringify({ items: [{ id: 1, ...s }] }), usage: { prompt_tokens: 80, completion_tokens: 40 } });
assert.equal(leesVerificatie('{"items":[{"id":1,"ok":false},{"id":1,"ok":true}]}', [1]), null);
for (const modus of ["goed", "oude cache", "afgekapt", "storing", "budgetstop", "ontbrekende controle"] as const) {
  let generatie = 0, verificaties = 0;
  const u = usage(), uitval = new Set<number>();
  const ai = { run: async (_model: string, a: { messages: { content: string }[] }) => {
    const prompt = a.messages[1].content;
    if (!prompt.includes("Te controleren:")) {
      generatie++;
      assert.match(prompt, /essentiële voorwaarden/);
      if (modus === "budgetstop") u.magCloudflare = () => false;
      return uitvoer(voorbeeldSom);
    }
    verificaties++;
    assert.match(prompt, /kop, kern, samenvatting en ieder punt afzonderlijk/);
    assert.match(prompt, /ingangs- of einddatum/);
    assert.match(prompt, /wetsvoorstel/);
    if (modus === "storing") throw new Error("verificatie tijdelijk onbeschikbaar");
    if (modus === "afgekapt") return { ...uitvoer({ ok: true }), finish_reason: "length" };
    if (modus === "ontbrekende controle") return { response: '{"items":[{"id":2,"ok":true}]}' };
    return uitvoer({ ok: true });
  } };
  const bestaand = modus === "oude cache" ? new Map([[1, voorbeeldSom]]) : undefined;
  const resultaat = await summarizeMetVerificatie(ai as unknown as Ai, "testmodel", invoer, u, { bestaand, controleUitval: uitval });
  const goed = modus === "goed" || modus === "oude cache";
  assert.equal(resultaat.size, Number(goed), modus);
  assert.equal(uitval.has(1), !goed, modus);
  assert.equal(generatie, modus === "oude cache" ? 0 : 1, modus);
  assert.equal(verificaties, modus === "budgetstop" ? 0 : 1, modus);
}
console.log("✓ 6 lokale AI-routes: alleen expliciet gecontroleerde tekst slaagt");

const oudeBron = "De subsidie is vanaf 1 januari 2027 beschikbaar voor huurders. De gemeente behandelt aanvragen digitaal.";
const nieuweBron = "De subsidie is vanaf 1 maart 2027 beschikbaar voor huurders. De gemeente behandelt aanvragen digitaal.";
const hoofd = { ...b, t: "Gemeente opent aanvraagloket voor subsidie", s: geld, d: pub.t };
const id = normLink(href), bronId = tekstHash(id);
const ts = new Date(nu).toISOString();
for (const modus of ["gewijzigde feed, budgetstop", "gewijzigd artikel, storing", "gewijzigde feed, goedgekeurd", "oude cache aangetast"] as const) {
  const cache = { ...voorbeeldSom, at: nu - 3600e3, geverifieerd: verificatieMerk(voorbeeldSom),
    bronVersie: { rss: { [bronId]: bronTekstKern(hoofd.t + "\n" + hoofd.s) }, art: {} as Record<string, string>, feed: {} as Record<string, string> } };
  const viaFeed = modus.startsWith("gewijzigde feed");
  if (viaFeed) cache.bronVersie.feed[bronId] = bronTekstKern(oudeBron);
  if (modus === "gewijzigd artikel, storing") cache.bronVersie.art[bronId] = bronTekstKern(oudeBron);
  if (modus === "oude cache aangetast") cache.punten = ["Dit afgebroken punt eindigt met een,"];
  const k = { key: id, cat: "nl", c: [{ ...hoofd, ...(viaFeed ? { feedTekst: nieuweBron } : {}) }] };
  let verificaties = 0;
  const actueleSom = { ...voorbeeldSom, ai: "Vanaf 1 maart 2027 is de subsidie beschikbaar voor huurders.",
    samenvatting: "De gemeente behandelt alle nieuwe aanvragen voor de regeling digitaal." };
  const c: any = {
    U: dag, A: { iso: dag }, BUDGET: 9000, CAP: 40, interval: 60, force: true, model: "testmodel", now: nu, since: nu - 3600e3,
    clusters: [k], buitenL: new Set(), tel: {}, runner: {}, opslag: { get: async () => ({}), put: async () => {} }, ytControles: 0,
    verwerkYt: () => {}, voegYtToe: () => {},
    st: { neurons: modus === "gewijzigde feed, budgetstop" ? 9000 : 0, links: { [id]: id }, sums: { [id]: cache },
      hashes: {}, art: modus === "gewijzigd artikel, storing" ? { [id]: [nieuweBron] } : {}, llm: {} },
    env: { NIEUWS: { get: async () => null }, AI: { run: async (_m: string, a: { messages: { content: string }[] }) => {
      const prompt = a.messages[1].content;
      if (prompt.includes("Te controleren:")) {
        verificaties++;
        const [paar] = JSON.parse(prompt.split("Te controleren:\n")[1]);
        assert.match(paar.brontekst, /1 maart/);
        assert.doesNotMatch(paar.brontekst, /1 januari/);
        if (modus === "gewijzigd artikel, storing") throw new Error("storing");
        return uitvoer({ ok: true });
      }
      return uitvoer(actueleSom);
    } } },
  };
  await samenvattingen(c);
  assert.equal(c.sumOf(k), null, modus);
  if (modus !== "oude cache aangetast") await budget(c);
  await items(c);
  await fotos(c);
  assert.equal(c.items.length, 1, modus);
  const vervangt = modus === "gewijzigde feed, goedgekeurd";
  assert.equal(c.items[0].geverifieerd === true, vervangt, modus);
  assert.equal(c.items[0].alleenLink === true, !vervangt, modus);
  if (modus.endsWith("storing")) assert.ok(verificaties >= 1 && verificaties <= 2, modus);
  else assert.equal(verificaties, vervangt ? 1 : 0, modus);
  if (vervangt) assert.ok(isGeverifieerd(c.st.sums[id]));
  const origineel = Date.now;
  Date.now = () => nu;
  try {
    const dagdata = metHoofdselectie(merge({ gegenereerd: new Date(nu - 60000).toISOString(), items: [pub] },
      { gegenereerd: ts, items: c.items }), nu);
    assert.equal(dagdata.items.length, 1, "geen dubbele kaart bij vervanging: " + modus);
    assert.equal(dagdata.hoofdselectie.items.length, Number(vervangt), modus);
    assert.ok(dagdata.hoofdselectie.items.every((i: { geverifieerd?: boolean; alleenLink?: boolean }) => i.geverifieerd === true && !i.alleenLink));
    const html = berichtHtml(FIX, dagdata.items[0], dag);
    assert.doesNotMatch(html, /500 euro|1 januari/);
    assert.equal(omschrijving(html), vervangt ? actueleSom.ai : "Het nieuws van vandaag in het kort.");
  } finally { Date.now = origineel; }
}
console.log("✓ 4 cache- en bronwijzigingsroutes leveren één kaart en gecontroleerde metadata");

const sectoren = [
  ["Alarmnummer 112 bij acuut gevaar", "Bel bij acuut gevaar 112."],
  ["Nieuw geneesmiddel voor volwassen patiënten", "Het geneesmiddel kan mogelijk helpen bij een infectie."],
  ["Subsidie voor huurders gaat in januari in", "Vanaf 1 januari 2027 bedraagt de subsidie 500 euro, alleen voor huurders."],
  ["Voorstel voor een nieuwe wet", "Het wetsvoorstel ligt bij de Tweede Kamer."],
  ["Gemeente opent een bibliotheek", "De bibliotheek krijgt een nieuwe leeszaal."],
];
const kaarten = sectoren.flatMap(([kop, ai], g) => Array.from({ length: g === 0 ? 2 : 12 }, (_, n) => ({
  ...pub, id: `kaart-${g}-${n}`, bronnen: [{ ...b, href: `${href}/${g}/${n}` }],
  kop, ai, samenvatting: `Elk bericht heeft een afzonderlijke toelichting met volgnummer ${g}-${n}.`,
})));
const kopie = { ...kaarten[0], id: "dubbel", bronnen: [{ ...b, href: kaarten[0].bronnen[0].href + "?utm_source=test" }] };
const snapshot = { items: [...kaarten, kopie], tegenvoorbeeld: null, hoofdselectie: { items: [pub] }, gegenereerd: ts };
const steekproef = meetOpname(snapshot);
assert.equal(steekproef.beschikbareUniekeSamenvattingen, kaarten.length);
assert.equal(steekproef.steekproef, 30);
assert.equal(steekproef.onbekend, 30);
assert.equal(steekproef.goed, 0);
assert.deepEqual(steekproef.verificatieSelectie, { totaal: 1, geldig: 1, percentage: 100 });
assert.equal(steekproef.perStratum.nood.gemeten, 2);
assert.ok(steekproef.perStratum.gezondheid.gemeten + steekproef.perStratum.geld.gemeten + steekproef.perStratum.wetgeving.gemeten > 18);
assert.deepEqual(meetOpname({ ...snapshot, items: [...snapshot.items].reverse() }), steekproef);
const bewijs = [pub.kop, pub.ai, pub.samenvatting, ...pub.punten].join("\n");
const mini = { ...snapshot, items: [pub] };
assert.equal(meetOpname(mini, { [href]: { tekst: bewijs, volledig: true } }).goed, 1);
assert.equal(meetOpname(mini, { [href]: { tekst: bewijs } }).onbekend, 1);
const meetfout = meetOpname({ ...mini, items: [samengesteld] }, { [href]: { tekst: geld, volledig: true } });
assert.equal(meetfout.kritiekeFouten, 1);
assert.equal(meetfout.voorwaardeOfClaimVersterkt, 1);
assert.equal(meetfout.doel, "niet gehaald");
assert.equal(meetOpname({ ...mini, hoofdselectie: [] }).verificatieSelectie.percentage, null);
console.log("✓ 30 unieke automatische controles, gestratificeerd en reproduceerbaar; onvoldoende bewijs telt als onbekend");
