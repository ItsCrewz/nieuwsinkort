// Rubriek op onderwerp in plaats van op de sectie van de bron; promotie van uitgevers is geen nieuws.
import assert from "node:assert/strict";
import { herindeel, isBuitenland } from "../../src/regio";
import { magPubliceren } from "../../src/publicatie";
import { berekenBody, dagdata, etag } from "../../src/dagdata";
import { isPromotie } from "../../worker/src/puzzel";
import { herindeelSport, sportCatItem } from "../../worker/src/sportcat";
import { kandidaten } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { runJob } from "../../worker/src/ophalen";
import type { RunCtx } from "../../worker/src/run-ctx";

let n = 0;
const t = async (naam: string, f: () => void | Promise<void>) => { await f(); n++; console.log("ok -", naam); };
const nu = Date.now();
const dag = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });

const parijs = {
  geverifieerd: true, id: "parijs", cat: "nl", kop: "Kamers in Parijse luxehotels blijven leeg ondanks kortingen",
  ai: "Rijke buitenlandse toeristen passen hun reisplannen aan in Parijs. Zij komen niet naar de luxehotels ondanks flinke kortingen rond de feestdagen.",
  samenvatting: "Luxehotels in Parijs bieden kortingen aan om kamers te vullen. De kamers blijven toch leeg.",
  punten: [], tijd: "09:55", t: nu - 60e3,
  bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/economie/6421146/parijse-hotels-lokken-gasten-met-kortingen-maar-kamers-blijven-leeg.html" }],
};
const trump = {
  geverifieerd: true, id: "trump", cat: "nl", kop: "Trump: exportbeperkingen voor chips kunnen Derde Wereldoorlog veroorzaken",
  ai: "De Amerikaanse president zegt dat beperkingen op chip-export een Chinese aanval op Taiwan onvermijdelijk maken.",
  samenvatting: "Donald Trump waarschuwt voor een Derde Wereldoorlog door exportbeperkingen voor chips.",
  punten: [], tijd: "08:08", t: nu - 120e3,
  bronnen: [{ site: "FD", href: "https://fd.nl/politiek/1623755/trump-exportbeperkingen-voor-chips-kunnen-leiden-tot-derde-wereldoorlog" }],
};
const charleroi = {
  geverifieerd: true, id: "charleroi", cat: "auto", kop: "Bestuurder rijdt met auto in op politieagenten Charleroi",
  ai: "Een auto rijdt maandagochtend in op politieagenten bij de luchthaven van Charleroi. De bestuurder vlucht weg na het incident.",
  samenvatting: "Een bestuurder reed met een auto op politieagenten bij de luchthaven van Charleroi.",
  punten: [], tijd: "09:21", t: nu - 180e3,
  bronnen: [
    { site: "Telegraaf", href: "https://www.telegraaf.nl/buitenland/auto-rijdt-tijdens-staking-in-op-politieagenten-bij-luchthaven-charleroi/166788507.html", ft: "Auto rijdt tijdens staking in op politieagenten bij luchthaven Charleroi" },
    { site: "NOS", href: "https://nos.nl/l/2645587" },
  ],
};
const poortugaal = {
  geverifieerd: true, id: "poortugaal", cat: "auto", kop: "Man met steekwonden rijdt woning in Poortugaal binnen",
  ai: "Een 39-jarige man uit Hoogvliet is zondagavond overleden in een woning in Poortugaal.",
  samenvatting: "Een man met steekwonden reed met zijn auto een huis in Poortugaal binnen. De politie heeft drie verdachten gearresteerd.",
  punten: [], tijd: "08:04", t: nu - 240e3,
  bronnen: [
    { site: "NU.nl", href: "https://www.nu.nl/binnenland/6421133/man-met-steekwonden-rijdt-met-auto-woning-in-poortugaal-binnen.html", ft: "Man met steekwonden rijdt met auto woning in Poortugaal binnen en overlijdt" },
    { site: "Telegraaf", href: "https://www.telegraaf.nl/video/bestuurder-met-steekwonden/166786999.html", ft: "Slachtoffer met steekwonden rijdt met auto woning binnen in Poortugaal" },
  ],
};
const woord = {
  geverifieerd: true, id: "woord", cat: "nl", kop: "Speel elke dag het woordspel Het Woord",
  ai: "Op NU.nl kunnen mensen elke dag meedoen aan het spel Het Woord. Spelers krijgen zes pogingen om het woord te raden.",
  samenvatting: "Het woordspel Het Woord is dagelijks beschikbaar op NU.nl.",
  punten: [], tijd: "09:55", t: nu - 60e3,
  bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/het-woord/6421147/raad-jij-het-woord-van-de-dag.html" }],
};
const nederlands = {
  geverifieerd: true, id: "nl1", cat: "nl", kop: "Kabinet presenteert nieuwe plannen voor woningbouw",
  ai: "De ministers willen volgend jaar meer huurwoningen laten bouwen.",
  samenvatting: "Het kabinet wil de bouw van huurwoningen versnellen.",
  punten: [], tijd: "10:00", t: nu - 30e3,
  bronnen: [{ site: "NOS", href: "https://nos.nl/l/2645000" }],
};

await t("Kamers in Parijse luxehotels: Buitenland, ongeacht de Nederlandse bron", () => {
  assert.equal(herindeel(parijs).cat, "buitenland");
  for (const sectie of ["economie", "binnenland", "politiek", "regio", "lifestyle"]) {
    assert.equal(herindeel({ ...parijs, bronnen: [{ href: "https://www.nu.nl/" + sectie + "/1/x" }] }).cat, "buitenland", sectie);
  }
});
await t("Trump: exportbeperkingen voor chips: Buitenland ondanks FD-sectie /politiek/", () => {
  assert.equal(herindeel(trump).cat, "buitenland");
  assert.equal(herindeel({ cat: "nl", kop: "Trump: exportbeperkingen voor chips", bronnen: trump.bronnen }).cat, "buitenland");
  assert.equal(herindeel({ cat: "tech", kop: trump.kop }).cat, "tech");
});
await t("andere buitenlandse onderwerpen gaan ook voor de bronsectie", () => {
  assert.equal(herindeel({ cat: "nl", kop: "Tankwagen explodeert op snelweg in Zuid-Afrika" }).cat, "buitenland");
  assert.equal(herindeel({ cat: "nl", kop: "Kartels in Mexico vermoorden steeds vaker influencers", bronnen: [{ href: "https://www.rtl.nl/boulevard/video/1/x" }] }).cat, "buitenland");
});
await t("echt Nederlands nieuws blijft Nederland", () => {
  const gevallen: { kop: string; ai?: string; omschrijving?: string; samenvatting?: string; href: string }[] = [
    { kop: "Kabinet reageert op exportbeperkingen van Trump", href: "https://fd.nl/politiek/1/x" },
    { kop: "VVD wil strengere regels voor Chinese investeringen", href: "https://www.nu.nl/politiek/1/x" },
    { kop: "Verboden vuurwerk stroomt uit Duitse bunkers Nederland in", href: "https://www.ad.nl/nijmegen/1/x" },
    { kop: "Tilburgse kunstenaar exposeert in Parijs", href: "https://nos.nl/l/1" },
    { kop: "Café Berlijn in Den Bosch dicht", href: "https://nos.nl/l/2" },
    { kop: "Moeder van in Oekraïne vermiste Lucas Groen doet oproep", omschrijving: "De 20-jarige Nederlander is vermist.", href: "https://www.rtl.nl/nieuws/binnenland/1/x" },
    { kop: "Frans Bauer geeft concert voor fans", href: "https://www.rtl.nl/boulevard/1/x" },
    { kop: "Britt Dekker vertrekt na 7 jaar bij Talpa", href: "https://www.rtl.nl/boulevard/2/x" },
    { kop: "Gemeente Zwolle vangt vluchtelingen uit Oekraïne op", href: "https://www.ad.nl/regio/1/x" },
    { kop: "Karien van Gennip: Europa moet kiezen voor eigen kracht", ai: "Na de val van de Berlijnse Muur werd defensie uitbesteed.", href: "https://fd.nl/opinie/1/x" },
    { kop: "Raadsleden bespreken nieuwe parkeertarieven", href: "https://www.nu.nl/politiek/2/x" },
  ];
  for (const g of gevallen) assert.equal(herindeel({ cat: "nl", ...g, bronnen: [{ href: g.href }] }).cat, "nl", g.kop);
  assert.equal(isBuitenland({ kop: "Verstappen wint GP van Mexico", bronnen: [{ href: "https://www.nu.nl/sport/123/verstappen" }] }), false);
});

await t("politie-aanrijdingen en misdrijven met een auto gaan niet naar Auto", () => {
  assert.equal(sportCatItem(charleroi), "buitenland");
  assert.equal(sportCatItem(poortugaal), "nl");
  for (const [item, verwacht] of [[charleroi, "buitenland"], [poortugaal, "nl"]] as const) {
    const k = { cat: "nl", c: item.bronnen.map((b) => ({ cat: "nl", t: b.ft || "Auto betrokken bij incident", href: b.href, s: "" })) };
    herindeelSport(k);
    assert.equal(k.cat, "nl");
    assert.equal(herindeel({ ...item, cat: k.cat }).cat, verwacht);
  }
  const gemengd = { cat: "auto", c: [
    { cat: "auto", t: "Auto rijdt in op politieagenten", href: "https://voorbeeld.nl/nieuws/1" },
    { cat: "nl", t: "Bestuurder rijdt met auto in op politieagenten", href: "https://www.nu.nl/binnenland/2/x" },
  ] };
  herindeelSport(gemengd);
  assert.equal(gemengd.cat, "nl");
});
await t("echt autonieuws en autosport blijven Auto of Formule 1", () => {
  assert.equal(sportCatItem({ cat: "nl", kop: "Tesla en BMW presenteren nieuwe elektrische modellen", bronnen: [{ href: "https://nos.nl/l/3" }] }), "auto");
  assert.equal(sportCatItem({ cat: "auto", kop: "Opel Rocks vliegt door de lucht na aanrijding met Tesla", bronnen: [{ href: "https://www.autovisie.nl/nieuws/opel" }] }), "nl");
  assert.equal(sportCatItem({ cat: "nl", kop: "Verstappen betrokken bij crash met Tesla", bronnen: [{ href: "https://nos.nl/l/4" }] }), "f1");
});

const promoties: [string, string?][] = [
  ["Speel elke dag het woordspel Het Woord"],
  ["Raad jij het woord van de dag?", "https://www.nu.nl/het-woord/6421147/raad-jij-het-woord-van-de-dag.html"],
  ["Het Woord", "https://www.nu.nl/het-woord/6421147/raad-jij-het-woord-van-de-dag.html"],
  ["Sudoku", "https://www.nrc.nl/puzzels/sudoku/2026/12/28/"],
  ["Los onze dagelijkse kruiswoordpuzzel op"],
  ["Speel de Boulevard-eindejaarsquiz: hoe goed ken jij het nieuws?"],
  ["F1 quiz: How well do you remember the 2026 season?"],
  ["Computable Kerstpuzzel 2026 ‘Van A tot Z’"],
  ["Win vandaag een nieuwe smartphone"],
  ["Doe mee aan onze prijsvraag en maak kans op kaartjes"],
  ["Word nu abonnee en lees een maand gratis"],
  ["Neem een proefabonnement van vier weken"],
  ["Download nu onze app voor het laatste nieuws"],
  ["Meld je aan voor onze nieuwsbrief"],
  ["Advertorial: zo kies je de beste winterbanden"],
  ["Een frisse start in het nieuwe jaar", "https://www.ad.nl/advertorial/123/frisse-start"],
];
const nieuws: [string, string?][] = [
  ["NU.nl stopt met woordspel Het Woord na drie jaar"],
  ["Onderzoekers: dagelijkse puzzels helpen ouderen niet tegen dementie"],
  ["Wordle-maker verkoopt spel aan The New York Times"],
  ["Politie waarschuwt voor valse prijsvraag op sociale media"],
  ["Uitgever DPG verhoogt prijs van abonnementen"],
  ["ACM onderzoekt advertenties in nieuwsapps"],
  ["Kinderen spelen steeds minder buiten, blijkt uit onderzoek"],
  ["Raad van State vernietigt besluit over casino en spelautomaten"],
  ["Nederlandse gamestudio wint prijs voor nieuw spel"],
  ["Winnaars van loterij moeten belasting betalen"],
  ["Gesponsorde berichten van influencers vaker gecontroleerd"],
  ["Download van overheidsapp mislukt bij duizenden gebruikers"],
  ["Puzzels worden populairder onder jongeren", "https://www.nrc.nl/nieuws/2026/12/28/puzzels-populair-a1"],
  ["Nieuwe game trekt miljoenen spelers", "https://www.nu.nl/games/1/speel-nu-niet-zonder-update.html"],
];

await t("promotie van uitgevers wordt gefilterd", () => {
  for (const [titel, link] of promoties) assert.equal(isPromotie(titel, link), true, titel);
  assert.equal(magPubliceren(woord), false);
  assert.equal(magPubliceren({ ...woord, kop: "Een dagelijks raadspel op internet" }), false, "ook via de bronlink");
});
await t("echt nieuws over spellen, prijsvragen en uitgevers blijft staan", () => {
  for (const [titel, link] of nieuws) {
    const href = link || "https://www.nu.nl/media/1/artikel.html";
    assert.equal(isPromotie(titel, href, "Speel hier ook onze dagelijkse puzzel."), false, titel);
    assert.equal(magPubliceren({ ...nederlands, kop: titel, bronnen: [{ site: "NU.nl", href }] }), true, titel);
  }
});

const feed = "https://www.nu.nl/rss/Algemeen";
const entries = [
  { t: "Raad jij het woord van de dag?", l: woord.bronnen[0].href },
  { t: "Speel elke dag het woordspel Het Woord", l: "https://www.nu.nl/uitgelicht/2/speel.html" },
  { t: "NU.nl stopt met woordspel Het Woord na drie jaar", l: "https://www.nu.nl/media/3/nu-stopt-met-woordspel.html" },
];

await t("Worker filtert promotie bij ophalen en vóór het clusteren", async () => {
  const oud = globalThis.fetch;
  try {
    const xml = "<rss><channel>" + entries.map((e) => "<item><title>" + e.t + "</title><link>" + e.l + "</link><pubDate>" + new Date(nu).toUTCString() + "</pubDate><description>Beschrijving van het bericht.</description></item>").join("") + "</channel></rss>";
    globalThis.fetch = (async () => new Response(xml, { status: 200, headers: { "content-type": "application/rss+xml" } })) as typeof fetch;
    const r = await runJob({ url: feed, kind: "feed" }, nu - 3600e3);
    assert.deepEqual((r.entries || []).map((e) => e.t), [entries[2].t]);
  } finally { globalThis.fetch = oud; }

  const c: any = {
    R: new Map([[feed, { entries: entries.map((e) => ({ ...e, d: nu, s: "" })) }]]),
    srcFeeds: [{ g: "nl", urls: [feed], s: { id: "nu", naam: "NU.nl", info: "", feeds: [{ url: feed, max: 50 }] } }],
  };
  await kandidaten(c as RunCtx);
  assert.deepEqual(c.cands.map((e: any) => e.t), [entries[2].t]);
});

await t("Worker deelt nieuwe kaarten in op onderwerp en publiceert geen promotie", async () => {
  const lijst: any[] = [parijs, trump, charleroi, poortugaal, woord, nederlands];
  const shown = lijst.map((i) => ({
    key: i.id, cat: i.cat === "auto" ? "nl" : i.cat,
    c: i.bronnen.map((b: any) => ({ cat: "nl", site: b.site, href: b.href, t: b.ft || i.kop, s: i.ai, d: i.t, img: "https://images.example.com/foto.jpg" })),
  }));
  const st: any = { links: {}, sums: {} };
  const c: any = {
    shown, st, buitenL: new Set(), env: {}, now: nu, since: nu - 3600e3,
    opslag: { get: async () => ({}), put: async () => {} }, verwerkYt: () => {}, voegYtToe: () => {},
    sumOf: (k: any) => { const i = lijst.find((x) => x.id === k.key); return { kop: i.kop, ai: i.ai, samenvatting: i.samenvatting, punten: [] }; },
  };
  await fotos(c as RunCtx);
  const cats = Object.fromEntries(c.items.map((i: any) => [i.kop, i.cat]));
  assert.equal(cats[parijs.kop], "buitenland");
  assert.equal(cats[trump.kop], "buitenland");
  assert.equal(cats[charleroi.kop], "buitenland");
  assert.equal(cats[poortugaal.kop], "nl");
  assert.equal(cats[nederlands.kop], "nl");
  assert.equal(cats[woord.kop], undefined);
});

await t("bestaande opgeslagen data wordt bij het uitgeven gecorrigeerd", async () => {
  const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dag, items: [parijs, trump, charleroi, poortugaal, woord, nederlands], filmpjes: [], dumpert: [] };
  const controleer = (j: any) => {
    const cats = Object.fromEntries(j.items.map((i: any) => [i.kop, i.cat]));
    assert.deepEqual(cats, { [parijs.kop]: "buitenland", [trump.kop]: "buitenland", [charleroi.kop]: "buitenland", [poortugaal.kop]: "nl", [nederlands.kop]: "nl" });
    assert.ok(!JSON.stringify(j.hoofdselectie || {}).includes(woord.kop));
  };
  controleer(JSON.parse(await berekenBody(data, null, null, nu)));
  const body = JSON.stringify(data);
  const tag = await etag(body);
  const kv: Record<string, any> = { "data-vooraf": dag + "\n" + tag + " klaar=" + (nu + 600e3) + "\n" + body };
  const r = await dagdata({
    request: new Request("https://nieuwsinkort.nl/data.json", { headers: { "If-None-Match": tag } }),
    env: { ASSETS: { fetch: async () => Response.json(data) }, NIEUWS: { get: async (k: string) => kv[k] ?? null } },
    waitUntil: () => {},
  } as any);
  assert.equal(r.status, 200);
  controleer(await r.json());
});

await t("Nederlandse plaatsen blijven binnenlands nieuws, ook met een buitenlands bijvoeglijk naamwoord", () => {
  for (const kop of ["Brand in Chinees restaurant in Apeldoorn", "Duitse automobilist aangehouden na aanrijding in Deventer", "Brand in Chinees restaurant in Zutphen", "Duitse automobilist aangehouden na aanrijding in Doetinchem"]) {
    for (const href of ["https://www.nu.nl/binnenland/1/x", "https://nos.nl/l/1", "https://www.rtl.nl/boulevard/1/x"]) {
      assert.equal(herindeel({ cat: "nl", kop, bronnen: [{ href }] }).cat, "nl", kop + " " + href);
    }
  }
});

await t("algemene bestuurswoorden houden buitenlands nieuws niet in Nederland", () => {
  for (const kop of ["Brusselse gemeente verhoogt parkeertarieven", "Trump dreigt burgemeester van New York met ingrijpen", "Aardbeving in Nieuw-Zeeland treft ook Amerikaanse toeristen"]) {
    assert.equal(herindeel({ cat: "nl", kop, bronnen: [{ href: "https://www.nu.nl/binnenland/1/x" }] }).cat, "buitenland", kop);
  }
});

await t("opgeslagen bronbeschrijvingen herkennen promotie bij het uitgeven", async () => {
  const promo = {
    ...nederlands, id: "promo-fd", kop: "Een dagelijkse uitdaging voor lezers",
    ai: "De redactie biedt lezers dagelijks een nieuw raadspel aan. Er zijn zes pogingen om de oplossing te vinden.",
    samenvatting: "Lezers kunnen dagelijks woorden raden op de website.",
    bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/uitgelicht/123/nieuwe-woordpuzzel.html", ft: "Onze nieuwe woordpuzzel", fd: "Speel elke dag mee en raad het woord." }],
  };
  assert.equal(isPromotie(promo.bronnen[0].ft, promo.bronnen[0].href, promo.bronnen[0].fd), true);
  assert.equal(magPubliceren(promo), false);
  const echt = {
    ...nederlands, id: "nieuws-fd", kop: "Woordpuzzels worden steeds populairder onder lezers",
    bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/cultuur/124/woordpuzzels.html", ft: "Woordpuzzels populairder", fd: "Onderzoekers zien een toename van het aantal mensen dat puzzelt." }],
  };
  const exclusief = {
    ...nederlands, id: "exclusief", kop: "Exclusief voor abonnees: uitgever verhoogt prijzen na overname",
    bronnen: [{ site: "FD", href: "https://fd.nl/economie/125/uitgever-verhoogt-prijzen", ft: "Exclusief voor abonnees: uitgever verhoogt prijzen na overname" }],
  };
  assert.equal(magPubliceren(echt), true);
  assert.equal(magPubliceren(exclusief), true);
  assert.equal(isPromotie("Exclusief voor abonnees: gratis openbaar vervoer verdwijnt na bezuinigingen"), false);
  assert.equal(isPromotie("Exclusief voor abonnees: win twee kaartjes voor het concert"), true);
  assert.equal(isPromotie("Het Woord: speel de puzzel van vandaag"), true);
  assert.equal(isPromotie("Het Woord: onderzoekers bestuderen populariteit van woordspellen"), false);
  assert.equal(isPromotie("Win twee kaartjes voor het concert"), true);
  const data = { gegenereerd: new Date(nu - 60e3).toISOString(), datum: dag, items: [promo, echt, exclusief], filmpjes: [], dumpert: [] };
  const uit = JSON.parse(await berekenBody(data, null, null, nu));
  assert.deepEqual(uit.items.map((i: any) => i.id).sort(), ["exclusief", "nieuws-fd"]);
});

await t("nationaliteit met een buitenlandse gebeurtenisplaats blijft Buitenland", () => {
  const bronnen = [{ href: "https://www.nu.nl/binnenland/1/x" }];
  for (const g of [
    { kop: "Duitse toeristen omgekomen bij ongeluk in Lyon", samenvatting: "Het ongeluk gebeurde in Lyon, Frankrijk." },
    { kop: "Amerikaanse soldaten aangekomen in Polen" },
    { kop: "Duitse regering kondigt nieuwe maatregelen aan" },
    { kop: "Chinese toeristen gewond bij brand in Rome" },
    { kop: "21 doden door verdrukking bij concert van Franse rapper in Kameroen" },
  ]) assert.equal(herindeel({ cat: "nl", ...g, bronnen }).cat, "buitenland", g.kop);
});

await t("plaatsaanhef en gelijknamige buitenlandse steden worden onderscheiden", () => {
  const bronnen = [{ href: "https://www.nu.nl/binnenland/1/x" }];
  for (const kop of ["Doetinchem: Duitse automobilist aangehouden na aanrijding", "Brand in Chinees restaurant in Bergen op Zoom", "Brand in Chinees restaurant in Apeldoorn, Duitse politie helpt", "Belgische automobilist aangehouden na aanrijding in Deurne (Noord-Brabant)", "Groningse universiteit stopt samenwerking met Israël", "Haarlemse musea tonen Franse kunst", "Zutphense politie houdt Duitse verdachte aan"]) {
    assert.equal(herindeel({ cat: "nl", kop, bronnen }).cat, "nl", kop);
  }
  for (const kop of ["Duitse politie onderzoekt aanslag in Essen", "Noorse politie arresteert verdachte in Bergen", "Edelmetalen stijgen na nieuwe importheffingen van Trump", "Italiaanse politie onderzoekt explosie in Napels", "Zwitserse politie arresteert verdachte in Zurich"]) {
    assert.equal(herindeel({ cat: "nl", kop, bronnen }).cat, "buitenland", kop);
  }
});

console.log(n + " tests geslaagd");
