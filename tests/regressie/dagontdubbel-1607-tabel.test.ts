// Refs #1608: alle gevallen uit de reviews van #1627, in elke volgorde, in de frontend en via de Worker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gebeurtenisId, gebeurtenisKenmerken } from "../../src/gebeurtenis";
import { merge } from "../../src/dagdata";
import { ontdubbelVerhalen, zelfdeVerhaal } from "../../src/verhaaldubbel";
import { herindeel } from "../../src/regio";
import { herstelDag } from "../../src/schoon";
import { dagVergelijker, ontdubbelDag, type DagKaart } from "../../src/dagontdubbel";
import { verifieerDag } from "../../worker/src/dagverificatie";

type Kaart = DagKaart & { id: string; cat: string; t: number; kop: string; bronnen: NonNullable<DagKaart["bronnen"]> };
const t = Date.parse("2026-12-29T10:00:00Z");
// Een derde element is de samenvatting; standaard is die gelijk aan de uitleg.
type Bericht = [kop: string, ai: string, extra?: Partial<Kaart>];
const kaart = ([kop, ai, extra]: Bericht, n: number): Kaart => ({
  id: "k" + n, cat: "nl", t, kop, ai, samenvatting: ai,
  bronnen: [{ site: "bron" + n, href: "https://voorbeeld.nl/" + n }], ...extra,
});
const vraag = async (_sys: string, user: string) => JSON.stringify({
  paren: (JSON.parse(user).paren as string[]).map((id) => ({ id, zelfde: true })),
});
function permutaties<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, n) =>
    permutaties(items.filter((_, m) => m !== n)).map((rest) => [item, ...rest]));
}

const fixture = (naam: string): { items: Kaart[] } => JSON.parse(readFileSync(`tests/regressie/fixtures/bankkaarten-${naam}.json`, "utf8"));
const eerste = JSON.parse(readFileSync("tests/regressie/fixtures/bankkaarten-1607.json", "utf8")) as Record<string, Kaart[]>;
const middag = fixture("1608-1215").items, halfTwaalf = fixture("1608-1130").items;
for (const opname of [...Object.values(eerste), halfTwaalf, middag]) {
  for (const i of opname) for (const url of [i.beeld, ...(i.beelden || [])].filter(Boolean)) {
    assert.ok(!url?.startsWith("https://images.ad.nl/"), "AD-foto’s met naamsvermelding hebben een neutrale URL");
  }
}
assert.deepEqual(halfTwaalf.map((i) => i.id).sort(), [
  "0jkcp39h", "1e1ox74j", "2dkohfmo", "47rnyg36", "afbi8ofb", "alun5j1l", "dfnpeny5",
], "De fixture bevat precies de bank- en betaalkaarten uit de tabel");

const echt = (ids: string[], items: Kaart[]) => ids.map((id) => items.find((i) => i.id === id)!);
const als = ([kop, ai, extra]: Bericht): Bericht => [kop, ai, extra];

const nietBetalen = "Door een grote storing kunnen klanten van ING niet betalen of inloggen.";
const beide = "Bij ING en Rabobank kunnen klanten niet inloggen.";
const lopend: Bericht = ["Cyberincident legt inloggen plat bij ING en Rabobank", beide];
const cyberKop = "Inloggen bij Ayvens en NIBC mislukt door cyberincident";
const geenToegang = "Klanten van Ayvens en NIBC kunnen niet inloggen.";
const drie = "BNG, NIBC en Ayvens hebben een cyberincident; klanten kunnen niet inloggen.";
const plat = "Cyberincident legt digitaal bankieren plat";

const lopendR5: Bericht = ["Cyberincident legt inloggen plat bij ING en Rabobank", beide];
const positief: [string, Bericht[] | Kaart[]][] = [
  ["r6 achtergrond op 5 oktober", [
    ["Cyberaanval treft ING en Rabobank vandaag", "Klanten kunnen niet inloggen."],
    ["Cyberaanval treft ING en Rabobank", "Klanten kunnen niet inloggen. Ook op 5 oktober waren de banken doelwit van een aanval."],
  ]],
  ["p1 pinnen in de kop", [["Grote storing bij ING treft klanten in heel Nederland", nietBetalen], ["Grote storing bij ING: klanten kunnen niet pinnen", nietBetalen]]],
  ["p2 pinnen na cyberaanval", [["Cyberaanval treft ING en Rabobank", beide], ["Klanten ING en Rabobank kunnen niet pinnen na cyberaanval", "Door een cyberaanval kunnen klanten van ING en Rabobank niet betalen."]]],
  ["p3 inloggen", [["Storing bij ING treft klanten", "Door een storing kunnen klanten van ING niet inloggen."], ["ING-klanten kunnen niet inloggen door storing", "Klanten van ING kunnen door een storing niet inloggen."]]],
  ["p3 betalen", [["Storing bij Rabobank treft klanten", "Door een storing kunnen klanten van Rabobank niet betalen."], ["Rabobank-klanten kunnen niet betalen door storing", "Klanten van Rabobank kunnen door een storing niet betalen."]]],
  ["p3 overmaken", [["Storing bij ING treft klanten", "Door een storing kunnen klanten van ING geen geld overmaken."], ["ING-klanten kunnen geen geld overmaken door storing", "Klanten van ING kunnen door een storing geen geld overmaken."]]],
  ["p3 pinnen zonder storingswoord", [["Storing bij ING treft klanten", nietBetalen], ["ING-klanten kunnen niet pinnen", nietBetalen]]],
  ["p4 gemeente in de kop", [["Storing bij Rabobank legt internetbankieren plat", "Door een storing kunnen klanten van Rabobank niet inloggen."], ["Gemeente Utrecht: Rabobank-storing, inloggen lukt niet", "Door een storing kunnen klanten van Rabobank niet inloggen."]]],
  ...["De Nederlandsche Bank", "De Europese Centrale Bank"].flatMap((toezicht): [string, Bericht[]][] => [
    [`p5 ${toezicht}`, [["Storing bij ING legt bankapp plat", `Klanten van ING kunnen niet inloggen. ${toezicht} volgt de storing.`], ["Storing bij ING legt bankapp plat", "Klanten van ING en Rabobank kunnen niet inloggen."]]],
    [`p5 ${toezicht}, drie banken`, [[cyberKop, `${geenToegang} ${toezicht} volgt het incident.`], [cyberKop, "Klanten van Ayvens, NIBC en BNG kunnen niet inloggen."]]],
  ]),
  ...["Ayvens is onderdeel van het Franse Société Générale.", "Ayvens is een dochter van de Franse bank Société Générale.", "Het Franse Société Générale is eigenaar van Ayvens."]
    .map((zin): [string, Bericht[]] => [`p6 ${zin}`, [[cyberKop, geenToegang], [cyberKop, `${geenToegang} ${zin}`]]]),
  ...["ING, ABN AMRO en Rabobank hebben geen problemen.", "ING, ABN AMRO en Rabobank zijn niet getroffen.", "Er zijn geen problemen bij ING en Rabobank."]
    .map((zin): [string, Bericht[]] => [`p7 ${zin}`, [[cyberKop, drie], [cyberKop, `${geenToegang} ${zin}`]]]),
  ["p8 een of twee banken", [[plat, beide], [plat, "Bij ING kunnen klanten niet inloggen."]]],
  ["p8 nieuwe storing", [["Inloggen bij ING en Rabobank lukt niet door storing", "De klanten kunnen hun rekening niet openen."], ["Inloggen bij ING en Rabobank lukt niet door nieuwe storing", "De klanten kunnen hun rekening niet openen."]]],
  ["p9 echte kaarten 10:45", echt(["47rnyg36", "4emnoqdw"], eerste["1045"])],
  ["p9 echte kaarten 11:15", echt(["47rnyg36", "4emnoqdw"], eerste["1115"])],
  ["p9 echte kaarten 11:30", halfTwaalf.filter((i) => ["47rnyg36", "9v7viuib", "0jkcp39h", "9wngs7m2", "alun5j1l"].includes(i.id))],
  ["p9 echte kaarten 12:15", echt(["47rnyg36", "9v7viuib", "0jkcp39h", "9wngs7m2", "alun5j1l"], middag)],
  ["spaarder: zetel van de bank is geen incidentplaats", [["Storing bij BNG en NIBC", "BNG is gevestigd in Den Haag. Klanten van BNG en NIBC kunnen niet inloggen."], ["Storing bij BNG en NIBC", "Gemeenten in Amsterdam merken dat klanten van BNG en NIBC niet kunnen inloggen."]]],
  ["ontkend datalek is geen type", [["Ddos-aanval legt ING en Rabobank plat", "Door een ddos-aanval kunnen klanten niet inloggen."], ["Aanval legt ING en Rabobank plat", "Klanten kunnen niet inloggen. Er zijn geen aanwijzingen voor een datalek."]]],
  ...((): [string, Bericht[]][] => {
    const a: Bericht = ["Grote storing bij ING treft klanten in heel Nederland", nietBetalen];
    const pin = "Klanten van ING kunnen niet pinnen.";
    return ([
      ["Pinnen lukt niet bij ING", pin],
      ["Klanten kunnen niet pinnen door grote storing", nietBetalen],
      ["Honderdduizenden kunnen niet pinnen bij ING", pin],
      ["ING-klanten kunnen nergens pinnen", pin],
      ["Inloggen bij ING lukt niet", "Klanten van ING kunnen niet inloggen."],
      ["Betalen bij ING lukt niet", "Klanten van ING kunnen niet betalen."],
    ] as Bericht[]).map((b) => [`p10 ${b[0]}`, [a, b]]);
  })(),
  ["p10 pinnen na cyberaanval", [["Cyberaanval treft ING en Rabobank", beide], ["Pinnen lukt niet na cyberaanval", "Klanten van ING en Rabobank kunnen niet pinnen."]]],
  ["p10 gemeente meldt betalen", [["Storing bij Rabobank legt internetbankieren plat", "Door een storing kunnen klanten van Rabobank niet inloggen."], ["Gemeente Utrecht: Rabobank-storing, betalen lukt niet", "Door een storing kunnen klanten van Rabobank niet betalen."]]],
  ...((): [string, Bericht[]][] => {
    const kop = "Storing bij ING treft klanten", ai = "Klanten van ING kunnen niet inloggen.";
    return [
      ["r5 achtergrond vorige maand", [[kop, ai], [kop, `${ai} Vorige maand was er ook een storing.`]]],
      ...["Vorig jaar", "Afgelopen week"].map((wanneer): [string, Bericht[]] =>
        [`r5 achtergrond ${wanneer}`, [lopendR5, [lopendR5[0], `${lopendR5[1]} ${wanneer} waren de banken ook doelwit van een aanval.`]]]),
      ["r5 opnieuw storing", [[kop, ai], [`Opnieuw ${kop[0].toLowerCase()}${kop.slice(1)}`, ai]]],
      ["r5 opnieuw in de uitleg", [[kop, ai], [kop, "Klanten van ING kunnen opnieuw niet inloggen door een storing."]]],
      ["r5 weer offline", [lopendR5, ["De apps van ING en Rabobank zijn weer offline", lopendR5[1]]]],
    ];
  })(),
];

const ander = (naam: string, b: Bericht, a: Bericht = lopend): [string, Bericht[]] => [naam, [a, b]];
const metBanken: Bericht = [plat + " bij ING en Rabobank", beide];
const fraude = (zin: string): Bericht => [metBanken[0], `${beide} ${zin}`];
const hoofd = echt(["47rnyg36"], halfTwaalf)[0];
const metHoofd = (naam: string, i: Kaart): [string, Kaart[]] => [naam, [hoofd, i]];
const negatief: [string, Bericht[] | Kaart[]][] = [
  ["r6 gisteren niet pinnen", [
    ["Grote storing bij ING treft klanten in heel Nederland", "Klanten kunnen sinds vanochtend niet inloggen."],
    ["Klanten konden gisteren niet pinnen bij ING", "De storing was gisteravond verholpen."],
  ]],
  ["r5 gisteren niet pinnen met storingswoord", [
    ["Storing bij ING treft klanten", "Klanten van ING kunnen niet inloggen."],
    ["Klanten konden gisteren niet pinnen door storing bij ING", nietBetalen],
  ]],
  ["r6 ontkenning toegang", [
    ["Journalisten krijgen toegang tot Gaza", "Journalisten mogen voortaan zelfstandig naar Gaza."],
    ["Journalisten krijgen geen toegang tot Gaza", "Journalisten mogen niet zelfstandig naar Gaza."],
  ]],
  ["n1 Amsterdam en Rotterdam", [["Cyberincident bij Amsterdamse vestigingen van ING en Rabobank", "Door ransomware zijn de rekeningen daar offline."], ["Phishingcampagne richt zich op ING en Rabobank in Rotterdam", "De banken signaleren cyberfraude bij hun klanten."]]],
  ["n2 Spanje", [["Cyberincident bij ING en Rabobank legt bankieren stil", "Klanten kunnen in Nederland niet inloggen."], ["Cyberaanval op ING en Rabobank in Spanje", "De getroffen banken onderzoeken wat er is gebeurd.", { samenvatting: beide }]]],
  ["n3 reconstructie", [["Reconstructie van cyberincident bij ING en Rabobank op 5 oktober", "De bankapps lagen uren plat."], ["Bankpassen en apps van ING en Rabobank vandaag offline", "Beide banken melden een veiligheidsincident."]]],
  ["n3 vorig jaar", [["Terugblik op de storing van vorig jaar bij ING en Rabobank", beide], lopend]],
  ["n4 ransomware en phishing", [fraude("Door ransomware zijn de apps offline."), fraude("Door phishing zijn de apps offline.")]],
  ...([
    ["Verdachte cyberaanval ING en Rabobank voor rechter", "De verdachte zou in 2024 een aanval op de banken hebben uitgevoerd."],
    ["OM eist celstraf voor cyberaanval op ING en Rabobank", "Het Openbaar Ministerie eist een celstraf."],
    ["ING en Rabobank investeren miljoenen in cyberbeveiliging", "De banken verhogen hun investeringen."],
    ["DNB test ING en Rabobank op cyberaanvallen", "De toezichthouder test de weerbaarheid van de banken."],
    ["ING en Rabobank waarschuwen voor toename cyberaanvallen", "De banken zien meer aanvallen."],
    ["Kamervragen over cyberaanval op ING en Rabobank", "Kamerleden stellen vragen aan de minister."],
    ["Cyberincident ING en Rabobank kostte vorig jaar miljoenen", "De banken maakten de kosten bekend."],
    ["ING en Rabobank melden jaarcijfers na cyberincident", "De banken behaalden meer winst."],
    ["Kamervragen over storing bij ING en Rabobank", "Kamerleden stellen vragen aan de minister."],
    ["ING en Rabobank versterken hun cyberbeveiliging", "De banken nemen extra maatregelen."],
  ] as Bericht[]).map((b) => ander(`n5 ${b[0]}`, als(b))),
  ...([
    ["ING en Rabobank introduceren offline betalen", "De banken lanceren een nieuwe functie in hun app."],
    ["Consumentenbond eist compensatie van ING en Rabobank na storingen", "De bond wil een vergoeding voor gedupeerde klanten."],
    ["AFM beboet ING en Rabobank om storingen", ""],
    ["Minder storingen bij ING en Rabobank", "Het aantal storingen bij de banken daalde."],
    ["DNB eist van ING en Rabobank betere aanpak van storingen", "De toezichthouder vraagt maatregelen."],
  ] as Bericht[]).map((b) => ander(`n6 ${b[0]}`, als(b))),
  ...["afbi8ofb", "1e1ox74j", "2vwiy0am", "dfnpeny5", "2dkohfmo"].flatMap((id): [string, Kaart[]][] => {
    const i = [...halfTwaalf, ...middag, ...Object.values(eerste).flat()].find((k) => k.id === id);
    return i ? [metHoofd(`n7 ${i.kop}`, i)] : [];
  }),
  ...([
    ["Betalingen gemeente Haarlem vertraagd door storing BNG Bank", "De storing bij BNG Bank raakt de gemeente."],
    ["Gemeenten kunnen niet betalen door storing bij BNG Bank", "Door de storing bij BNG Bank blijven betalingen liggen."],
    ["Daklozen in Amsterdam kunnen niet meer pinnen", "Dit komt door een security incident bij BNG Bank."],
  ] as Bericht[]).map((b) => ander(`n7 ${b[0]}`, als(b), ["Cyberincident legt inloggen plat bij BNG en NIBC", "Bij BNG en NIBC kunnen klanten niet inloggen."])),
  ["n8 Duitse dochter", [[cyberKop, geenToegang], [cyberKop, "Klanten van de Duitse dochter van Ayvens en NIBC kunnen niet inloggen."]]],
  ["n8 Duitsland", [["Cyberincident legt digitaal bankieren in Duitsland plat", "Klanten van Deutsche Bank kunnen niet inloggen."], lopend]],
  ["n9 neutrale kaart als brug", [["ING en Rabobank waarschuwen voor phishing na storing", "Door phishing zijn de bankapps offline."], ["Klanten kunnen niet inloggen bij ING en Rabobank", "De bankapps van ING en Rabobank zijn offline door een storing."], ["ING en Rabobank onderzoeken ransomware na storing", "Door ransomware krijgen klanten geen toegang tot de bankapps."]]],
  ...((): [string, Bericht[]][] => {
    const a: Bericht = ["Grote storing bij ING treft klanten in heel Nederland", nietBetalen];
    const na = "Na de storing bij ING sturen oplichters mails.";
    return ([
      ["Klanten ING gewaarschuwd voor nepmails na storing", na],
      ["ING waarschuwt voor nepmails na storing", na],
      ["Oplichters misbruiken storing bij ING", na],
      ["ING vergoedt schade na storing", "ING betaalt klanten terug na de storing."],
      ["ING compenseert klanten voor storing", "De bank betaalt klanten terug."],
      ["ING biedt excuses aan voor storing", "De bank biedt excuses aan."],
      ["Klachten over ING na storing lopen op", "Klanten klagen over de storing bij ING."],
      ["Topman ING geeft uitleg over storing", "De topman van ING sprak over de storing."],
      ["Rechtszaak tegen ING om storing", "Een klant stapt naar de rechter."],
      ["Kamervragen over storing bij ING", "Kamerleden stellen vragen over de storing bij ING."],
      ["Storing bij ING gisteren kwam door update", "De storing van gisteren bij ING kwam door een update."],
      ["Daklozen in Amsterdam kunnen niet meer pinnen", "De leefgeldpassen van ING werken niet."],
      ["Gemeente Utrecht: storing bij ING vertraagt betalingen", "Door de storing bij ING blijven betalingen liggen."],
    ] as Bericht[]).map((b) => [`n10 ${b[0]}`, [a, b]]);
  })(),
  ...((): [string, Bericht[]][] => {
    const a: Bericht = ["Grote storing bij ING treft klanten in heel Nederland", nietBetalen];
    return ([
      ["ING haalt oude bankapp offline", "ING stopt met de oude app."],
      ["ING zet oude website offline", "De oude website van ING verdwijnt."],
      ["Aandeel ING daalt door storing", "De koers van ING daalde op de beurs."],
      ["Plofkraak legt ING-automaat plat", "Na een plofkraak werkt de geldautomaat van ING niet."],
    ] as Bericht[]).map((b) => [`r5 ${b[0]}`, [a, b]]);
  })(),
  ...["Cyberincident bij ING en Rabobank op 5 oktober", "Door de storing van 3 november lagen ING en Rabobank plat"]
    .map((kop): [string, Bericht[]] => [`r5 oudere datum: ${kop}`, [lopend, [kop, "De apps lagen uren plat."]]]),
  ["r5 na herstel opnieuw offline", [lopend, ["Na herstel opnieuw offline: apps van ING en Rabobank", beide]]],
];

// Andere oorzaak of toekomstig beleid: zonder AI-oordeel nooit samen.
for (const kop of ["Klanten ING kunnen niet pinnen na plofkraak", "Klanten ING kunnen vanaf volgend jaar niet meer pinnen met oude pas"]) {
  const paar = [kaart(["Grote storing bij ING treft klanten in heel Nederland", nietBetalen], 0), kaart([kop, "ING meldt dit."], 1)];
  for (const invoer of permutaties(paar)) assert.equal(ontdubbelDag(invoer).length, 2, kop);
}

// Fixronde 1 voor #1631. De Worker krijgt ook bij twijfel een positief testantwoord.
const bankapp: Bericht = ["Storing bij ING legt de bankapp plat", "Klanten kunnen niet inloggen."];
const lokaal: Bericht = ["ING meldt lokale storing", "Geldautomaten in Utrecht zijn offline door een kapotte router."];
positief.push(
  ["tijd in één kop", [bankapp, ["Storing bij ING legt de bankapp plat sinds 09:00 uur", bankapp[1]]]],
  ["tijd in kop en uitleg met andere notatie", [
    ["Storing bij ING legt de bankapp plat sinds 09:00 uur", bankapp[1]],
    [bankapp[0], "De bankapp is sinds 9.00 uur offline."],
  ]],
  ["achtergrondplaats is geen storingsplaats", [lokaal, [lokaal[0], lokaal[1] + " De leverancier is gevestigd in Groningen."]]],
);
negatief.push(
  ["herstel en uitval", [
    ["ING-klanten hebben weer toegang na storing", "De bankapp werkt weer."],
    ["ING-klanten hebben geen toegang door storing", "De bankapp is nog offline."],
  ]],
  ["bestaand ontkenningsveto vóór ID-match", [
    ["ING meldt geen storing in bankapp", "Klanten kunnen inloggen."],
    ["ING meldt storing in bankapp", "Klanten kunnen niet inloggen."],
  ]],
  ...["betaalt gedupeerden terug", "vergoedt de schade", "stelt klanten schadeloos"].map((werkwoord) =>
    ander(werkwoord, [`ING ${werkwoord} na storing`, "De gedupeerden krijgen hun geld terug."], bankapp)),
  ["verschillende diensten", [
    ["Storing bij ING legt geldautomaten plat", "De geldautomaten zijn defect door een telecomstoring."],
    ["Storing bij ING legt hypotheekportaal plat", "Het hypotheekportaal is offline door een mislukte update."],
  ]],
  ...["eergisteren", "gisteravond"].map((dag) =>
    ander(dag, [`Storing bij ING legde ${dag} de bankapp plat`, "Klanten konden toen niet inloggen."], bankapp)),
  ["verleden dag in uitleg", [bankapp, [bankapp[0], "De bankapp was gisteren offline, maar werkt vandaag weer."]]],
  ["verschillende plaatsen in uitleg", [lokaal, [lokaal[0], lokaal[1].replace("Utrecht", "Groningen")]]],
  ["verschillende tijden aan weerskanten van een neutrale kaart", [
    [bankapp[0] + " sinds 09:00 uur", bankapp[1]], bankapp, [bankapp[0] + " sinds 11:00 uur", bankapp[1]],
  ]],
);

// Fixronde 2 voor #1631.
const uitval: Bericht = ["ING meldt storing in bankapp", "Klanten kunnen niet inloggen."];
for (const kop of [
  "ING ontkent storing in bankapp", "ING weerspreekt berichten over storing in bankapp",
  "Melding dat bankapp van ING offline is, is niet waar",
  "ING meldt einde storing in bankapp", "Storing in bankapp van ING voorbij",
  "Storing in bankapp van ING opgelost", "Dienst van ING hersteld na storing",
  "Bankapp van ING weer beschikbaar", "Klanten van ING hebben weer toegang",
  "ING zegt onderzoek toe naar uitval van bankapp", "ING kondigt evaluatie aan na uitval van bankapp",
  "ING biedt excuses aan voor storing in bankapp", "ING gaat klanten terugbetalen na storing",
  "ING kondigt vergoeding aan na storing in bankapp", "ING krijgt boete na storing in bankapp",
  "Rechtszaak tegen ING na storing in bankapp", "Oproep aan klanten van ING na uitval",
]) {
  negatief.push([kop, [uitval, [kop, uitval[1]]]]);
}
negatief.push(
  ["pinnen door telecomstoring en app door softwarefout", [
    ["Klanten ING kunnen niet pinnen na landelijke telecomstoring", ""],
    ["ING-app offline door softwarefout", ""],
  ]],
  ["botsende oorzaken bij dezelfde dienst", [
    ["ING-app offline door softwarefout", ""], ["ING-app offline door telecomstoring", ""],
  ]],
  ["expliciete betaalterminals en bankapp", [
    ["Betaalterminals van ING offline", ""], ["ING-bankapp offline", ""],
  ]],
  ["verschillende tijden zonder uur met tijdloze kaart", [
    ["ING-app offline sinds 09:00", ""], ["ING-app offline", ""], ["ING-app offline sinds 11:00", ""],
  ]],
  ["verschillende plaatsnamen zonder voorzetsel", [
    ["Geldautomaten Utrecht zijn offline", ""], ["Geldautomaten Groningen zijn offline", ""],
  ]],
);
const amsterdam = { t: Date.parse("2026-12-28T23:15:00Z") };
positief.push(
  ["expliciete Amsterdamse dag is vandaag", [
    ["ING-app offline op 29 december", "", amsterdam], ["ING-app offline vandaag", "", amsterdam],
  ]],
  ["tijd zonder uur naast tijdloze kaart", [
    ["ING-app offline sinds 09:00", ""], ["ING-app offline", ""],
  ]],
);
negatief.push(["dezelfde datum in een vorig jaar", [
  ["ING-app offline op 29 december 2025", "", amsterdam], ["ING-app offline vandaag", "", amsterdam],
]]);
const straat = ["damrak", "kalverstraat", ""].map((naam, n) => kaart([
  uitval[0], uitval[1], { feitContext: naam ? ["straat:" + naam] : [] },
], n));
negatief.push(["opgeslagen straatconflict met neutrale kaart", straat]);
for (const invoer of permutaties(straat)) {
  assert.equal(ontdubbelVerhalen(invoer).length, 3, "Ook Pages houdt neutrale kaarten los bij botsende straten");
}

const gemengd = [
  kaart(["Domtoren stort in", "Omstanders in Utrecht zijn geschrokken.", { feitContext: ["straat:domstraat"] }], 0),
  kaart(["Domtoren stort in tijdens renovatie", "Tijdens werkzaamheden in Utrecht bezwijkt een deel van het gebouw."], 1),
  kaart(["Domtoren stort in tijdens renovatie", "Tijdens werkzaamheden in Utrecht bezwijkt een deel van het gebouw.",
    { feitContext: ["straat:servetstraat"] }], 2),
];
const [oud, neutraal, nieuw] = gemengd;
const vergelijk = dagVergelijker(gemengd);
assert.equal(zelfdeVerhaal({ kop: oud.kop, tekst: oud.ai, tijd: t }, { kop: neutraal.kop, tekst: neutraal.ai, tijd: t }), true);
assert.ok(vergelijk(oud, neutraal) < 0.9 && vergelijk(neutraal, nieuw) >= 0.9);
for (const invoer of permutaties(gemengd)) {
  const uit = ontdubbelVerhalen(invoer);
  assert.ok(uit.every((i) => !i.gebeurtenisId));
}

const nieuweOorzaak = [
  kaart(["Storing bij ING legt de bankapp plat", "Klanten kunnen niet inloggen."], 0),
  kaart(["ING-klanten kunnen niet inloggen door storing", "De bankapp is offline."], 1),
  kaart(["ING-app offline door cyberincident", "Klanten kunnen hun rekening niet openen."], 2),
];

// Fixronde 3 voor #1631.
const idVan = (i: DagKaart) => gebeurtenisId(gebeurtenisKenmerken(i));
const uitvalKaart = kaart(uitval, 0);
for (const [fase, bericht] of [
  ["herstel", ["ING meldt dat klanten weer kunnen inloggen na storing", uitval[1]]],
  ["herstel", [uitval[0], uitval[1], { samenvatting: "Klanten kunnen weer pinnen en betalen." }]],
  ["nasleep", [uitval[0], uitval[1], { samenvatting: "De bank kondigt een onderzoek aan naar de oorzaak." }]],
] satisfies [string, Bericht][]) {
  const update = kaart(bericht, 1);
  assert.equal(gebeurtenisKenmerken(update).type, fase);
  negatief.push([fase + (bericht[2]?.samenvatting || bericht[0]), [uitvalKaart, update]]);
}
for (const tijdstip of [undefined, NaN, 0, Infinity, t - 86400e3]) {
  const zonderDag = kaart([uitval[0], uitval[1], { t: tijdstip }], 1);
  if (tijdstip !== t - 86400e3) assert.equal(idVan(zonderDag), undefined);
  negatief.push([`Geen gedeelde publicatiedag: ${tijdstip}`, [uitvalKaart, zonderDag]]);
}
const storingDoor = (oorzaak: string): Bericht =>
  [uitval[0], uitval[1], { samenvatting: `De app is offline door een ${oorzaak}.` }];
for (const oorzaak of ["stroomstoring", "netwerkstoring", "telecomstoring"]) {
  const a = kaart(storingDoor("softwarefout"), 0), b = kaart(storingDoor(oorzaak), 1);
  assert.match(idVan(a) || "", /\/software$/);
  assert.ok(idVan(b)?.endsWith("/" + oorzaak.replace("storing", "")));
  negatief.push([`softwarefout versus ${oorzaak} in de samenvatting`, [a, b]]);
  negatief.push([`oorzaakloos bericht tussen softwarefout en ${oorzaak}`, [a, b, kaart(uitval, 2)]]);
  positief.push([`ontbrekende oorzaak naast ${oorzaak}`, [uitvalKaart, b]]);
}
const pinUitval: Bericht = ["ING-klanten kunnen niet pinnen", "Pinnen lukt niet door de storing."];
const telecom: Bericht = [pinUitval[0], "Pinnen lukt niet door een telecomstoring."];
assert.equal(gebeurtenisKenmerken(kaart(telecom, 1)).dienst, gebeurtenisKenmerken(kaart(pinUitval, 0)).dienst);
positief.push(["Een telecomoorzaak verandert de dienst niet", [pinUitval, telecom]]);
positief.push(
  ["Herstel en onderzoek in achtergrondzinnen", [uitval, [uitval[0], uitval[1], {
    samenvatting: "Eerder konden klanten weer inloggen. Vorige week kondigde de bank onderzoek aan.",
  }]]],
  ["Geen geld overmaken zonder storingswoord", [[uitval[0], "Klanten kunnen geen geld overmaken."],
    ["Klanten van ING kunnen geen geld overmaken", "Overboeken lukt niet."]]],
  ["Herstel nog uitgesteld", [uitval, [uitval[0], "De bank verwacht dat de storing morgen is opgelost."]]],
  ["Onderzoek naar oplossing tijdens uitval", [uitval, [uitval[0], "De bank doet onderzoek naar een oplossing."]]],
);

const lloyds = ["Duitsland", "Spanje", ""].map((land, n) => kaart([
  "Storing legt bankapp Lloyds plat", "Klanten kunnen niet inloggen.", {
    samenvatting: land ? `Klanten kunnen in ${land} niet inloggen.` : "Klanten kunnen niet inloggen.",
    bronnen: [{ site: "Nieuws", href: "https://voorbeeld.nl/bericht/lloyds" }],
  },
], n));
const ing = [
  kaart(["ING-klanten kunnen niet pinnen", "Klanten kunnen niet pinnen."], 0),
  kaart(["ING offline na cyberincident", "Klanten kunnen niet inloggen."], 1),
  kaart(["ING en Rabobank offline na cyberincident", "Bij beide banken zijn de bankapps offline."], 2),
];
const beperking = "Spoedoverschrijvingen kunnen alleen aan het loket.";
const beperkt = [
  kaart([bankapp[0], bankapp[1], { bronnen: [...ing[0].bronnen, ...ing[1].bronnen] }], 0),
  kaart(["ING-klanten kunnen niet overmaken", beperking], 2),
];
const nibc = [
  kaart(["Storing houdt NIBC offline", "Klanten kunnen niet inloggen.", { cat: "tech" }], 0),
  kaart(["Bankapp bij NIBC offline door storing", "De bankapp is offline.", { cat: "buitenland" }], 1),
];

for (const dedup of [ontdubbelDag<Kaart>, (items: Kaart[]) => verifieerDag(items, { vraag })]) {
  for (const invoer of permutaties(lloyds)) {
    assert.equal((await dedup(invoer)).length, 3, "Een onbekend land kan twee landen niet verbinden");
  }
  const [basis] = await dedup(ing.slice(0, 2));
  assert.match(basis.gebeurtenisId || "", /\/ing\//);
  for (const rij of [ing.slice(0, 2), ing, [structuredClone(basis), ing[2]]]) {
    for (const invoer of permutaties(rij)) {
      const uit = await dedup(invoer);
      assert.equal(uit.length, 1);
      assert.match(uit[0].gebeurtenisId || "", /\/ing\//);
    }
  }
  const [zonderOorzaak] = await dedup(nieuweOorzaak.slice(0, 2));
  assert.match(zonderOorzaak.gebeurtenisId || "", /\/uitval\//);
  for (const rij of [nieuweOorzaak, [structuredClone(zonderOorzaak), nieuweOorzaak[2]]]) {
    for (const invoer of permutaties(rij)) {
      const uit = await dedup(invoer);
      assert.equal(uit.length, 1);
      assert.match(uit[0].gebeurtenisId || "", /\/cyber$/);
    }
  }
  for (const tekst of [beperking, beperking.slice(0, -1), "Overboeken kan pas na identificatie.",
    "Identificatie is verplicht.", "Contant betalen is niet mogelijk.", "Er zijn tijdelijk geen overboekingen."]) for (const invoer of permutaties([
    beperkt[0], { ...beperkt[1], ai: tekst, samenvatting: tekst },
  ])) {
    const uit = await dedup(invoer);
    assert.equal(uit.length, 1);
    const [zichtbaar] = herstelDag({ items: uit }).items;
    assert.ok([zichtbaar.ai, zichtbaar.samenvatting, ...(zichtbaar.punten || [])].some((zin) => zin?.includes(tekst)),
      "De unieke voorwaarde blijft ook na de publicatieopschoning zichtbaar");
    assert.equal(uit[0].bronnen.length, 3);
  }
  for (const invoer of permutaties(nibc)) {
    const uit = await dedup(invoer);
    assert.equal(uit.length, 1);
    assert.equal(uit[0].gebeurtenisLand, "nederland");
    assert.equal(herindeel(uit[0]).cat, "nl");
  }
}

// Een reguliere Pages-merge deelt een link met de al gebundelde Worker-kaart.
const sr = await verifieerDag(nibc);
assert.equal(sr.length, 1);
const [workerKaart] = sr;
const echteKlok = Date.now;
try {
  Date.now = () => t + 3600e3;
  const routine = { ...nibc[1], bronnen: [nibc[1].bronnen[0]], ai: "Spaarders zien een foutmelding bij het openen van hun rekening." };
  assert.equal(herindeel(routine).cat, "buitenland");
  for (const [versie, ouder] of [[{}, false], [{ bijgewerkt: true, geverifieerd: true }, false], [{}, true]] as const) {
    const s = { items: [routine], gegenereerd: new Date(t + 1800e3).toISOString() };
    const h = { items: [{ ...workerKaart, geverifieerd: true, ...versie }], gegenereerd: new Date(t + (ouder ? 900e3 : 3600e3)).toISOString() };
    const { items } = merge(s, h);
    assert.equal(items.length, 1);
    assert.equal(items[0].gebeurtenisId, workerKaart.gebeurtenisId);
    assert.equal(items[0].gebeurtenisLand, "nederland");
    assert.equal(herindeel(items[0]).cat, "nl");
  }
  const voorwaarden = [
    "Identificatie is vereist om over te boeken.",
    "Voor overboeken is identificatie nodig.",
    "Overboeken kan pas na identificatie.",
    "Bij direct levensgevaar moet u 112 bellen.",
    "Gebruik de medicatie alleen op advies van een arts.",
    "De regeling geldt uitsluitend voor meerderjarigen.",
  ];
  for (const invoer of permutaties([
    { ...uitvalKaart, kop: "Storing legt bankapp bij ING plat", geverifieerd: true },
    { ...kaart(["ING-app offline door storing", voorwaarden.join(" ")], 1), geverifieerd: true },
  ])) {
    for (const [bundel] of [ontdubbelDag(invoer), await verifieerDag(invoer, { vraag })]) {
      const routine = { ...uitvalKaart, kop: "ING-klanten zien een foutmelding", geverifieerd: true };
      assert.equal(bundel.bronnen.length, 2);
      assert.notEqual(routine.kop, bundel.kop);
      for (const [basis, uur] of [[routine, bundel], [bundel, routine]]) {
        const s = { items: [basis], gegenereerd: new Date(t + 1800e3).toISOString() };
        const h = { items: [uur], gegenereerd: new Date(t + 3600e3).toISOString() };
        for (const data of [merge(s, h), herstelDag(merge(s, h))]) {
          assert.equal(data.items.length, 1);
          const [zichtbaar] = data.items;
          assert.equal(zichtbaar.gebeurtenisId, bundel.gebeurtenisId);
          for (const zin of voorwaarden) {
            assert.ok([zichtbaar.ai, zichtbaar.samenvatting, ...(zichtbaar.punten || [])].some((tekst) => tekst?.includes(zin)), zin);
          }
        }
      }
    }
  }
} finally {
  Date.now = echteKlok;
}

// Fixronde 4 voor #1631.
const herstelKoppen = [
  "ING-app doet het na storing weer", "ING-app doet het weer", "ING-app werkt weer", "ING-app weer bereikbaar",
];
for (const kop of herstelKoppen) {
  assert.equal(gebeurtenisKenmerken(kaart([kop, ""], 1)).type, "herstel");
  negatief.push(["R4 " + kop, [uitval, [kop, ""]]]);
}
const lopendOnderzoek: Bericht = ["ING onderzoekt de oorzaak terwijl klanten nog steeds niet kunnen inloggen", ""];
assert.equal(gebeurtenisKenmerken(kaart(lopendOnderzoek, 1)).type, "uitval");
positief.push(["R4 onderzoek tijdens uitval", [uitval, lopendOnderzoek]]);
const stroom = storingDoor("stroomstoring");
const software = storingDoor("softwarefout");
const uitgesloten: Bericht = [uitval[0], uitval[1], {
  samenvatting: "De storing komt door een softwarefout. Een stroomstoring is uitgesloten.",
}];
assert.deepEqual(gebeurtenisKenmerken(kaart(uitgesloten, 0)).oorzaken, ["software"]);
negatief.push(["R4 bevestigde stroomstoring naast uitgesloten stroomstoring", [uitgesloten, stroom]]);
positief.push(["R4 uitgesloten oorzaak levert geen veto op", [uitgesloten, software]]);
const meerdere: Bericht = [uitval[0], uitval[1], {
  samenvatting: "De oorzaak is een softwarefout of stroomstoring.",
}];
negatief.push(
  ["R4 meerdere mogelijke oorzaken", [meerdere, software, stroom]],
  ["R4 één mogelijke maar onbevestigde oorzaak", [[uitval[0], uitval[1], {
    samenvatting: "De storing komt mogelijk door een softwarefout.",
  }], software]],
);

function uniekeIds(items: DagKaart[], melding: string) {
  const ids = items.flatMap((i) => i.gebeurtenisId ? [i.gebeurtenisId] : []);
  assert.equal(new Set(ids).size, ids.length, melding);
}
for (const opname of [...Object.values(eerste), halfTwaalf, middag]) {
  const tekst = opname.find((i) => i.id === "9v7viuib")?.dagDelen?.map((i) => i.samenvatting).join(" ");
  if (tekst) assert.match(tekst, /Een woordvoerder van De Nederlandsche Bank/);
  for (const invoer of [opname, [...opname].reverse()]) {
    uniekeIds(ontdubbelDag(invoer), "Livefixture frontend");
    uniekeIds(ontdubbelVerhalen(invoer), "Livefixture Pages");
    uniekeIds(await verifieerDag(invoer), "Livefixture Worker");
  }
}

for (const dedup of [ontdubbelDag<Kaart>, ontdubbelVerhalen<Kaart>, (items: Kaart[]) => verifieerDag(items, { vraag })]) {
  const tweedeKop = "ING-app offline door storing";
  const variant = ([, ai, extra]: Bericht): Bericht => [tweedeKop, ai, extra];
  const botsend = [software, variant(software), stroom, variant(stroom)].map(kaart);
  for (const invoer of permutaties(botsend)) {
    const uit = await dedup(invoer);
    assert.equal(uit.length, 2, "Elke bekende oorzaak vormt haar eigen bundel");
    assert.deepEqual(uit.map((i) => i.gebeurtenisId?.split("/").at(-1)).sort(), ["software", "stroom"]);
    uniekeIds(uit, "R4 twee bundels met verschillende oorzaken");
  }
  const zonderOorzaak = [uitval, variant(uitval)];
  const [basis] = await dedup(zonderOorzaak.map(kaart));
  const oudeKopie = { ...basis, id: "oud", feitContext: ["straat:damrak"] };
  const gewijzigdeKopie = { ...basis, id: "nieuw", feitContext: ["straat:kalverstraat"] };
  for (const invoer of permutaties([oudeKopie, gewijzigdeKopie])) {
    const uit = await dedup(invoer);
    assert.equal(uit.length, 2, "Botsende plaatscontext blijft gescheiden bij een identieke bewaarde sleutel");
    assert.ok(uit.every((i) => i.gebeurtenisId?.includes("#")), "Elke botsende bundel krijgt een kaartanker");
    uniekeIds(uit, "R4 gelijke sleutels uit opslag");
  }
  const [stroomBundel] = await dedup([kaart(stroom, 2), kaart(variant(stroom), 3)]);
  const later = { ...kaart(software, 4), feitContext: ["straat:damrak"] };
  for (const invoer of permutaties([oudeKopie, { ...stroomBundel, feitContext: ["straat:kalverstraat"] }, later])) {
    const uit = await dedup(invoer);
    assert.equal(uit.length, 2);
    assert.deepEqual(uit.map((i) => i.gebeurtenisId?.split("/").at(-1)).sort(), ["software", "stroom"]);
    uniekeIds(uit, "R4 oorzaak toegevoegd in een latere run");
  }
}

// Cybernieuws zonder uitval blijft bij de bestaande herkenning.
const overigeCyberberichten: Bericht[] = [["Cybercriminelen misbruiken namen ING en Rabobank voor valse mails", "De banken waarschuwen voor een phishingcampagne."], ["Cyberincident maakt klantgegevens van ING en Rabobank openbaar", "Beide banken onderzoeken welke gegevens zijn gelekt."]];
const overigeKaarten = overigeCyberberichten.map(kaart);
for (const invoer of permutaties(overigeKaarten)) {
  for (const uit of [ontdubbelDag(invoer), await verifieerDag(invoer, { vraag })]) {
    assert.ok(uit.every((i) => !i.gebeurtenisId));
  }
}

const fouten: string[] = [];
for (const [soort, tabel] of [["samen", positief], ["apart", negatief]] as const) {
  for (const [naam, rij] of tabel) {
    const kaarten = rij.map((b, n) => Array.isArray(b) ? kaart(b, n) : b);
    assert.ok(kaarten.every(Boolean), naam);
    const verwacht = soort === "samen" ? 1 : kaarten.length;
    const uitkomsten = new Set<string>();
    for (const invoer of permutaties(kaarten)) {
      for (const [weg, uit] of [["frontend", ontdubbelDag(invoer)], ["worker", await verifieerDag(invoer, { vraag })]] as const) {
        uniekeIds(uit, `${naam}: ${weg}`);
        if (uit.length !== verwacht) uitkomsten.add(`${weg}: ${uit.length} i.p.v. ${verwacht}`);
        else if (soort === "samen" && herindeel(uit[0]).cat !== "nl") uitkomsten.add(`${weg}: niet in Nederland`);
      }
    }
    if (uitkomsten.size) fouten.push(`${naam}: ${[...uitkomsten].join(", ")}`);
  }
}
assert.deepEqual(fouten, []);
console.log(`dagontdubbel-1607-tabel: ${positief.length} gevallen samen, ${negatief.length} apart`);
