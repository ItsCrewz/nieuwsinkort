// Regressies uit de review van #1579: echt nieuws blijft staan en het onderwerp bepaalt de rubriek.
import assert from "node:assert/strict";
import { herindeel, isBuitenland } from "../../src/regio";
import { magPubliceren } from "../../src/publicatie";
import { berekenBody } from "../../src/dagdata";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";
import { isPromotie } from "../../worker/src/puzzel";
import { herindeelSport, sportCatItem } from "../../worker/src/sportcat";

let n = 0;
const t = async (naam: string, f: () => void | Promise<void>) => { await f(); n++; console.log("ok -", naam); };
const nu = Date.now();
const dag = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const kaart = (id: string, cat: string, kop: string, href: string) => ({
  id, cat, kop, geverifieerd: true,
  ai: "De betrokkenen hebben maandag meer informatie gegeven over de gebeurtenissen en de gevolgen voor de omgeving.",
  samenvatting: "Volgens de eerste berichten wordt er verder onderzoek gedaan naar wat er precies is gebeurd.",
  punten: [], tijd: "09:55", t: nu - 60e3,
  bronnen: [{ site: "Bron", href, ft: kop }],
});
const uitgegeven = async (items: unknown[]) => {
  const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dag, items, filmpjes: [], dumpert: [] };
  return JSON.parse(await berekenBody(data, null, null, nu)).items as { id: string; cat: string; kop: string }[];
};

await t("nieuws met het label Promotie blijft staan, echte promotie wordt gefilterd", async () => {
  const nieuws = [
    "Promotie: Almere City keert terug in de Eredivisie",
    "Promotie - Willem II naar de Eredivisie",
    "Promotie | Onderzoeker verdedigt proefschrift over zeespiegel",
    "Commercial: kijkers klagen over nieuwe reclamefilm",
    "Promotie: supporters krijgen gratis treinkaartjes na feest",
  ];
  for (const kop of nieuws) {
    const item = kaart("nieuws", "nl", kop, "https://nos.nl/artikel/1");
    assert.equal(isPromotie(kop, item.bronnen[0].href), false, kop);
    assert.equal(magPubliceren(item), true, kop);
    assert.equal((await uitgegeven([item])).length, 1, kop);
  }
  for (const kop of [
    "Promotie: win twee kaartjes voor het concert",
    "Promotie: ontvang 50% korting op winterbanden",
    "[Promotie] - ontdek de nieuwe wintercollectie",
    "Promotie: 20% korting op winterbanden",
    "Commercial: bestel nu de nieuwe wintercollectie",
    "Advertorial: zo kies je de beste winterbanden",
    "Gesponsord: een frisse start in het nieuwe jaar",
  ]) assert.equal(isPromotie(kop), true, kop);
  assert.equal(isPromotie("Promotie: een frisse start in het nieuwe jaar", undefined, "Dit is een gesponsord bericht."), true);
  assert.equal(isPromotie("Promotie: een frisse start in het nieuwe jaar", "https://www.ad.nl/advertorial/123/x"), true);
});

await t("nieuws over mensen en raadsels blijft staan, uitnodigingen voor spellen niet", async () => {
  const nieuws = [
    "Maak kennis met de man die de puzzel rond de moord oploste",
    "Maak kennis met de onderzoekers achter het raadsel van de verdwenen trein",
    "Doe onderzoek naar het raadsel van verdwenen schilderij",
    "Probeer te begrijpen waarom het spel zo populair is",
    "Los de oorzaak van de woningcrisis op, vragen bewoners na onderzoek naar spelregels",
  ];
  for (const kop of nieuws) {
    const item = kaart("nieuws", "nl", kop, "https://nos.nl/artikel/2");
    assert.equal(isPromotie(kop, item.bronnen[0].href), false, kop);
    assert.equal(magPubliceren(item), true, kop);
    assert.equal((await uitgegeven([item])).length, 1, kop);
  }
  for (const kop of [
    "Speel elke dag het woordspel Het Woord",
    "Los onze dagelijkse kruiswoordpuzzel op",
    "Speel de Boulevard-eindejaarsquiz: hoe goed ken jij het nieuws?",
    "Maak de puzzel van vandaag",
    "Maak nu onze nieuwe quiz",
    "Doe mee met onze kerstpuzzel",
    "Probeer de nieuwe sudoku",
    "Los het raadsel op",
    "Speel nu Wordle",
    "Speel het woord van vandaag",
    "Maak je eigen kruiswoordpuzzel",
    "Doe de quiz",
    "Speel samen met vrienden een spel",
  ]) assert.equal(isPromotie(kop), true, kop);
});

await t("incidenten van algemene nieuwssites gaan uit Auto, ongeacht de bronsectie", async () => {
  const gevallen = [
    { kop: "Auto rijdt in op politieagenten in Charleroi", verwacht: "buitenland" },
    { kop: "Auto rijdt in op politieagenten in Doetinchem", verwacht: "nl" },
    { kop: "Fietser gewond bij aanrijding met auto", verwacht: "nl" },
  ];
  for (const g of gevallen) {
    for (const href of [
      "https://www.ad.nl/auto/auto-rijdt-in-op-politieagenten~a1/",
      "https://www.nu.nl/auto/123/incident.html",
      "https://www.ad.nl/binnenland/incident~a2/",
      "https://www.telegraaf.nl/video/incident/123",
    ]) {
      const item = kaart("incident", "auto", g.kop, href);
      assert.equal(sportCatItem(item), g.verwacht, g.kop + " " + href);
      assert.equal(corrigeerRubriek(item).cat, g.verwacht, g.kop + " " + href);
      for (const cat of ["auto", "nl"]) {
        const k = { cat: "auto", c: [{ cat, t: g.kop, href }] };
        herindeelSport(k);
        assert.equal(k.cat, g.verwacht, "cluster " + cat + " " + g.kop + " " + href);
      }
      assert.equal((await uitgegeven([item]))[0]?.cat, g.verwacht, "uitgegeven " + g.kop + " " + href);
    }
  }
  const context = {
    ...kaart("context", "auto", "Auto rijdt in op politieagenten", "https://www.ad.nl/auto/incident~a3/"),
    ai: "Een auto reed maandagochtend in op politieagenten bij een luchthaven in België.",
  };
  assert.equal(corrigeerRubriek(context).cat, "buitenland", "corrigeerRubriek(context).cat");
  const anderLand = { ...context, ai: "", bronnen: [{ ...context.bronnen[0], fd: "Het incident gebeurde in Frankrijk." }] };
  assert.equal(corrigeerRubriek(anderLand).cat, "buitenland", "corrigeerRubriek(anderLand).cat");

  const gemengd = kaart("gemengd", "auto", gevallen[0].kop, "https://www.ad.nl/auto/incident~a1/");
  gemengd.bronnen.push({ site: "NOS", href: "https://nos.nl/l/1", ft: gevallen[0].kop });
  assert.equal(corrigeerRubriek(gemengd).cat, "buitenland", "corrigeerRubriek(gemengd).cat");

  assert.equal(corrigeerRubriek(kaart("auto", "auto", "Subaru presenteert nieuwe elektrische auto", "https://www.ad.nl/auto/subaru~a1/")).cat, "auto");
  assert.equal(sportCatItem({ cat: "auto", kop: "Opel Rocks vliegt door de lucht na aanrijding met Tesla", bronnen: [{ href: "https://www.autovisie.nl/nieuws/opel" }] }), "nl");
  assert.equal(sportCatItem({ cat: "auto", kop: "Verstappen betrokken bij crash met Tesla", bronnen: [{ href: "https://www.ad.nl/auto/f1~a1/" }] }), "f1");
});

await t("Nederlands nieuws blijft Nederland, ook uit een buitenlandsectie of buitenlandfeed", async () => {
  const koppen = [
    "Duitse automobilist aangehouden na aanrijding in Doetinchem",
    "Doetinchem: Duitse automobilist aangehouden na aanrijding",
    "Groningse universiteit stopt samenwerking met Israël",
    "Zeeuwse gemeenten houden 142 miljoen euro over aan opvang",
    "Belgische automobilist aangehouden na aanrijding in Deurne (Noord-Brabant)",
  ];
  for (const kop of koppen) {
    for (const bron of [
      { href: "https://www.nu.nl/buitenland/1/x" },
      { href: "https://www.ad.nl/world/1/x" },
      { href: "https://nos.nl/l/1", buitenFeed: true },
      { href: "https://www.nu.nl/binnenland/1/x" },
      { href: "https://nos.nl/l/2" },
    ]) {
      assert.equal(isBuitenland({ kop, bronnen: [bron] }), false, kop + " " + bron.href);
      assert.equal(herindeel({ cat: "nl", kop, bronnen: [bron] }).cat, "nl", kop + " " + bron.href);
    }
    for (const cat of ["nl", "buitenland"]) {
      const item = kaart("nl", cat, kop, "https://www.nu.nl/buitenland/1/x");
      const gecorrigeerd = corrigeerRubriek(item);
      assert.equal(gecorrigeerd.cat, "nl", cat + " " + kop);
      assert.equal(corrigeerRubriek(gecorrigeerd), gecorrigeerd, "stabiel bij opnieuw uitgeven");
      assert.equal((await uitgegeven([item]))[0]?.cat, "nl", "uitgegeven " + cat + " " + kop);
    }
  }
  const buiten = [{ href: "https://www.nu.nl/buitenland/1/x", buitenFeed: true }];
  assert.equal(isBuitenland({ kop: "Duitse automobilist aangehouden", ai: "De aanrijding vond plaats in Doetinchem.", bronnen: buiten }), false);
  for (const kop of [
    "Duitse politie onderzoekt aanslag in Essen",
    "Noorse politie arresteert verdachte in Bergen",
    "Chinese toeristen gewond bij brand in Rome",
    "Brand in een fabriek",
    "Aanval in Parijs: toerist uit Doetinchem gewond",
  ]) {
    const item = kaart("buiten", "buitenland", kop, buiten[0].href);
    assert.equal(corrigeerRubriek(item), item, kop);
  }
  for (const kop of ["Duitse politie onderzoekt aanslag in Essen", "Noorse politie arresteert verdachte in Bergen", "Chinese toeristen gewond bij brand in Rome", "Brand in een fabriek"]) {
    assert.equal(herindeel({ cat: "nl", kop, bronnen: buiten }).cat, "buitenland", kop);
  }
});

await t("incidenten van gespecialiseerde autopublishers en gemengde clusters gaan uit Auto", async () => {
  const uitgevers = [
    "https://www.autovisie.nl/nieuws/incident",
    "https://www.autoweek.nl/auto/incident",
    "https://www.autoblog.nl/nieuws/incident",
    "https://electrek.co/2026/12/28/incident",
    "https://insideevs.com/news/incident",
  ];
  for (const href of uitgevers) {
    for (const [kop, verwacht] of [
      ["Auto rijdt in op politieagenten in Charleroi", "buitenland"],
      ["Auto rijdt in op politieagenten in Doetinchem", "nl"],
    ]) {
      const item = kaart("speciaal", "auto", kop, href);
      assert.equal(sportCatItem(item), verwacht, href + " " + kop);
      assert.equal(corrigeerRubriek(item).cat, verwacht, href + " " + kop);
      assert.equal((await uitgegeven([item]))[0]?.cat, verwacht, href + " " + kop);
      const k = { cat: "auto", c: [{ cat: "auto", t: kop, href }] };
      herindeelSport(k);
      assert.equal(k.cat, verwacht, href + " " + kop);

      const gemengd = kaart("gemengd", "auto", kop, href);
      gemengd.bronnen.push({ site: "AD", href: "https://www.ad.nl/auto/incident~a1/", ft: kop });
      assert.equal(corrigeerRubriek(gemengd).cat, verwacht, "gemengd " + href);
      const cluster = { cat: "auto", c: gemengd.bronnen.map((b) => ({ cat: "auto", t: b.ft, href: b.href })) };
      herindeelSport(cluster);
      assert.equal(cluster.cat, verwacht, "gemengd cluster " + href);
    }
    assert.equal(corrigeerRubriek(kaart("auto", "auto", "Ferrari presenteert een nieuw model", href)).cat, "auto");
    assert.equal(corrigeerRubriek(kaart("test", "auto", "Nieuwe Volvo haalt vijf sterren in crashtest", href)).cat, "auto");
  }
  assert.equal(sportCatItem({ cat: "auto", kop: "MotoGP-coureur gewond na val", bronnen: [{ href: "https://www.autoweek.nl/nieuws/x" }] }), "auto");
  assert.equal(sportCatItem({ cat: "auto", kop: "Verstappen betrokken bij crash met Tesla", bronnen: [{ href: uitgevers[0] }] }), "f1");
});


await t("productveiligheid, terugroepacties en botsingspreventie blijven Auto", async () => {
  const blijftAuto = [
    "Tesla roept auto's terug wegens risico op brand",
    "Volvo introduceert nieuw systeem dat botsingen voorkomt",
    "Nieuw veiligheidssysteem voorkomt botsingen",
    "Nieuw remsysteem voorkomt aanrijdingen",
    "Airbags kunnen brand veroorzaken, fabrikant start terugroepactie",
    "Tesla roept Model Y terug vanwege brandgevaar",
    "Nieuw veiligheidssysteem voorkomt dat voetgangers gewond raken",
    "Nieuwe Volvo beschermt inzittenden bij een botsing",
    "Nieuw remsysteem vermindert kans op aanrijdingen",
    "Volvo introduceert nieuwe airbag die letsel bij botsingen vermindert",
    "Tesla roept auto's terug nadat accu in brand vloog",
    "Nieuw systeem voorkomt dat auto botst tegen voetganger",
    "Volvo introduceert airbag die beschermt als auto botst",
    "Volvo introduceert nieuw remsysteem dat een aanrijding voorkomt",
    "Volvo introduceert airbag die inzittenden bij een ongeval beschermt",
  ];
  const hrefs = [
    "https://www.autovisie.nl/nieuws/veiligheid",
    "https://www.ad.nl/auto/veiligheid~a1/",
    "https://electrek.co/2026/12/28/veiligheid",
  ];
  for (const kop of blijftAuto) {
    for (const href of hrefs) {
      const item = kaart("veilig", "auto", kop, href);
      assert.equal(corrigeerRubriek(item).cat, "auto", kop + " " + href);
      const k = { cat: "auto", c: [{ cat: "auto", t: kop, href }] };
      herindeelSport(k);
      assert.equal(k.cat, "auto", "cluster " + kop + " " + href);
      assert.equal((await uitgegeven([item]))[0]?.cat, "auto", "uitgegeven " + kop);
    }
  }
  for (const [kop, verwacht] of [
    ["Auto rijdt in op politieagenten in Charleroi", "buitenland"],
    ["Auto rijdt in op politieagenten in Doetinchem", "nl"],
    ["Fietser gewond bij aanrijding met auto", "nl"],
    ["Auto botst tegen boom in Utrecht", "nl"],
    ["Brand in auto op A2 bij Utrecht", "nl"],
    ["Auto vliegt in brand in Doetinchem ondanks nieuw veiligheidssysteem", "nl"],
    ["Auto crasht in Doetinchem, airbag weigert", "nl"],
    ["Auto-ongeluk in Doetinchem: airbag weigert", "nl"],
    ["Auto botst tegen boom in Doetinchem, airbag vermindert letsel", "nl"],
    ["Airbag vermindert letsel bij ongeluk in Doetinchem", "nl"],
  ] as const) {
    const item = kaart("incident", "auto", kop, "https://www.autovisie.nl/nieuws/incident");
    assert.equal(corrigeerRubriek(item).cat, verwacht, kop);
  }
});


await t("opgeslagen AEX-bericht uit Buitenland wordt weer Nederland", async () => {
  for (const kop of ["AEX sluit hoger na rentebesluit Fed", "AEX houdt kleine winst vast terwijl Nasdaq fors daalt", "Dirigent Lahav Shani voert Mahler uit in Amsterdam"]) {
    const item = kaart("aex", "buitenland", kop, "https://www.nu.nl/buitenland/1/aex");
    assert.equal(corrigeerRubriek(item).cat, "nl", kop);
    assert.equal((await uitgegeven([item]))[0]?.cat, "nl", "uitgegeven " + kop);
  }
  const israel = kaart("israel", "buitenland", "Amsterdamse minister bezoekt rampgebied in Israël", "https://www.nu.nl/buitenland/2/x");
  assert.equal(corrigeerRubriek(israel).cat, "buitenland", "Amsterdamse minister blijft Buitenland");
});


await t("buitenlandse gebeurtenis blijft Buitenland als alleen de herkomst Nederlands is", async () => {
  for (const kop of ["Aanval in Parijs: toerist uit Doetinchem gewond", "Aanval in Parijs: toerist uit Amsterdam gewond", "Aanval in Londen: toerist uit Doetinchem gewond"]) {
  for (const cat of ["nl", "buitenland"]) {
    const item = kaart("paris-herkomst", cat, kop, "https://www.nu.nl/buitenland/1/x");
    assert.equal(corrigeerRubriek(item).cat, "buitenland", cat + " " + kop);
    assert.equal((await uitgegeven([item]))[0]?.cat, "buitenland", "uitgegeven " + cat);
  }
  }
  const metAi = { ...kaart("paris-ai", "nl", "Aanval in Parijs: toerist uit Amsterdam gewond", "https://www.nu.nl/buitenland/1/x"), ai: "Een toerist uit Amsterdam is gewond geraakt bij een aanval in Parijs." };
  assert.equal(corrigeerRubriek(metAi).cat, "buitenland", "AI-herkomst");
  assert.equal((await uitgegeven([metAi]))[0]?.cat, "buitenland", "uitgegeven AI-herkomst");
  assert.equal(herindeel({ cat: "nl", kop: "Gemeente Zwolle vangt vluchtelingen uit Oekraïne op", bronnen: [{ href: "https://www.ad.nl/regio/1/x" }] }).cat, "nl");
});

await t("uitleg over een rechtszaak winnen is geen promotie", () => {
  assert.equal(isPromotie("Win een rechtszaak tegen je verhuurder: rechter legt uit hoe"), false);
  assert.equal(isPromotie("Win vandaag een nieuwe smartphone"), true);
});

await t("voorkomen aanrijdingen blijven Auto en echte ongevallen met bescherming gaan uit Auto", async () => {
  const gevallen = [
    ["Volvo introduceert nieuw remsysteem dat een aanrijding in Doetinchem voorkomt", "auto"],
    ["Volvo introduceert nieuw remsysteem dat een aanrijding voorkomt in Doetinchem", "auto"],
    ["Nieuw remsysteem voorkomt een aanrijding in Doetinchem", "auto"],
    ["Volvo kan een aanrijding in Doetinchem voorkomen met nieuwe airbags", "auto"],
    ["Om een aanrijding in Doetinchem te voorkomen introduceert Volvo een nieuw remsysteem", "auto"],
    ["Volvo introduceert airbag die beschermt wanneer auto botst tegen boom in Doetinchem", "auto"],
    ["Airbag beschermt bestuurder nadat auto botst tegen boom in Doetinchem", "nl"],
    ["Airbag beschermt bestuurder nadat auto botst tegen boom in Charleroi", "buitenland"],
    ["Airbag voorkomt ernstig letsel bij ongeluk in Doetinchem", "nl"],
    ["Airbag beschermt bestuurder na aanrijding in Doetinchem", "nl"],
    ["Auto botst tegen boom in Doetinchem en airbag voorkomt ernstig letsel", "nl"],
    ["Remsysteem kon aanrijding in Doetinchem niet voorkomen", "nl"],
  ] as const;
  for (const [kop, verwacht] of gevallen) {
    const href = "https://www.autovisie.nl/nieuws/veiligheid";
    const item = kaart("preventie-of-ongeval", "auto", kop, href);
    assert.equal(corrigeerRubriek(item).cat, verwacht, kop);
    assert.equal((await uitgegeven([item]))[0]?.cat, verwacht, "uitgegeven " + kop);
    const cluster = { cat: "auto", c: [{ cat: "auto", t: kop, href }] };
    herindeelSport(cluster);
    assert.equal(cluster.cat, verwacht, "cluster " + kop);
  }
  const gemengd = kaart("gemengde-koppen", "auto", "Volvo introduceert nieuw remsysteem dat een aanrijding voorkomt", "https://www.autovisie.nl/nieuws/veiligheid");
  gemengd.bronnen.push({ site: "NOS", href: "https://nos.nl/artikel/3", ft: "Auto botst tegen boom in Doetinchem" });
  assert.equal(corrigeerRubriek(gemengd).cat, "nl");
  assert.equal((await uitgegeven([gemengd]))[0]?.cat, "nl");
});

await t("Nederlandse herkomst telt in geen enkel tekstveld als plaats van een buitenlandse gebeurtenis", async () => {
  const velden = ["ai", "samenvatting", "omschrijving"] as const;
  for (const kop of ["Aanval in Parijs: toerist uit Amsterdam gewond", "Aanval in Londen: toerist uit Doetinchem gewond"]) {
    for (const veld of velden) {
      const herkomst = kop.includes("Amsterdam") ? "Een toerist uit Amsterdam raakte gewond." : "Een toerist uit Doetinchem raakte gewond.";
      for (const href of ["https://www.nu.nl/buitenland/1/x", "https://www.nu.nl/binnenland/1/x", "https://nos.nl/artikel/4"]) {
        assert.equal(isBuitenland({ kop, [veld]: herkomst, bronnen: [{ href }] }), true, veld + " " + kop + " " + href);
      }
      const basis = kaart("herkomst-context", "nl", kop, "https://www.nu.nl/binnenland/1/x");
      const item = veld === "omschrijving"
        ? { ...basis, bronnen: [{ ...basis.bronnen[0], fd: herkomst }] }
        : { ...basis, [veld]: herkomst };
      assert.equal(corrigeerRubriek(item).cat, "buitenland", veld + " " + kop);
      assert.equal((await uitgegeven([item]))[0]?.cat, "buitenland", "uitgegeven " + veld + " " + kop);
      const opgeslagen = { ...item, cat: "buitenland" };
      assert.equal(corrigeerRubriek(opgeslagen).cat, "buitenland", "opgeslagen " + veld);
      assert.equal((await uitgegeven([opgeslagen]))[0]?.cat, "buitenland", "uitgegeven opgeslagen " + veld);
    }
  }
  for (const veld of velden) {
    const basis = kaart("echte-nl-context", "nl", "Aanval in Parijs: toerist uit Amsterdam gewond", "https://www.nu.nl/buitenland/1/x");
    const nederlands = "De politie in Rotterdam onderzoekt een verband met een aanval in Utrecht.";
    const item = veld === "omschrijving"
      ? { ...basis, bronnen: [{ ...basis.bronnen[0], fd: nederlands }] }
      : { ...basis, [veld]: nederlands };
    if (veld === "omschrijving") {
      assert.equal(isBuitenland({ kop: basis.kop, omschrijving: nederlands, bronnen: basis.bronnen }), false, "Nederlandse context omschrijving");
    } else {
      assert.equal(corrigeerRubriek(item).cat, "nl", "Nederlandse context " + veld);
      assert.equal((await uitgegeven([item]))[0]?.cat, "nl", "uitgegeven Nederlandse context " + veld);
    }
  }
  const auto = { ...kaart("auto-herkomst", "auto", "Auto botst tegen boom", "https://www.autovisie.nl/nieuws/incident"), samenvatting: "Een bestuurder uit Amsterdam botste in Parijs tegen een boom." };
  assert.equal(corrigeerRubriek(auto).cat, "buitenland");
  assert.equal((await uitgegeven([auto]))[0]?.cat, "buitenland");
});

await t("Nederlandse gebeurtenisplaats in context telt ook bij een algemene bron", async () => {
  const kop = "Duitse automobilist aangehouden na aanrijding";
  for (const href of ["https://nos.nl/artikel/5", "https://www.nu.nl/buitenland/1/x", "https://www.nu.nl/binnenland/1/x"]) {
    for (const veld of ["ai", "samenvatting", "omschrijving"] as const) {
      for (const tekst of ["Het ongeluk gebeurde in Doetinchem.", "Het ongeluk gebeurde in Amsterdam.", "De Groningse politie deed onderzoek."]) {
        assert.equal(isBuitenland({ kop, [veld]: tekst, bronnen: [{ href }] }), false, veld + " " + tekst + " " + href);
        if (veld === "omschrijving") continue;
        const item = { ...kaart("nl-context-algemeen", "nl", kop, href), [veld]: tekst };
        assert.equal(corrigeerRubriek(item).cat, "nl", veld + " " + tekst + " " + href);
        assert.equal((await uitgegeven([item]))[0]?.cat, "nl", "uitgegeven " + veld + " " + tekst + " " + href);
      }
    }
  }
  for (const tekst of ["Het ongeluk gebeurde in Duitsland.", "Het ongeluk gebeurde in Duitsland met een toerist uit Amsterdam."]) {
    const item = { ...kaart("buiten-context-algemeen", "nl", "Duitse automobilist aangehouden na aanrijding in Duitsland", "https://nos.nl/artikel/6"), ai: tekst };
    assert.equal(corrigeerRubriek(item).cat, "buitenland", tekst);
    assert.equal((await uitgegeven([item]))[0]?.cat, "buitenland", "uitgegeven " + tekst);
  }
  const zonderPlaats = kaart("zonder-nl-context", "nl", kop, "https://nos.nl/artikel/7");
  assert.equal(corrigeerRubriek(zonderPlaats).cat, "buitenland");
  assert.equal((await uitgegeven([zonderPlaats]))[0]?.cat, "buitenland");
});

console.log(n + " tests geslaagd");
