import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vergelijkDagrangorde } from "../../src/dagrangorde";

const fixtures = "tests/fixtures/1616";
const respons = `${fixtures}/respons-2912-1130.json`;
const browser = JSON.parse(readFileSync(`${fixtures}/browser-2912-1130.json`, "utf8"));
const tabel = JSON.parse(readFileSync(`${fixtures}/dubbel-tabel.json`, "utf8"));
const ochtend = "2026-12-29-1130", middag = "2026-12-29-1215";
const groepen = (tijd: string) => ({
  groepen: [tabel.samen.find((geval: { naam: string }) => geval.naam === `p9 echte kaarten ${tijd}`).kaarten
    .map((kaart: { id: string }) => kaart.id)],
});
const map = mkdtempSync(join(tmpdir(), "dagrangorde-1624-"));
const pad = join(map, "groepen.json");
const schrijf = (opnamen: object) => writeFileSync(pad, JSON.stringify({ opnamen }));
const draai = (bestand: string, ...args: string[]) => spawnSync(
  process.execPath, ["scripts/vergelijk-dagrangorde.mjs", bestand, ...args], { encoding: "utf8" },
);
const uitvoer = (bestand: string, ...args: string[]) => {
  const run = draai(bestand, ...args);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
};
const verwachtFout = (patroon: RegExp, ...args: string[]) => {
  const run = draai(respons, ...args);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, patroon);
};
const groepVlag = `--groepen=${pad}`;

try {
  const basis = uitvoer(respons, `--tijd=${browser.tijd}`);
  assert.equal(basis.opname1608, null);
  assert.equal(basis.huidigeHome.mobiel.ids[1], "47rnyeer");
  assert.equal(basis.huidigeHome.desktop.ids[1], "2yyxhbvi");
  for (const formaat of ["mobiel", "desktop"]) {
    assert.deepEqual(basis.huidigeHome[formaat], {
      ids: browser[formaat].slice(0, 15), woorden: 731, leestijdMinuten: 3.18, laatsteId: "13xvbgr6",
    });
  }

  const dag = JSON.parse(readFileSync(respons, "utf8"));
  const opgeslagen = dag.hoofdselectie;
  assert.deepEqual(basis.huidigeHoofdselectie, {
    ids: opgeslagen.items.map((kaart: { id: string }) => kaart.id),
    woorden: opgeslagen.woorden, tekort: opgeslagen.tekort, laatsteId: opgeslagen.items.at(-1).id,
  });
  assert.equal(basis.essentieleVerhalen, null);
  const selectiePad = join(map, "selectie.json");
  const toegevoegd = dag.items.find((kaart: { id: string }) => kaart.id === basis.score.ids[0]);
  writeFileSync(selectiePad, JSON.stringify({ ...dag, hoofdselectie: {
    items: [toegevoegd, opgeslagen.items[0]], woorden: 99, tekort: 8,
  } }));
  const aangepasteSelectie = uitvoer(selectiePad, `--tijd=${browser.tijd}`);
  assert.deepEqual(aangepasteSelectie.huidigeHoofdselectie, {
    ids: [toegevoegd.id, opgeslagen.items[0].id], woorden: 99, tekort: 8, laatsteId: opgeslagen.items[0].id,
  });
  assert.ok(basis.verschil.scoreNietInHuidig.includes(toegevoegd.id));
  assert.ok(!aangepasteSelectie.verschil.scoreNietInHuidig.includes(toegevoegd.id));

  const zichtbaar = dag.items.find((kaart: { id: string }) => kaart.id === basis.huidigeHome.mobiel.ids[0]);
  const gedeeld = join(map, "gedeeld-id.json");
  writeFileSync(gedeeld, JSON.stringify({ ...dag, items: [...dag.items, {
    ...zichtbaar, t: zichtbaar.t - 86400e3, samenvatting: `${"Oude tekst ".repeat(200).trim()}.`,
  }] }));
  assert.deepEqual(uitvoer(gedeeld, `--tijd=${browser.tijd}`).huidigeHome, basis.huidigeHome);

  for (const opnamen of [{ [ochtend]: groepen("11:30"), [middag]: groepen("12:15") },
    { [middag]: groepen("12:15"), [ochtend]: groepen("11:30") }]) {
    schrijf(opnamen);
    verwachtFout(/Meerdere #1608-opnamen.*--opname=/, groepVlag, "--tijd=2026-12-29T17:45:13+01:00");
    verwachtFout(/opgegeven #1608-opname staat niet/, groepVlag, "--opname=ontbreekt");
    const uit = uitvoer(respons, groepVlag, `--opname=${ochtend}`);
    assert.equal(uit.opname1608, ochtend);
    assert.equal(uit.gebeurtenissen1608, 1);
    assert.equal(uit.kandidaten, basis.kandidaten - 2);
    assert.ok(uit.rangorde.some((kaart: { id: string }) => kaart.id === "0jkcp39h"));
    assert.deepEqual(uit.huidigeHome, basis.huidigeHome);
    assert.ok(uit.score.ids.includes("0jkcp39h"));
    for (const [scherm, verschil] of [["mobiel", "homeMobiel"], ["desktop", "homeDesktop"]]) {
      assert.ok(uit.huidigeHome[scherm].ids.includes("47rnyg36"));
      assert.ok(!uit.huidigeHome[scherm].ids.includes("0jkcp39h"));
      assert.ok(!uit.verschil[verschil].scoreNietInHome.includes("0jkcp39h"));
      assert.ok(!uit.verschil[verschil].homeNietInScore.includes("47rnyg36"));
    }

    const andereOpname = uitvoer(`${fixtures}/bankkaarten-1608-1215.json`, groepVlag, `--opname=${middag}`);
    assert.equal(andereOpname.opname1608, middag);
    assert.equal(andereOpname.gebeurtenissen1608, 1);
    assert.equal(andereOpname.kandidaten, 5);
    assert.equal(andereOpname.rangorde.find((kaart: { id: string }) => kaart.id === "0jkcp39h").uitgevers, 7);
  }

  // De opgenomen #1608-groep gaat over de bankstoring. Voeg een expliciete groep voor de cavacijfers toe.
  const cava = ["463do0by", "54d36qq0"];
  const bankgroepen: string[][] = groepen("11:30").groepen;
  assert.ok(cava.every((id) => !bankgroepen.flat().includes(id)));
  const nu = Date.parse(browser.tijd);
  const scoreBank = vergelijkDagrangorde(dag.items, nu, bankgroepen);
  const omgekeerd = vergelijkDagrangorde([...dag.items].reverse(), nu, bankgroepen.map((groep) => [...groep].reverse()));
  assert.equal(scoreBank.groepssleutels.get("47rnyg36"), "0jkcp39h");
  assert.deepEqual(omgekeerd.groepssleutels, scoreBank.groepssleutels);
  assert.deepEqual(omgekeerd.score, scoreBank.score);
  assert.deepEqual(omgekeerd.tijdvolgorde, scoreBank.tijdvolgorde);
  for (const selectie of [scoreBank.score, scoreBank.tijdvolgorde]) {
    const sleutels = selectie.ids.map((id) => scoreBank.groepssleutels.get(id));
    assert.equal(new Set(sleutels).size, selectie.ids.length);
  }
  const bank = uitvoer(respons, groepVlag, `--opname=${ochtend}`);
  assert.deepEqual(bank.score.ids.filter((id: string) => cava.includes(id)).sort(), cava);
  const drukVlag = "--beoordeling=tests/fixtures/1624/beoordeling-druk.json";
  // De twee kaart-ID’s van de bankstoring tellen als één gebeurtenis.
  schrijf({ [ochtend]: groepen("11:30") });
  const drukRapport = uitvoer(respons, groepVlag, drukVlag);
  const druk = drukRapport.essentieleVerhalen;
  assert.equal(druk.dagtype, "druk");
  assert.equal(druk.totaal, 2);
  assert.ok(drukRapport.kandidaten > 15);
  assert.deepEqual(druk.score, { aantal: 1, ids: ["b6cslrle"] });
  assert.deepEqual(druk.tijdvolgorde, { aantal: 1, ids: ["0jkcp39h"] });
  assert.deepEqual(druk.homeMobiel, { aantal: 0, ids: [] });
  assert.deepEqual(druk.homeDesktop, druk.homeMobiel);
  assert.deepEqual(druk.huidigeHoofdselectie, druk.tijdvolgorde);
  verwachtFout(/meettijdstip in de beoordeling moet overeenkomen/, drukVlag, `--tijd=${browser.tijd}`);

  const rustigPad = "tests/fixtures/1624/respons-3012-ochtend.json";
  const rustigVlag = "--beoordeling=tests/fixtures/1624/beoordeling-rustig.json";
  const rustigRapport = uitvoer(rustigPad, rustigVlag);
  const rustig = rustigRapport.essentieleVerhalen;
  assert.equal(rustig.dagtype, "rustig");
  assert.equal(rustig.totaal, 2);
  assert.equal(rustigRapport.kandidaten, 27);
  assert.ok(rustigRapport.kandidaten < drukRapport.kandidaten);
  assert.deepEqual(rustig.score, { aantal: 0, ids: [] });
  assert.deepEqual(rustig.tijdvolgorde, { aantal: 2, ids: ["6uxslakd", "499v172q"] });
  assert.deepEqual(rustig.huidigeHoofdselectie, rustig.tijdvolgorde);
  assert.deepEqual(rustig.homeMobiel, { aantal: 1, ids: ["499v172q"] });
  assert.deepEqual(rustig.homeDesktop, rustig.homeMobiel);
  for (const id of rustig.tijdvolgorde.ids) {
    assert.ok(rustigRapport.rangorde.some((kaart: { id: string }) => kaart.id === id));
  }
  assert.equal(rustigRapport.score.laatsteId, "dkxe5d8h");
  assert.equal(rustigRapport.tijdvolgorde.laatsteId, "2ej8a1c1");

  const zonderSelectiePad = join(map, "zonder-selectie.json");
  writeFileSync(zonderSelectiePad, JSON.stringify({ ...dag, hoofdselectie: undefined }));
  const zonderSelectie = uitvoer(zonderSelectiePad, groepVlag, drukVlag);
  assert.equal(zonderSelectie.huidigeHoofdselectie, null);
  assert.equal(zonderSelectie.verschil.scoreNietInHuidig, null);
  assert.equal(zonderSelectie.verschil.huidigNietInScore, null);
  assert.equal(zonderSelectie.essentieleVerhalen.huidigeHoofdselectie, null);

  schrijf({ [ochtend]: { groepen: [...bankgroepen, [...cava].reverse()] } });
  const metCava = uitvoer(respons, groepVlag, `--opname=${ochtend}`);
  assert.equal(metCava.kandidaten, bank.kandidaten - 1);
  assert.equal(metCava.rangorde.find((kaart: { id: string }) => kaart.id === cava[0]).uitgevers, 3);
  assert.deepEqual(metCava.score.ids.filter((id: string) => cava.includes(id)), [cava[0]]);
  assert.deepEqual(metCava.huidigeHome, bank.huidigeHome);

  schrijf({ [ochtend]: groepen("11:30"), "2026-12-28": { groepen: [] } });
  assert.equal(uitvoer(respons, groepVlag).opname1608, ochtend);
  verwachtFout(/Geen #1608-opname voor 2026-12-30.*--opname=/, groepVlag, "--tijd=2026-12-29T23:30:00Z");
  schrijf({ [ochtend]: { groepen: [null] } });
  verwachtFout(/geen geldige groepenlijst/, groepVlag);
  verwachtFout(/Gebruik:/, `--opname=${ochtend}`);
} finally {
  rmSync(map, { recursive: true, force: true });
}

// De extra link mag het echte document-ID uit de Rechtspraak-feed niet verdringen.
const feed = readFileSync("tests/fixtures/1615/rechtspraak.xml", "utf8");
const href = feed.match(/href="([^"]+ECLI:NL:GHARL:2026:7800)"/)?.[1];
assert.ok(href);
const bron = (href: string) => ({ site: "Rechtspraak", href });
const nu = Date.parse("2026-12-29T11:30:00+01:00");
const uitspraak = {
  id: "uitsp001", officieel: true, geverifieerd: true, t: nu, cat: "nl",
  kop: "Hof beslist over een vordering", ai: "Het hof heeft de zaak behandeld.",
  samenvatting: "De uitspraak is deze ochtend gepubliceerd.",
  bronnen: [bron(href)],
};
const tweede = {
  ...uitspraak, id: "uitsp002", kop: "Uitspraak in hoger beroep gepubliceerd",
  bronnen: [bron(href.replace("uitspraken.rechtspraak.nl/details", "data.rechtspraak.nl/uitspraken/content"))],
};
const geldig = vergelijkDagrangorde([uitspraak, tweede], nu);
assert.deepEqual(geldig.score.ids, [uitspraak.id]);
for (const id of ["ECLI:ONGELDIG", "ECLI:NL:GHARL:26:7800", "ECLI:NL:GHARL:2026:7800:EXTRA", "ECLI:NL:GHARL:2026:"]) {
  const extra = bron(`https://uitspraken.rechtspraak.nl/details?id=${encodeURIComponent(id)}`);
  for (const bronnen of [[extra, ...tweede.bronnen], [...tweede.bronnen, extra]]) {
    const uit = vergelijkDagrangorde([{ ...tweede, bronnen }, uitspraak], nu);
    assert.equal(uit.kandidaten, 1);
    assert.deepEqual(uit.groepssleutels, geldig.groepssleutels);
    assert.deepEqual(uit.score, geldig.score);
    assert.deepEqual(uit.tijdvolgorde, geldig.tijdvolgorde);
  }
}
