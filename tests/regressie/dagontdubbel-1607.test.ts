import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normLink } from "../../src/linknorm";
import { herindeel } from "../../src/regio";
import { metHoofdselectie } from "../../src/dagdata";
import { dagGroepen, dagVergelijker, ontdubbelDag, type DagKaart } from "../../src/dagontdubbel";

import { dagKandidaten, verifieerDag } from "../../worker/src/dagverificatie";

type Kaart = DagKaart & { id: string; cat: string; t: number; bronnen: NonNullable<DagKaart["bronnen"]> };
const snapshots: Record<"1045" | "1115", Kaart[]> = JSON.parse(readFileSync("tests/regressie/fixtures/bankkaarten-1607.json", "utf8"));
const kaart = (id: string, kaarten = snapshots["1045"]) => kaarten.find((i) => i.id === id)!;
const hero = kaart("47rnyg36"), dubbel = kaart("4emnoqdw");
const live = snapshots["1115"], liveHero = kaart(hero.id, live), liveDubbel = kaart(dubbel.id, live);
assert.equal(liveHero.cat, "buitenland");
assert.equal(dubbel.dagDelen?.length, 3);

function permutaties<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, n) =>
    permutaties(items.filter((_, m) => m !== n)).map((rest) => [item, ...rest]));
}

const offline = kaart("2jxi8osr"), ayvens = kaart("0jkcp39h"), tech = kaart("alun5j1l");
const incident = [hero, dubbel, offline, ayvens, tech];
for (const kaarten of Object.values(snapshots)) {
  const hoofd = kaart(hero.id, kaarten), nevenkaart = kaart(dubbel.id, kaarten);
  const storing = incident.map((i) => kaart(i.id, kaarten));
  for (const groep of [[hoofd, nevenkaart], storing]) {
    const links = [...new Set(groep.flatMap((i) => i.bronnen.map((b) => normLink(b.href))))].sort();
    for (const invoer of permutaties(groep)) {
      const uit = metHoofdselectie({ items: invoer }, hoofd.t).items;
      assert.deepEqual(uit.map((i) => i.id), [hoofd.id]);
      assert.equal(uit[0].cat, "nl");
      assert.deepEqual(uit[0].bronnen.map((b) => normLink(b.href)).sort(), links);
      assert.deepEqual(ontdubbelDag(JSON.parse(JSON.stringify(uit))), uit);
    }
  }
  const aparteKaarten = kaarten.filter((i) => !storing.includes(i));
  assert.deepEqual(ontdubbelDag(kaarten).map((i) => i.id).sort(), [hoofd.id, ...aparteKaarten.map((i) => i.id)].sort());
}

// Refs #1608: de volledige replay bevat om 11:30 al een gebundelde hoofdkaart.
const laatste = JSON.parse(readFileSync("tests/regressie/fixtures/bankkaarten-1608-1130.json", "utf8")) as { gegenereerd: string; items: Kaart[] };
const ids = new Set(incident.map((i) => i.id));
const spaargeld = "Klanten van Ayvens en NIBC kunnen niet bij spaargeld";
for (const data of [
  ...Object.values(snapshots).map((items) => ({ items, gegenereerd: new Date(items[0].t).toISOString() })),
  laatste,
]) {
  const uit = metHoofdselectie(data, Date.parse(data.gegenereerd));
  const invoer = data.items.filter((i) => ids.has(i.id));
  const kaarten = (uit.items as Kaart[]).filter((i) => ids.has(i.id));
  const links = [...new Set(invoer.flatMap((i) => i.bronnen.map((b) => normLink(b.href))))].sort();
  assert.deepEqual(kaarten.map((i) => i.id), [hero.id], data.gegenereerd);
  assert.equal(kaarten[0].cat, "nl");
  assert.equal(herindeel(kaarten[0]).cat, "nl", "De kaart blijft bij het laden in Nederland");
  assert.deepEqual(kaarten[0].bronnen.map((b: Kaart["bronnen"][number]) => normLink(b.href)).sort(), links);
  assert.ok([kaarten[0].samenvatting, ...(kaarten[0].punten || []).slice(0, 3)].join(" ").includes(spaargeld));
  for (const id of ["afbi8ofb", "1e1ox74j", "2dkohfmo"]) {
    if (data.items.some((i) => i.id === id)) assert.ok(uit.items.some((i: Kaart) => i.id === id), id);
  }
}

const tweeBanken = {
  cat: "tech", t: hero.t, kop: "Sparen bij twee aanbieders onderbroken",
  ai: "Klanten van NIBC en Ayvens Bank kunnen niet inloggen.",
  samenvatting: "De spaarplatformen zijn uit voorzorg uitgeschakeld.",
};
for (const invoer of permutaties([liveHero, tweeBanken, ayvens])) {
  assert.equal(ontdubbelDag(invoer).length, 1, "Twee gedeelde banken volstaan ook zonder kaart met alle drie de banken");
}
const nieuweNamen: DagKaart[] = [
  { t: hero.t, cat: "tech", kop: "Inlogproblemen houden aan", ai: "Atlas Bank en Delta Bank hebben een cyberincident." },
  { t: hero.t, cat: "buitenland", kop: "Rekeningen zijn tijdelijk onbereikbaar", samenvatting: "Er is een beveiligingsincident bij Delta Bank, Kompas Bank en Atlas Bank." },
];
for (const invoer of permutaties(nieuweNamen)) assert.equal(ontdubbelDag(invoer).length, 1);

const opgeslagen: Kaart = JSON.parse(JSON.stringify(ontdubbelDag([hero, dubbel])[0]));
assert.deepEqual(ontdubbelDag([opgeslagen, offline, ayvens, tech]).map((i) => i.id), [hero.id]);
assert.equal(ontdubbelDag([offline, ayvens]).length, 2, "Deelberichten vereisen een anker op dezelfde dag");
assert.equal(ontdubbelDag([offline, ayvens, { ...hero, t: hero.t - 86400_000 }]).length, 3);

const andereBanken: DagKaart = {
  cat: "nl", t: hero.t,
  kop: "Cyberincident legt digitaal bankieren bij ING en Rabobank plat",
  samenvatting: "Klanten van ING en Rabobank kunnen niet inloggen bij hun bank.",
};
const andereGebeurtenissen: DagKaart[] = [
  { ...andereBanken, cat: "buitenland", kop: "Cyberincident legt digitaal bankieren in Duitsland plat",
    samenvatting: "Klanten van Deutsche Bank kunnen niet inloggen." },
  andereBanken,
  { ...andereBanken, cat: "buitenland", kop: "Cyberaanval treft Duitse vestiging van Ayvens Bank",
    samenvatting: "Bij de Duitse vestiging van Ayvens Bank kunnen klanten niet inloggen." },
  { ...andereBanken, kop: "BNG Bank publiceert jaarcijfers", samenvatting: "De bank behaalde meer winst." },
  { ...andereBanken, kop: "Drie Duitse banken zijn tijdelijk offline door incident",
    ai: "Drie banken in Duitsland zijn offline door een veiligheidsincident." },
  { ...andereBanken, kop: "DigiD is tijdelijk offline door incident",
    samenvatting: "DigiD is in Nederland offline door een veiligheidsincident." },
  { ...offline, ai: "Drie banken in Nederland zijn offline door een veiligheidsincident. Het gaat om ING, Rabobank en ABN AMRO." },
  { ...ayvens, ai: "Ayvens Bank heeft het inloggen voor klanten in Duitsland onmogelijk gemaakt.",
    samenvatting: "Bij de Duitse vestiging kunnen klanten van Ayvens Bank niet inloggen." },
  { ...ayvens, kop: "Ayvens Bank zet inloggen uit na een tweede cyberincident" },
  { ...liveHero, samenvatting: "Door een tweede beveiligingsincident kunnen klanten weer niet inloggen." },
  { ...hero, t: hero.t - 86400_000 },
];
for (const ander of andereGebeurtenissen) {
  for (const invoer of [[...incident, ander], [ander, liveHero, liveDubbel]]) {
    const groepen = dagGroepen(invoer, dagVergelijker(invoer));
    assert.deepEqual(groepen.find((groep) => groep.includes(ander)), [ander], ander.kop);
    assert.ok(groepen.some((groep) => groep.includes(invoer.includes(hero) ? hero : liveHero) &&
      groep.includes(invoer.includes(dubbel) ? dubbel : liveDubbel)), ander.kop);
  }
}

assert.equal(ontdubbelDag([dubbel, { ...hero, feitContext: ["resultaat:goed"] }]).length, 2);

// Twee artikelen met een deelmatch mogen via een overzicht van getroffen banken geen groep vormen.
const brug: DagKaart = {
  cat: "nl", t: hero.t, kop: "Cyberproblemen maken inloggen bij meerdere banken onmogelijk",
  samenvatting: "Bij Ayvens Bank, NIBC en ING kunnen klanten niet inloggen.",
};
const ing = { ...andereBanken, kop: "Klanten van ING kunnen niet inloggen bij de bank",
  samenvatting: "Door een storing bij de bank kunnen klanten van ING niet inloggen." };
const vergelijk = dagVergelijker([hero, brug, ing]);
assert.ok(vergelijk(hero, ing) < 0.9);
for (const invoer of permutaties([hero, brug, ing])) {
  assert.ok(dagGroepen(invoer, dagVergelijker(invoer)).every((groep) => !groep.includes(hero) || !groep.includes(ing)));
}

const gemengd = { ...opgeslagen, dagDelen: [...opgeslagen.dagDelen!, andereBanken] };
assert.equal(ontdubbelDag([gemengd, ayvens]).length, 2, "Een opgeslagen kaart mag geen ander incident meenemen");
assert.equal(ontdubbelDag([{ ...opgeslagen, dagDelen: [...opgeslagen.dagDelen!, { ...ayvens, t: ayvens.t - 86400_000 }] }, offline]).length, 2);

const ingEnNIBC = { ...andereBanken, kop: "Klanten van ING en NIBC getroffen door storing",
  samenvatting: "Bij NIBC en ING kunnen klanten niet inloggen." };
for (const invoer of permutaties([liveHero, ingEnNIBC, brug])) {
  assert.equal(ontdubbelDag(invoer).length, 3, "Een derde kaart verbindt twee verschillende bankgroepen niet");
}

// De locatie, aanvalsvorm en incidentdatum mogen ook bij sterk gelijkende koppen botsen.
const vergelijkbareKop = "Cyberincident legt digitaal bankieren plat";
const meldingen = (a: Omit<DagKaart, "t">, b: Omit<DagKaart, "t">): DagKaart[] => [a, b].map((i) => ({ t: hero.t, cat: "nl", ...i }));
const zelfdeBanken = "Bij ING en Rabobank kunnen klanten niet inloggen.";
const positief = meldingen(
  { kop: vergelijkbareKop, ai: zelfdeBanken },
  { kop: vergelijkbareKop, ai: "Bij ING kunnen klanten niet inloggen." },
);
for (const invoer of permutaties(positief)) {
  assert.ok(dagVergelijker(invoer)(invoer[0], invoer[1]) >= 0.9);
  assert.equal(ontdubbelDag(invoer).length, 1, "Een ontbrekende banknaam mag de gewone woordscore niet blokkeren");
  assert.equal((await verifieerDag(invoer)).length, 1);
}

const algemeen = { kop: vergelijkbareKop + " bij ING en Rabobank", ai: zelfdeBanken };
const phishing = { ...algemeen, ai: zelfdeBanken + " Door phishing zijn de apps offline." };
const ransomware = { ...algemeen, ai: zelfdeBanken + " Door ransomware zijn de apps offline." };
const vraag = async (_sys: string, user: string) => JSON.stringify({
  paren: (JSON.parse(user).paren as string[]).map((id) => ({ id, zelfde: true })),
});
for (const [a, b] of [
  [phishing, ransomware],
  [
    { kop: "Reconstructie van cyberincident bij ING en Rabobank op 5 oktober", ai: "De bankapps lagen uren plat." },
    { kop: "Bankpassen en apps van ING en Rabobank vandaag offline", ai: "Beide banken melden een veiligheidsincident." },
  ],
  [
    { kop: "Cybercriminelen misbruiken namen ING en Rabobank voor valse mails", ai: "De banken waarschuwen voor een phishingcampagne." },
    { kop: "Cyberincident maakt klantgegevens van ING en Rabobank openbaar", ai: "Beide banken onderzoeken welke gegevens zijn gelekt." },
  ],
  [phishing, { ...algemeen, kop: "Datalek bij ING en Rabobank", ai: "De banken onderzoeken de oorzaak." }],
  [
    { ...algemeen, ai: "De bankapps vielen uit door het cyberincident van 5 december." },
    { ...algemeen, ai: "De bankapps vielen uit door het cyberincident van 6 december." },
  ],
  [
    { ...algemeen, ai: "De bankapps vielen uit door het cyberincident in oktober." },
    { ...algemeen, ai: "De bankapps vielen uit door het cyberincident in november." },
  ],
  [
    { ...algemeen, kop: "Cyberincident bij ING en Rabobank in Spanje" },
    { ...algemeen, kop: "Cyberincident bij ING en Rabobank in Italië" },
  ],
  [
    { ...algemeen, kop: "Bankapps ING en Rabobank gisteren offline" },
    { ...algemeen, kop: "Bankapps ING en Rabobank vandaag offline" },
  ],
  [algemeen, { ...algemeen, kop: "Apps van ING en Rabobank opnieuw offline" }],
  [algemeen, { ...algemeen, ai: "Door een tweede incident zijn de bankapps offline." }],
  [algemeen, { ...algemeen, ai: "Na herstel zijn de bankapps uitgevallen." }],
  [
    { kop: "Cyberincident bij Amsterdamse vestigingen van ING en Rabobank", ai: "Door ransomware zijn de rekeningen daar offline." },
    { kop: "Phishingcampagne richt zich op ING en Rabobank in Rotterdam", ai: "De banken signaleren cyberfraude bij hun klanten." },
  ],
  [
    { kop: vergelijkbareKop, ai: `${zelfdeBanken} De storing is in Amsterdam.` },
    { kop: vergelijkbareKop, ai: `${zelfdeBanken} De storing is in Rotterdam.` },
  ],
  [
    { kop: vergelijkbareKop, ai: `${zelfdeBanken} Het gaat om ransomware.` },
    { kop: vergelijkbareKop, ai: `${zelfdeBanken} Het gaat om phishing.` },
  ],
  [
    { kop: "Cyberincident bij ING en Rabobank legt bankieren stil", ai: "Klanten kunnen in Nederland niet inloggen." },
    { kop: "Cyberaanval op ING en Rabobank in Spanje", ai: "De getroffen banken onderzoeken wat er is gebeurd.", samenvatting: zelfdeBanken },
  ],
  [
    { kop: vergelijkbareKop, ai: `Het cyberincident van vorige week legde op maandag de bankapps plat. ${zelfdeBanken}` },
    { kop: vergelijkbareKop, ai: `Een cyberincident legt dinsdag hun bankapps plat. ${zelfdeBanken}` },
  ],
]) {
  for (const paar of permutaties(meldingen(a, b))) {
    assert.equal(dagVergelijker(paar)(paar[0], paar[1]), 0, b.kop + " " + b.ai);
    assert.deepEqual(ontdubbelDag(paar), paar);
    assert.deepEqual(dagKandidaten(paar), []);
    assert.deepEqual(await verifieerDag(paar, { vraag }), paar);
  }
}

const varianten = meldingen(
  { kop: "Inloggen bij ING en Rabobank lukt niet door storing", ai: "De klanten kunnen hun rekening niet openen." },
  { kop: "Inloggen bij ING en Rabobank lukt niet door nieuwe storing", ai: "De klanten kunnen hun rekening niet openen." },
);
for (const paar of permutaties(varianten)) {
  assert.equal(ontdubbelDag(paar).length, 1);
  assert.equal((await verifieerDag(paar, { vraag })).length, 1);
}

for (const invoer of permutaties([...meldingen(phishing, ransomware), { ...algemeen, t: hero.t, cat: "nl" }])) {
  assert.deepEqual(ontdubbelDag(invoer), invoer);
  assert.deepEqual(await verifieerDag(invoer, { vraag }), invoer);
}

const grijzeBrug = [
  { kop: "ING en Rabobank waarschuwen voor phishing na storing", ai: "Door phishing zijn de bankapps offline." },
  { kop: "Klanten kunnen niet inloggen bij ING en Rabobank", ai: "De bankapps van ING en Rabobank zijn offline door een storing." },
  { kop: "ING en Rabobank onderzoeken ransomware na storing", ai: "Door ransomware krijgen klanten geen toegang tot de bankapps." },
].map((i) => ({ ...i, cat: "nl", t: hero.t }));
for (const invoer of permutaties(grijzeBrug)) {
  assert.deepEqual(ontdubbelDag(invoer), invoer);
  assert.equal(dagKandidaten(invoer).length, 2, "De Worker vraagt beide paren met de neutrale kaart");
  assert.deepEqual(await verifieerDag(invoer, { vraag }), invoer);
}

// Er kan nog een grijs paar worden goedgekeurd terwijl een expliciet bankveto geldt.
const grijsFixture = JSON.parse(readFileSync("tests/fixtures/joey/dagontdubbel-algemeen-2512.json", "utf8")) as {
  items: Kaart[]; groepen: { naam: string; ids: string[] }[];
};
const grijsPaar = grijsFixture.items.filter((i) => grijsFixture.groepen.find((g) => g.naam === "nvidia")!.ids.includes(i.id));
for (const invoer of permutaties([...meldingen(phishing, ransomware), ...grijsPaar])) {
  let gevraagd = false;
  const uit = await verifieerDag(invoer, { vraag: (sys, user) => { gevraagd = true; return vraag(sys, user); } });
  assert.equal(gevraagd, true);
  assert.equal(uit.length, 3);
  assert.ok(uit.includes(invoer.find((i) => i.ai === phishing.ai)!));
  assert.ok(uit.includes(invoer.find((i) => i.ai === ransomware.ai)!));
}

for (const veld of ["samenvatting", "ai", "punten"] as const) {
  const [hoofd, deel] = meldingen(
    { kop: "Inloggen bij Ayvens en NIBC onmogelijk door beveiligingsincident",
      ai: "Klanten kunnen hun rekening niet openen.",
      samenvatting: "De apps van beide banken zijn getroffen door een cyberincident en zijn voor onbepaalde tijd buiten gebruik.",
      bronnen: hero.bronnen, punten: ["De banken onderzoeken de oorzaak"] },
    { kop: "Cyberincident legt apps van Ayvens en NIBC stil", ai: "Klanten krijgen geen toegang tot hun rekening.",
      [veld]: veld === "punten" ? [spaargeld] : spaargeld + ". De banken onderzoeken het incident." },
  );
  for (const paar of permutaties([hoofd, deel])) {
    for (const uit of [ontdubbelDag(paar), await verifieerDag(paar, { vraag })]) {
      assert.equal(uit.length, 1);
      assert.equal(uit[0].samenvatting, hoofd.samenvatting);
      assert.ok(uit[0].punten?.slice(0, 3).some((punt) => punt.includes(spaargeld)), veld);
    }
  }
}

const zuivel = meldingen(
  { kop: "China stelt nieuwe importheffing op zuivel in", ai: "China voert een heffing voor Europese zuivel in.",
    bronnen: hero.bronnen.map((b, n) => ({ ...b, href: "https://voorbeeld.nl/buitenland/zuivel-" + n })) },
  { kop: "China stelt nieuwe importheffing op zuivel uit Nederland en Frankrijk in", ai: "China voert een heffing voor Europese zuivel in." },
);
for (const paar of permutaties(zuivel)) {
  for (const uit of [ontdubbelDag(paar), await verifieerDag(paar, { vraag })]) {
    assert.equal(uit.length, 1);
    assert.equal(herindeel({ ...uit[0], cat: uit[0].cat! }).cat, "buitenland");
  }
}

// Twee gedeelde banken plus "cyber" is geen reden om ander nieuws in de storing te laten verdwijnen.
const lopend = { t: hero.t, cat: "nl", kop: "Cyberincident legt inloggen plat bij ING en Rabobank", ai: "Bij ING en Rabobank kunnen klanten niet inloggen." };
for (const [kop, ai] of [
  ["Verdachte cyberaanval ING en Rabobank voor rechter", "De verdachte zou in 2024 een aanval op de banken hebben uitgevoerd."],
  ["OM eist celstraf voor cyberaanval op ING en Rabobank", "Het Openbaar Ministerie eist een celstraf."],
  ["ING en Rabobank investeren miljoenen in cyberbeveiliging", "De banken verhogen hun investeringen."],
  ["DNB test ING en Rabobank op cyberaanvallen", "De toezichthouder test de weerbaarheid van de banken."],
  ["ING en Rabobank waarschuwen voor toename cyberaanvallen", "De banken zien meer aanvallen."],
  ["Kamervragen over cyberaanval op ING en Rabobank", "Kamerleden stellen vragen aan de minister."],
  ["Cyberincident ING en Rabobank kostte vorig jaar miljoenen", "De banken maakten de kosten bekend."],
  ["Kamervragen over storing bij ING en Rabobank", "Kamerleden stellen vragen aan de minister."],
]) {
  for (const paar of permutaties([lopend, { t: hero.t, cat: "nl", kop, ai }])) {
    assert.deepEqual(ontdubbelDag(paar), paar, kop);
    assert.deepEqual(await verifieerDag(paar, { vraag }), paar, kop);
  }
}
// Refs #1627: reacties, sancties en productnieuws over dezelfde banken zijn geen storing.
for (const [kop, ai] of [
  ["ING en Rabobank introduceren offline betalen", "De banken lanceren een nieuwe functie in hun app."],
  ["Consumentenbond eist compensatie van ING en Rabobank na storingen", "De bond wil een vergoeding voor gedupeerde klanten."],
  ["AFM beboet ING en Rabobank om storingen", ""],
]) {
  for (const paar of permutaties([lopend, { t: hero.t, cat: "nl", kop, ai }])) {
    assert.deepEqual(ontdubbelDag(paar), paar, kop);
    assert.deepEqual(await verifieerDag(paar, { vraag }), paar, kop);
  }
}

// Refs #1627: een toezichthouder met "Bank" in de naam is geen getroffen bank.
for (const toezichthouder of ["De Nederlandsche Bank", "De Europese Centrale Bank"]) {
  for (const paar of permutaties(meldingen(
    { kop: "Storing bij ING legt bankapp plat", ai: `Klanten van ING kunnen niet inloggen. ${toezichthouder} volgt de storing.` },
    { kop: "Storing bij ING legt bankapp plat", ai: "Klanten van ING en Rabobank kunnen niet inloggen." },
  ))) {
    assert.equal(ontdubbelDag(paar).length, 1, toezichthouder);
    assert.equal((await verifieerDag(paar, { vraag })).length, 1, toezichthouder);
  }
}

// Refs #1627: een buitenlandse eigenaar of een niet-getroffen bank scheidt dezelfde storing niet.
const cyberKop = "Inloggen bij Ayvens en NIBC mislukt door cyberincident";
const geenToegang = "Klanten van Ayvens en NIBC kunnen niet inloggen.";
const drieBanken = "BNG, NIBC en Ayvens hebben een cyberincident; klanten kunnen niet inloggen.";
for (const [a, b] of [
  ...[
    "Ayvens is onderdeel van het Franse Société Générale.",
    "Ayvens is een dochter van de Franse bank Société Générale.",
    "Het Franse Société Générale is eigenaar van Ayvens.",
  ].map((zin) => [geenToegang, `${geenToegang} ${zin}`]),
  ...[
    "ING, ABN AMRO en Rabobank hebben geen problemen.",
    "ING, ABN AMRO en Rabobank zijn niet getroffen.",
    "Er zijn geen problemen bij ING en Rabobank.",
  ].map((zin) => [drieBanken, `${geenToegang} ${zin}`]),
]) {
  for (const paar of permutaties(meldingen({ kop: cyberKop, ai: a, samenvatting: a }, { kop: cyberKop, ai: b, samenvatting: b }))) {
    for (const uit of [ontdubbelDag(paar), await verifieerDag(paar, { vraag })]) {
      assert.equal(uit.length, 1, b);
      assert.equal(herindeel({ ...uit[0], cat: uit[0].cat! }).cat, "nl", b);
    }
  }
}
// Een buitenlandse dochter is wel de plaats van het incident.
for (const paar of permutaties(meldingen(
  { kop: cyberKop, ai: geenToegang },
  { kop: cyberKop, ai: "Klanten van de Duitse dochter van Ayvens en NIBC kunnen niet inloggen." },
))) {
  assert.equal(ontdubbelDag(paar).length, 2);
  assert.equal((await verifieerDag(paar, { vraag })).length, 2);
}

// Refs #1608: live-kaarten van 12:15; vervolgverhalen houden hun eigen kaart.
const middag = JSON.parse(readFileSync("tests/regressie/fixtures/bankkaarten-1608-1215.json", "utf8")) as { gegenereerd: string; items: Kaart[] };
// De losse oproep stond om 12:15 niet meer in de data; neem hem uit de eerdere snapshot mee.
middag.items.push(laatste.items.find((i) => i.id === "afbi8ofb")!);
const storingsIds =["47rnyg36", "9v7viuib", "0jkcp39h", "9wngs7m2", "alun5j1l"];
const storingsKaarten = middag.items.filter((i) => storingsIds.includes(i.id));
const vervolg = middag.items.filter((i) => !storingsIds.includes(i.id));
assert.equal(storingsKaarten.length, 5);
assert.equal(vervolg.length, 5);
const middagLinks = [...new Set(storingsKaarten.flatMap((i) => i.bronnen.map((b) => normLink(b.href))))].sort();
function controleer(uit: Kaart[]) {
  assert.equal(uit.length, 1);
  assert.equal(herindeel(uit[0]).cat, "nl");
  assert.deepEqual(uit[0].bronnen.map((b) => normLink(b.href)).sort(), middagLinks);
  assert.ok(uit[0].punten?.slice(0, 3).includes(spaargeld));
}
for (const invoer of permutaties(storingsKaarten)) controleer(ontdubbelDag(invoer));
for (const invoer of [storingsKaarten, [...storingsKaarten].reverse()]) controleer(await verifieerDag(invoer, { vraag }));
for (const invoer of [middag.items, [...middag.items].reverse()]) {
  // Zonder AI-oordeel; het gemockte "alles hetzelfde" hierboven toetst alleen de storingskaarten.
  for (const uit of [ontdubbelDag(invoer), await verifieerDag(invoer), metHoofdselectie({ items: invoer }, Date.parse(middag.gegenereerd)).items as Kaart[]]) {
    const storing = uit.filter((i) => !vervolg.some((v) => v.id === i.id));
    controleer(storing);
    assert.equal(uit.length, vervolg.length + 1);
  }
}
// Ook met een AI die alles "hetzelfde" noemt, komen vervolgverhalen niet in de storingskaart.
for (const uit of [await verifieerDag(middag.items, { vraag })]) {
  const storing = uit.find((i) => i.bronnen.some((b) => normLink(b.href) === middagLinks[0]))!;
  assert.deepEqual(storing.bronnen.map((b) => normLink(b.href)).sort(), middagLinks);
}

// Zonder actueel signaal verbinden banknamen alleen niet; een grijs paar blijft aan het AI-oordeel.
for (const paar of permutaties([lopend, { t: hero.t, cat: "nl", kop: "ING en Rabobank versterken hun cyberbeveiliging", ai: "De banken nemen extra maatregelen." }])) {
  assert.deepEqual(ontdubbelDag(paar), paar);
}
