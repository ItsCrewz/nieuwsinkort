import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scoor, vergelijkDagrangorde, woordenVan } from "../../src/dagrangorde";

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
const meetgroepen = "--groepen=tests/fixtures/1624/gebeurtenissen.json";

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
  const rtl = basis.rangorde.find(({ id }: { id: string }) => id === "ayec1cf6");
  assert.equal(rtl.uitgevers, 1);
  assert.equal(rtl.delen.bevestiging, 0.3);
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
    assert.ok(uit.rangorde.some((kaart: { id: string }) => kaart.id === "47rnyg36"));
    assert.deepEqual(uit.huidigeHome, basis.huidigeHome);
    assert.ok(uit.score.ids.includes("47rnyg36"));
    for (const [scherm, verschil] of [["mobiel", "homeMobiel"], ["desktop", "homeDesktop"]]) {
      assert.ok(uit.huidigeHome[scherm].ids.includes("47rnyg36"));
      assert.ok(!uit.huidigeHome[scherm].ids.includes("0jkcp39h"));
      assert.ok(!uit.verschil[verschil].scoreNietInHome.includes("47rnyg36"));
      assert.ok(!uit.verschil[verschil].homeNietInScore.includes("47rnyg36"));
    }

    const andereOpname = uitvoer(`${fixtures}/bankkaarten-1608-1215.json`, groepVlag, `--opname=${middag}`);
    assert.equal(andereOpname.opname1608, middag);
    assert.equal(andereOpname.gebeurtenissen1608, 1);
    assert.equal(andereOpname.kandidaten, 5);
    assert.equal(andereOpname.rangorde.find((kaart: { id: string }) => kaart.id === "9v7viuib").uitgevers, 7);
  }

  // Controleer de oorspronkelijke #1608-groep en gebruik de beoordeelde groepen voor de meting.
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
  const drukVlag = "--beoordeling=tests/fixtures/1624/beoordeling-druk.json";
  const drukRapport = uitvoer(respons, meetgroepen, drukVlag);
  for (const selectie of [drukRapport.score, drukRapport.tijdvolgorde]) {
    assert.ok(selectie.ids.filter((id: string) => cava.includes(id)).length <= 1);
  }
  assert.deepEqual(drukRapport.score.ids.filter((id: string) => cava.includes(id)), [cava[1]]);
  assert.equal(drukRapport.rangorde.filter(({ id }: { id: string }) => cava.includes(id)).length, 1);
  assert.equal(drukRapport.rangorde.find(({ id }: { id: string }) => id === cava[1]).uitgevers, 3);
  assert.deepEqual(drukRapport.huidigeHome, basis.huidigeHome);
  const druk = drukRapport.essentieleVerhalen;
  assert.equal(druk.dagtype, "druk");
  assert.equal(druk.totaal, 7);
  assert.equal(drukRapport.kandidaten, 159);
  assert.deepEqual(druk.score, { aantal: 3, ids: ["229q50yt", "5pi7vmpq", "8yeckwhi"] });
  assert.deepEqual(druk.tijdvolgorde, { aantal: 5, ids: ["47rnyg36", "0uumof1n", ...druk.score.ids] });
  assert.deepEqual(druk.homeMobiel, { aantal: 4, ids: ["0uumof1n", ...druk.score.ids] });
  assert.deepEqual(druk.homeDesktop, druk.homeMobiel);
  assert.deepEqual(druk.huidigeHoofdselectie, druk.tijdvolgorde);
  assert.equal(drukRapport.score.laatsteId, "bg7t3rof");
  assert.equal(drukRapport.tijdvolgorde.laatsteId, "1udt8npd");
  verwachtFout(/meettijdstip in de beoordeling moet overeenkomen/, drukVlag, `--tijd=${browser.tijd}`);

  const rustigPad = "tests/fixtures/1624/respons-3012-ochtend.json";
  const rustigVlag = "--beoordeling=tests/fixtures/1624/beoordeling-rustig.json";
  const rustigRespons = readFileSync(rustigPad, "utf8");
  const rustigeDag = JSON.parse(rustigRespons);
  const rustigeBrowser = JSON.parse(readFileSync("tests/fixtures/1624/browser-3012-ochtend.json", "utf8"));
  assert.equal(rustigeBrowser.responsSha256, createHash("sha256").update(rustigRespons).digest("hex"));
  assert.equal(rustigeBrowser.tijd, rustigeDag.gegenereerd);
  assert.equal(rustigeDag.items.length, 133);
  assert.equal(rustigeDag.hoofdselectie.items.length, 15);
  const techCrunch = rustigeDag.items.find((kaart: { id: string }) => kaart.id === "a1foldqn");
  assert.ok(techCrunch);
  const [techBron] = techCrunch.bronnen;
  for (const site of ["Hacker News", "Hacker News alt"]) {
    const doorverwijzing = { site, href: `${techBron.href}?utm_source=hackernews` };
    const kaart = { ...techCrunch, bronnen: [techBron, doorverwijzing] };
    for (const score of [scoor(kaart, Date.parse(rustigeBrowser.tijd)),
      vergelijkDagrangorde([kaart], Date.parse(rustigeBrowser.tijd)).rangorde[0]]) {
      assert.equal(score.uitgevers, 1);
      assert.equal(score.delen.bevestiging, 0.3);
    }
  }
  const rustigRapport = uitvoer(rustigPad, meetgroepen, rustigVlag);
  assert.deepEqual(rustigRapport.huidigeHoofdselectie, {
    ids: rustigeDag.hoofdselectie.items.map((kaart: { id: string }) => kaart.id),
    woorden: 658, tekort: 0, laatsteId: "1klnlzov",
  });
  for (const formaat of ["mobiel", "desktop"]) {
    assert.deepEqual(rustigRapport.huidigeHome[formaat], {
      ids: rustigeBrowser[formaat].slice(0, 15), woorden: 693, leestijdMinuten: 3.01, laatsteId: "4ril08cp",
    });
  }
  const rustig = rustigRapport.essentieleVerhalen;
  assert.equal(rustig.dagtype, "rustig");
  assert.equal(rustig.totaal, 6);
  assert.equal(rustigRapport.kandidaten, 103);
  assert.deepEqual(rustig.score, { aantal: 3, ids: ["499v172q", "47jfgbai", "ah8ko281"] });
  assert.deepEqual(rustig.tijdvolgorde, {
    aantal: 5, ids: ["6uxslakd", "499v172q", "ah8ko281", "47jf7k49", "0c3gnz7n"],
  });
  assert.deepEqual(rustig.huidigeHoofdselectie, rustig.tijdvolgorde);
  assert.deepEqual(rustig.homeMobiel, { aantal: 4, ids: ["6uxslakd", ...rustig.score.ids] });
  assert.deepEqual(rustig.homeDesktop, rustig.homeMobiel);
  assert.equal(rustigRapport.score.laatsteId, "9edis8w5");
  assert.equal(rustigRapport.tijdvolgorde.laatsteId, "8r4mfilq");

  // Gebruik de opgenomen vuurwerkkaart en simuleer een update die de ontheffingen weglaat.
  const vuurwerk = rustigeDag.items.find((kaart: { id: string }) => kaart.id === "6uxslakd");
  assert.ok(vuurwerk);
  const later = { ...vuurwerk, id: "vuurnieu", t: Date.parse(rustigeDag.gegenereerd),
    ai: "Ongeveer zeventig plekken zijn nu toegestaan voor vuurwerk.",
    samenvatting: "Het aantal plekken waar vuurwerk mag worden afgestoken is gestegen. Er zijn nu ongeveer zeventig locaties.",
  };
  for (const groepen of [[], [[vuurwerk.id, later.id]]]) {
    const vuurwerkUit = vergelijkDagrangorde([vuurwerk, later], later.t, groepen);
    for (const selectie of [vuurwerkUit.score, vuurwerkUit.tijdvolgorde]) {
      assert.deepEqual(selectie.ids, [later.id]);
      assert.deepEqual(selectie.aanvullingen.map(({ tekstId }) => tekstId), [vuurwerk.id]);
      assert.match(selectie.aanvullingen[0].tekst, /Gemeenten hebben ontheffingen verleend op het landelijke vuurwerkverbod/);
    }
  }

  // Dezelfde bron trekt de eerder gemelde noodmaatregel in.
  const ingetrokken = { ...later, bijgewerkt: "09:30",
    ai: "De ontheffingen voor vuurwerk zijn ingetrokken.",
    samenvatting: "De gemeenten trekken de ontheffingen in. Op de eerder aangewezen locaties geldt het landelijke verbod.",
  };
  for (const groepen of [[], [[vuurwerk.id, ingetrokken.id]]]) {
    const uit = vergelijkDagrangorde([vuurwerk, ingetrokken], ingetrokken.t, groepen);
    for (const selectie of [uit.score, uit.tijdvolgorde]) {
      assert.deepEqual(selectie.ids, [ingetrokken.id]);
      assert.deepEqual(selectie.aanvullingen, []);
      assert.equal(selectie.woorden, woordenVan(ingetrokken));
    }
    assert.equal(uit.rangorde[0].delen.impactNederland, scoor(ingetrokken, ingetrokken.t).delen.impactNederland);
  }

  // De intrekking heeft dezelfde publicatietijd, maar is later bijgewerkt.
  const vroegeUpdate = { ...later, id: "vuur0001", bijgewerkt: "09:10" };
  const lateUpdate = { ...ingetrokken, id: "vuur0002" };
  for (const kaarten of [[vroegeUpdate, lateUpdate], [lateUpdate, vroegeUpdate]]) {
    const uit = vergelijkDagrangorde(kaarten, lateUpdate.t);
    for (const selectie of [uit.score, uit.tijdvolgorde]) {
      assert.deepEqual(selectie.ids, [lateUpdate.id]);
      assert.deepEqual(selectie.aanvullingen, []);
      assert.equal(selectie.woorden, woordenVan(lateUpdate));
    }
    assert.ok(uit.rangorde[0].uitleg.includes("bijgewerkt om 09:30"));
  }

  const zonderSelectiePad = join(map, "zonder-selectie.json");
  writeFileSync(zonderSelectiePad, JSON.stringify({ ...dag, hoofdselectie: undefined }));
  const zonderSelectie = uitvoer(zonderSelectiePad, meetgroepen, drukVlag);
  assert.equal(zonderSelectie.huidigeHoofdselectie, null);
  assert.equal(zonderSelectie.verschil.scoreNietInHuidig, null);
  assert.equal(zonderSelectie.verschil.huidigNietInScore, null);
  assert.equal(zonderSelectie.essentieleVerhalen.huidigeHoofdselectie, null);

  schrijf({ [ochtend]: groepen("11:30"), "2026-12-28": { groepen: [] } });
  assert.equal(uitvoer(respons, groepVlag).opname1608, ochtend);
  verwachtFout(/Geen #1608-opname voor 2026-12-30.*--opname=/, groepVlag, "--tijd=2026-12-29T23:30:00Z");
  schrijf({ [ochtend]: { groepen: [null] } });
  verwachtFout(/geen geldige groepenlijst/, groepVlag);
  verwachtFout(/Gebruik:/, `--opname=${ochtend}`);
} finally {
  rmSync(map, { recursive: true, force: true });
}

const nu = Date.parse("2026-12-29T11:30:00+01:00");

// De inkomensvoorwaarde blijft in beide selecties staan, ongeacht welke versie het nieuwste is.
const eersteBericht = {
  id: "regel001", t: nu - 3600e3, cat: "nl", geverifieerd: true,
  kop: "Kabinet kondigt een tegemoetkoming aan", ai: "De regeling gaat in januari in.",
  samenvatting: "De tegemoetkoming is vanaf januari beschikbaar.",
  bronnen: [{ site: "Telegraaf", href: "https://www.telegraaf.nl/nieuws/regeling" }],
};
const bijwerking = {
  ...eersteBericht, id: "regel002", t: nu, bijgewerkt: "11:30",
  samenvatting: "De tegemoetkoming geldt uitsluitend voor huishoudens met een laag inkomen.",
  bronnen: [{ site: "Telegraaf Entertainment", href: "https://www.telegraaf.nl/entertainment/regeling" }],
};
const groep = [eersteBericht.id, bijwerking.id];
for (const kaarten of [[eersteBericht, bijwerking], [bijwerking, eersteBericht]]) {
  const uit = vergelijkDagrangorde(kaarten, nu, [groep]);
  assert.equal(uit.kandidaten, 1);
  assert.equal(uit.groepssleutels.get(bijwerking.id), eersteBericht.id);
  const { plaats, gekozen, ...score } = uit.rangorde[0];
  assert.equal(plaats, 1);
  assert.equal(gekozen, true);
  assert.deepEqual(score, scoor(bijwerking, nu));
  assert.equal(score.delen.bevestiging, 0.3);
  for (const selectie of [uit.score, uit.tijdvolgorde]) {
    assert.deepEqual(selectie.ids, [bijwerking.id]);
    const tekst = kaarten.find(({ id }) => id === selectie.ids[0])!;
    assert.match(tekst.samenvatting, /uitsluitend voor huishoudens met een laag inkomen/);
    assert.equal(selectie.woorden, woordenVan(bijwerking));
    assert.deepEqual(selectie.tekstwissels, []);
  }
}

const metVoorwaarde = { ...eersteBericht, id: bijwerking.id,
  samenvatting: `${eersteBericht.samenvatting} ${bijwerking.samenvatting}`,
};
const zonderInkomensvoorwaarde = { ...eersteBericht, t: nu, bijgewerkt: "11:30" };
for (const kaarten of [[metVoorwaarde, zonderInkomensvoorwaarde], [zonderInkomensvoorwaarde, metVoorwaarde]]) {
  const uit = vergelijkDagrangorde(kaarten, nu, [groep]);
  assert.equal(uit.kandidaten, 1);
  assert.equal(uit.rangorde[0].delen.actualiteit, 1);
  for (const selectie of [uit.score, uit.tijdvolgorde]) {
    assert.deepEqual(selectie.ids, [zonderInkomensvoorwaarde.id]);
    assert.deepEqual(selectie.aanvullingen, [{
      id: zonderInkomensvoorwaarde.id, tekstId: metVoorwaarde.id, tekst: bijwerking.samenvatting,
    }]);
    assert.equal(selectie.woorden, woordenVan(zonderInkomensvoorwaarde) + woordenVan({ samenvatting: bijwerking.samenvatting }));
    assert.deepEqual(selectie.tekstwissels, []);
  }
}

// Een herschreven ingangsdatum laat de inkomensvoorwaarde ongemoeid.
const huurVoorwaarde = "Huurtoeslag is uitsluitend beschikbaar voor huishoudens met een laag inkomen.";
const huurOud = { ...eersteBericht, id: "huur0001", kop: "Kabinet past huurtoeslag aan",
  samenvatting: `De aanvraagtermijn opent begin januari. ${huurVoorwaarde}`,
};
const huurNieuw = { ...huurOud, id: "huur0002", t: nu, bijgewerkt: "11:30",
  samenvatting: "De aanvraagtermijn begint op 15 januari.",
};
const huurgroepen = [[huurOud.id, huurNieuw.id]];
const huurUit = vergelijkDagrangorde([huurNieuw, huurOud], nu, huurgroepen);
for (const selectie of [huurUit.score, huurUit.tijdvolgorde]) {
  assert.deepEqual(selectie.ids, [huurNieuw.id]);
  assert.deepEqual(selectie.aanvullingen, [{ id: huurNieuw.id, tekstId: huurOud.id, tekst: huurVoorwaarde }]);
  assert.equal(selectie.woorden, woordenVan(huurNieuw) + 10);
}
for (const wijziging of [
  "De inkomensvoorwaarde voor huurtoeslag is ingetrokken.",
  "Huurtoeslag is alleen beschikbaar voor huishoudens met een middeninkomen.",
]) {
  const update = { ...huurNieuw, samenvatting: `${huurNieuw.samenvatting} ${wijziging}` };
  const uit = vergelijkDagrangorde([huurOud, update], nu, huurgroepen);
  for (const selectie of [uit.score, uit.tijdvolgorde]) {
    assert.deepEqual(selectie.ids, [update.id]);
    assert.deepEqual(selectie.aanvullingen, []);
    assert.equal(selectie.woorden, woordenVan(update));
  }
}

// De verruimde leeftijdsgrens vervangt de oude grens en laat de inkomensvoorwaarde staan.
const huurVanaf21 = { ...huurOud, samenvatting: `${huurOud.samenvatting} Huurtoeslag is alleen beschikbaar vanaf 21 jaar.` };
const huurVanaf18 = { ...huurNieuw, samenvatting: `${huurNieuw.samenvatting} Ook 18- tot en met 20-jarigen komen in aanmerking voor huurtoeslag.` };
for (const kaarten of [[huurVanaf21, huurVanaf18], [huurVanaf18, huurVanaf21]]) {
  const uit = vergelijkDagrangorde(kaarten, nu, huurgroepen);
  for (const selectie of [uit.score, uit.tijdvolgorde]) {
    assert.deepEqual(selectie.ids, [huurVanaf18.id]);
    assert.deepEqual(selectie.aanvullingen, [{ id: huurVanaf18.id, tekstId: huurVanaf21.id, tekst: huurVoorwaarde }]);
    assert.equal(selectie.woorden, woordenVan(huurVanaf18) + woordenVan({ samenvatting: huurVoorwaarde }));
  }
}

// De extra link mag het echte document-ID uit de Rechtspraak-feed niet verdringen.
const feed = readFileSync("tests/fixtures/1615/rechtspraak.xml", "utf8");
const href = feed.match(/href="([^"]+ECLI:NL:GHARL:2026:7800)"/)?.[1];
assert.ok(href);
const bron = (href: string) => ({ site: "Rechtspraak", href });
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
