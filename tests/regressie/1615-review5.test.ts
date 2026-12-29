import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { merge, metHoofdselectie } from "../../src/dagdata";
import { ontdubbelDag, type DagKaart } from "../../src/dagontdubbel";
import { indexeerbaar } from "../../src/indexeerbaar";
import { normLink } from "../../src/linknorm";
import { ontdubbelVerhalen } from "../../src/verhaaldubbel";
import { verifieerDag } from "../../worker/src/dagverificatie";
import { runArt } from "../../worker/src/ophalen";
import { leesVerder } from "../../worker/src/run-uitleg";
import { kamerXmlTekst, uitspraakTekst } from "../../worker/src/tekstbron";

const nu = Date.now();
const xml = readFileSync("tests/fixtures/1615/kamervragen.xml", "utf8");
const id = "28cfa3e8-8726-46fc-a2f5-13fd2554e29a";
const publicatie = "0283cdad-2fa5-4083-8dec-c55fe4b0dceb";
const kamer = `https://www.tweedekamer.nl/kamerstukken/detail?id=2026D68913&partij=CDA&doc=${id}&xml=1`;
const afm = { site: "AFM", href: "https://www.afm.nl/nl-nl/sector/actueel/2026/dec/sb-toetsrente-hypotheken" };
const nos = { site: "NOS", href: "https://nos.nl/artikel/1" };
const gecontroleerd = {
  cat: "nl", t: nu - 60e3, geverifieerd: true, officieelGeverifieerd: normLink(afm.href),
  kop: "Toetsrente blijft vijf procent",
  ai: "De AFM houdt de toetsrente in januari gelijk.",
  samenvatting: "De regel geldt alleen voor hypotheken met een rentevastperiode korter dan tien jaar.",
  punten: ["De nieuwe toetsrente geldt vanaf januari."],
  aanvulling: ["Bij een hogere werkelijke rente geldt de werkelijke rente."],
  bronnen: [nos, afm], meer: "oude-uitleg",
};
const routine = {
  ...gecontroleerd, officieelGeverifieerd: undefined, bronnen: [nos], kop: "AFM verlengt hypotheekregels",
  ai: "Het percentage van de toetsrente verandert niet.",
  samenvatting: "Volgens de routine geldt het tarief bij alle hypotheken.",
  punten: ["De rentevaste periode maakt geen verschil."], aanvulling: ["Deze tekst komt uit de routine."],
};

{
  const oud = globalThis.fetch;
  const bezoeken: string[] = [];
  let xmlAntwoord = () => new Response(xml);
  let versies = [
    { Versienummer: 1, DocumentPublicatie: [{ DocumentType: "Xml", Id: id }] },
    { Versienummer: 2, DocumentPublicatie: [{ DocumentType: "Pdf", Id: id }, { DocumentType: "Xml", Id: publicatie }] },
  ];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    bezoeken.push(url.pathname + url.search);
    assert.equal(url.origin, "https://gegevensmagazijn.tweedekamer.nl");
    assert.equal(init?.redirect, "manual");
    return url.pathname.endsWith("/resource") ? xmlAntwoord() : Response.json({ DocumentVersie: versies });
  };
  try {
    const stuk = await runArt({ url: kamer, kind: "art" }, nu);
    assert.deepEqual(bezoeken, [
      `/OData/v4/2.0/Document(${id})?$expand=DocumentVersie($expand=DocumentPublicatie)`,
      `/OData/v4/2.0/DocumentPublicatie(${publicatie})/resource`,
    ]);
    assert.deepEqual(stuk.json, kamerXmlTekst(xml));
    assert.match(stuk.json.join("\n"), /Vraag 23\nWelke verantwoordelijkheid/);
    xmlAntwoord = () => new Response(xml.replace("</kamervragen>", ""));
    assert.deepEqual((await runArt({ url: kamer, kind: "art" }, nu)).json, []);
    xmlAntwoord = () => Response.redirect("https://www.tweedekamer.nl/kamerstukken/detail");
    await assert.rejects(runArt({ url: kamer, kind: "art" }, nu), /geblokkeerde redirect/);
    bezoeken.length = 0;
    versies = [versies[0], { Versienummer: 2, DocumentPublicatie: [] }];
    assert.deepEqual((await runArt({ url: kamer, kind: "art" }, nu)).json, []);
    assert.equal(bezoeken.length, 1, "geen oudere XML-versie ophalen");
  } finally { globalThis.fetch = oud; }
}

{
  const echt = readFileSync("tests/fixtures/1615/uitspraak-volledig.xml", "utf8");
  const genest = echt.replace("<title>Beslissing</title>", "<section><title>Beslissing</title></section>");
  const verwacht = uitspraakTekst(echt);
  assert.match(verwacht.join(" "), /verklaart het beroep gegrond/);
  assert.match(verwacht.join(" "), /veroordeelt de burgemeester tot betaling van € 2.802/);
  assert.deepEqual(uitspraakTekst(genest), verwacht);
  assert.deepEqual(uitspraakTekst(echt.replace('role="beslissing"', "")), []);
}

{
  const variant = { ...gecontroleerd, kop: "Regels woningfinanciering worden voortgezet", ai: "De norm voor woningkopers wijzigt niet.",
    bronnen: [{ ...afm, href: afm.href + "?utm_campaign=rss#inhoud" }] };
  const afwijkend = { ...variant, bronnen: [{ ...afm, href: afm.href + "-ander-kwartaal" }] };
  const passes: ((a: DagKaart[], routine?: ReadonlySet<DagKaart>) => DagKaart[] | Promise<DagKaart[]>)[] =
    [ontdubbelDag, ontdubbelVerhalen, (a) => verifieerDag(a)];
  for (const kies of passes) {
    assert.equal((await kies([gecontroleerd, variant])).length, 1);
    assert.equal((await kies([gecontroleerd, afwijkend])).length, 2);
    const [kaart] = await kies([routine, gecontroleerd], new Set([routine]));
    const verwacht = { ...gecontroleerd } as DagKaart;
    delete verwacht.meer;
    assert.deepEqual(kaart, verwacht);
  }
  const stat = { gegenereerd: new Date(nu - 600).toISOString(), items: [routine], filmpjes: [] };
  const uur = { ...stat, gegenereerd: new Date(nu).toISOString(), items: [gecontroleerd], meerKeys: [normLink(nos.href)] };
  const kaarten = merge(stat, uur).items;
  assert.equal(kaarten.length, 1);
  assert.equal(kaarten[0].kop, gecontroleerd.kop);
  assert.equal(kaarten[0].samenvatting, gecontroleerd.samenvatting);
  assert.equal(kaarten[0].meer, undefined);
  assert.equal(indexeerbaar(kaarten[0]), false);
  assert.equal(indexeerbaar({ ...gecontroleerd, bronnen: [afm] }), true);
  assert.equal(metHoofdselectie(uur, nu).items[0].meer, undefined);
  assert.equal(ontdubbelDag([
    { ...gecontroleerd, bronnen: [{ site: "Tweede Kamer", href: kamer }] },
    { ...variant, bronnen: [{ site: "Tweede Kamer", href: "https://tweedekamer.nl/kamerstukken/detail?did=2026D68913" }] },
  ]).length, 1);
}

{
  const sleutel = normLink(nos.href);
  for (const oud of [false, true]) {
    const kaart = { ...gecontroleerd, meer: oud ? sleutel : undefined };
    let aanroepen = 0;
    const c: any = {
      A: { iso: new Date(nu).toISOString().slice(0, 10) }, BUDGET: 9000, env: { AI: { run: async () => { aanroepen++; } } },
      ytControles: 1, verwerkYt: () => {}, interval: 60, items: [kaart], statItems: [], leesVid: async () => 0, runsLeft: 8, now: nu,
      st: { art: { [sleutel]: ["Uitgeversartikel. ".repeat(40)], [normLink(afm.href)]: ["Officiële bron. ".repeat(40)] },
        artJ: {}, diep: oud ? { [sleutel]: { uitleg: ["Ongecontroleerde eerdere uitleg."], perBron: [], at: nu } } : {} },
      tier: () => 1, used: () => 0, usage: { neurons: 0, llm: {} }, modelsUsed: new Set(),
    };
    await leesVerder(c);
    assert.equal(aanroepen, 0);
    assert.deepEqual(c.meer, {});
    assert.equal(kaart.meer, undefined);
  }
}
