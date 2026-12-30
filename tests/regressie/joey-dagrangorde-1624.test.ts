import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  const bank = uitvoer(respons, groepVlag, `--opname=${ochtend}`);
  assert.deepEqual(bank.score.ids.filter((id: string) => cava.includes(id)).sort(), cava);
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
