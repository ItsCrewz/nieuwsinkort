// Opgeslagen kaarten gebruiken dezelfde gebeurteniscontext; verkeersincidenten verschillen van productnieuws.
import assert from "node:assert/strict";
import { berekenBody } from "../../src/dagdata";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";
import { herindeelSport } from "../../worker/src/sportcat";

const nu = Date.now();
const dag = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
type Kaart = {
  id: string; cat: string; kop: string; geverifieerd: boolean; ai: string; samenvatting: string; omschrijving?: string;
  punten: string[]; tijd: string; t: number;
  bronnen: { site: string; href: string; ft: string; fd?: string }[];
};
const kaart = (cat: string, kop: string, href = "https://nos.nl/artikel/5"): Kaart => ({
  id: "context-incident", cat, kop, geverifieerd: true,
  ai: "De betrokkenen hebben maandag meer informatie gegeven over de gebeurtenissen en de gevolgen voor de omgeving.",
  samenvatting: "Volgens de eerste berichten wordt er verder onderzoek gedaan naar wat er precies is gebeurd.",
  punten: [], tijd: "09:55", t: nu - 60e3,
  bronnen: [{ site: "Bron", href, ft: kop }],
});
const controleer = async (item: Kaart, verwacht: string) => {
  const label = JSON.stringify({ cat: item.cat, kop: item.kop, ai: item.ai, samenvatting: item.samenvatting, bronnen: item.bronnen });
  const gecorrigeerd = corrigeerRubriek(item);
  assert.equal(gecorrigeerd.cat, verwacht, label);
  assert.equal(corrigeerRubriek(gecorrigeerd).cat, verwacht, "stabiel " + label);
  const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dag, items: [item], filmpjes: [], dumpert: [] };
  const uitgegeven = JSON.parse(await berekenBody(data, null, null, nu)).items as { cat: string }[];
  assert.equal(uitgegeven[0]?.cat, verwacht, "uitgegeven " + label);
  if (item.cat === "auto") {
    const cluster = { cat: "auto", c: item.bronnen.map((b) => ({ cat: "auto", t: b.ft, href: b.href, s: b.fd })) };
    herindeelSport(cluster);
    assert.equal(cluster.cat, verwacht, "cluster " + label);
  }
};

const velden = ["ai", "samenvatting", "omschrijving", "fd"] as const;
function metContext(cat: string, kop: string, veld: typeof velden[number], tekst: string, href?: string): Kaart {
  const item = kaart(cat, kop, href);
  if (veld === "fd") item.bronnen[0].fd = tekst;
  else item[veld] = tekst;
  return item;
}

for (const cat of ["nl", "buitenland"]) {
  for (const href of ["https://nos.nl/artikel/5", "https://www.nu.nl/buitenland/1/x", "https://www.nu.nl/binnenland/1/x"]) {
    for (const veld of velden) {
      for (const tekst of [
        "Het ongeluk gebeurde in Doetinchem.",
        "Het ongeluk gebeurde in Amsterdam.",
        "De aanrijding vond plaats in Nederland.",
        "De Groningse politie deed onderzoek.",
      ]) {
        await controleer(metContext(cat, "Duitse automobilist aangehouden na aanrijding", veld, tekst, href), "nl");
      }
    }
  }
  for (const veld of velden) {
    for (const [kop, tekst] of [
      ["Aanval in Parijs: toerist uit Amsterdam gewond", "Een toerist uit Amsterdam raakte gewond bij een aanval in Parijs."],
      ["Toerist gewond bij aanval", "Een toerist uit Amsterdam raakte gewond bij een aanval in Parijs."],
      ["Toerist gewond bij aanval", "Een toerist uit Doetinchem raakte gewond."],
      ["Toerist gewond bij aanval", "Een toerist uit Den Haag raakte gewond."],
      ["Toerist gewond bij aanval", "Een Amsterdamse toerist raakte gewond."],
      ["Toerist gewond bij aanval", "Een Nederlandse toerist raakte gewond."],
      ["Toerist gewond bij aanval", "Het slachtoffer is overgebracht naar Amsterdam."],
      ["Duitse automobilist aangehouden na aanrijding", "Het ongeluk gebeurde in Duitsland met een toerist uit Amsterdam."],
      ["Duitse automobilist aangehouden na aanrijding", "Het ongeluk gebeurde in Essen, Duitsland."],
      ["Noorse politie arresteert verdachte", "De arrestatie vond plaats in Bergen, Noorwegen."],
    ]) {
      // Zonder plaats in de kop controleert deze regressie dat een opgeslagen buitenlandkaart niet ten onrechte terugschuift.
      if (cat === "nl" && kop === "Toerist gewond bij aanval") continue;
      await controleer(metContext(cat, kop, veld, tekst, "https://www.nu.nl/buitenland/1/x"), "buitenland");
    }
  }
}

const autoHref = "https://www.autovisie.nl/nieuws/incident";
for (const [plaats, verwacht] of [["Doetinchem", "nl"], ["Charleroi", "buitenland"]] as const) {
  for (const kop of [
    "Auto rijdt voetganger dood in " + plaats,
    "Auto reed fietser dood in " + plaats,
    "Fietser doodgereden door auto in " + plaats,
    "Auto raakt van de weg in " + plaats,
    "Auto raakte door gladheid van de weg in " + plaats,
    "Auto is van de weg geraakt in " + plaats,
    "Bestuurder verliest macht over stuur in " + plaats,
    "Auto rijdt voetganger dood in " + plaats + " ondanks nieuwe airbags",
    "Airbag beschermt bestuurder nadat auto van de weg raakt in " + plaats,
    "Auto rijdt in op politieagenten in " + plaats,
    "Politie houdt automobilist aan in " + plaats,
    "Politie houdt automobilist aan in " + plaats + ", airbags geactiveerd",
    "Politieauto botst tegen boom in " + plaats,
  ]) {
    await controleer(kaart("auto", kop, autoHref), verwacht);
  }
}

for (const kop of [
  "Volvo introduceert nieuwe airbags voor politieauto's",
  "Volvo introduceert nieuwe airbags voor politieauto’s",
  "Volvo introduceert nieuwe elektrische politieauto",
  "Volvo introduceert nieuwe politiewagen",
  "Volvo introduceert nieuwe politiewagens",
  "Volvo introduceert nieuwe airbags voor politiewagens",
  "Volvo introduceert nieuw remsysteem voor politieauto's",
  "Volvo introduceert veiligheidssysteem dat politieauto's beschermt",
  "Nieuw veiligheidssysteem voorkomt dat auto voetganger doodrijdt",
  "Nieuw veiligheidssysteem voorkomt dat auto rijdt voetganger dood",
  "Nieuw systeem voorkomt dat auto raakt van de weg in Doetinchem",
  "Volvo introduceert systeem dat voorkomt dat een auto van de weg raakt",
  "Volvo introduceert systeem dat kan voorkomen dat auto's van de weg raken",
  "Volvo kan met nieuw veiligheidssysteem voorkomen dat bestuurder de macht over het stuur verliest",
  "Volvo introduceert airbag die beschermt als auto van de weg raakt",
  "Tesla roept auto's terug nadat auto van de weg raakte in Doetinchem",
  "Nieuwe elektrische auto rijdt 600 kilometer op één lading",
]) {
  await controleer(kaart("auto", kop, autoHref), "auto");
}

console.log("ok - opgeslagen regiocontext, verkeersincidenten en politievoertuigen");
