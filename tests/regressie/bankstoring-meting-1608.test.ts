import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Dedup1608 } from "../../src/dagrapport";
import { feitGroepen, type MeetKaart } from "../../src/feitdubbelmeting";

const opnamen: Record<string, MeetKaart[]> = JSON.parse(readFileSync("tests/fixtures/1616/bankkaarten-1607.json", "utf8"));
const uitval = ["0jkcp39h", "2jxi8osr", "47rnyg36", "4emnoqdw", "alun5j1l"];

for (const [tijd, kaarten] of Object.entries(opnamen)) {
  for (const invoer of [kaarten, [...kaarten].reverse()]) {
    const groepen = feitGroepen(invoer);
    assert.deepEqual(groepen.map((groep) => [groep.soort, [...groep.ids].sort()]), [["bankuitval", uitval]], tijd);
  }
}

const lees = (pad: string) => readFileSync(pad, "utf8");
const bundel = pathToFileURL(resolve("scripts/dagrapport-bundel.mjs")).href;
const { laadDagrapport } = await import(bundel) as { laadDagrapport: () => Promise<typeof import("../../src/dagrapport")> };
const { maakDagrapport } = await laadDagrapport();
const map = "tests/fixtures/1616";
const manifest = JSON.parse(lees(`${map}/manifest-2912.json`));
const meting = (respons: string) => ({ respons, sha256: null, kv: {}, browseropname: null });
const historie = maakDagrapport(manifest, {
  "2912-1130": meting(lees(`${map}/respons-2912-1130.json`)),
  "2912-1745": meting(lees(`${map}/respons-2912-1745.json`)),
});
const meetwaarden = (m: { dubbeleFeiten: { overbodig: number; noemer: number } | null }) =>
  [m.dubbeleFeiten?.overbodig, m.dubbeleFeiten?.noemer];
const verwacht = [
  [[6, 197], [1, 28], [1, 28], [3, 66]],
  [[4, 171], [1, 28], [1, 28], [3, 58]],
];
for (const [index, opname] of historie.opnamen.entries()) {
  assert.ok("oppervlakken" in opname);
  const { dagfeed, homeVolledigMobiel, homeVolledigDesktop, nederland } = opname.oppervlakken;
  assert.deepEqual([dagfeed, homeVolledigMobiel, homeVolledigDesktop, nederland].map(meetwaarden), verwacht[index], opname.naam);
}

const pad2512 = "tests/fixtures/joey/dagontdubbel-2512.json";
const respons2512 = lees(pad2512);
const dec25: { gegenereerd: string; groepen: { ids: string[] }[] } = JSON.parse(respons2512);
const labels: Dedup1608 = {
  versie: "handlabels 25 december",
  opnamen: { "2512": { groepen: dec25.groepen.map((groep) => groep.ids) } },
};
const [kerst] = maakDagrapport(
  { versie: 1, opnamen: [{ naam: "2512", respons: pad2512, tijd: dec25.gegenereerd }] },
  { "2512": meting(respons2512) }, labels,
).opnamen;
assert.ok("oppervlakken" in kerst);
assert.deepEqual(meetwaarden(kerst.oppervlakken.dagfeed), [0, 168]);
const bevestigd2512 = kerst.oppervlakken.dagfeed.dedup1608;
assert.ok(typeof bevestigd2512 === "object");
assert.equal(bevestigd2512.groepen.length, 9);
assert.equal(bevestigd2512.overbodig, 17);

// De kaarten en generatietijd komen per bron uit een eigen, geschoonde export.
type Export = { gegenereerd: string; items: { id: string }[] };
const exports1608: Record<string, { openbaar: Export; uur?: Export }> = JSON.parse(lees(`${map}/opnamen-1608.json`));
const vergelijkingen = [
  { naam: "2912-2145", groepen: [["2vwiy0am", "1c8m7ucm", "dfnpeny5"], ["4emnoqdw", "47rnyg36"]], web: [[3, 153], [1, 28], [1, 28], [2, 46]], kv: [[3, 153], [1, 28], [1, 28], [2, 46]], extra: [] },
  { naam: "3012-1230", groepen: [], web: [[0, 243], [0, 28], [0, 28], [0, 81]], kv: [[0, 244], [0, 28], [0, 28], [0, 82]], extra: ["bv6eg7x2"] },
  { naam: "3012-2145", groepen: [["ajxkrkun", "11io4ufr"]], web: [[1, 240], [0, 28], [0, 28], [1, 69]], kv: [[1, 241], [0, 28], [0, 28], [1, 70]], extra: ["47kvm5ul"] },
  { naam: "3112-2200", groepen: [["7moibxwa", "3ee6xnki", "ajdp7jt4"]], web: [[2, 214], [0, 28], [0, 28], [1, 54]], kv: [[2, 215], [0, 28], [0, 28], [1, 55]], extra: ["6uroq5e6"] },
  { naam: "3112-2215", groepen: [["7moibxwa", "3ee6xnki", "ajdp7jt4"]], web: [[2, 217], [0, 28], [0, 28], [1, 56]], kv: [[2, 218], [0, 28], [0, 28], [1, 57]], extra: ["6uroq5e6"] },
  { naam: "3112-2230", groepen: [["7moibxwa", "3ee6xnki", "ajdp7jt4"]], web: [[2, 212], [0, 28], [0, 28], [1, 52]], kv: [[2, 213], [0, 28], [0, 28], [1, 53]], extra: ["6uroq5e6"] },
];
const oppervlakNamen = ["dagfeed", "homeVolledigMobiel", "homeVolledigDesktop", "nederland"] as const;
const handgroepen: Record<string, string[][]> = {
  "3012-1230": [["15mfv5ci", "47jf7k49"], ["68rfigcy", "9edis8w5", "bv6eg7x2"]],
  "3112-2200": [["47kvdf0f", "019g8rd1"], ["aljat82z", "722pz2o9"]],
  "0101-0900": [["cz8xnir3", "28prj5wm", "d8k4ibpz"], ["cggcp1pj", "8hy1xdim"]],
};
const nibc = ["7moibxwa", "3ee6xnki"];
const asn = "ajdp7jt4";

function meetOpname(naam: string, respons: string, tijd: string, uur?: Export, groepen: string[][] = []) {
  const invoer = meting(respons);
  const [opname] = maakDagrapport(
    { versie: 1, opnamen: [{ naam, respons: naam, tijd }] },
    { [naam]: { ...invoer, kv: uur ? { uur: JSON.stringify(uur) } : {} } },
    { versie: "handlabels #1608", opnamen: { [naam]: { groepen } } },
  ).opnamen;
  assert.ok("oppervlakken" in opname, naam);
  return opname;
}

for (const { naam, groepen, web, kv, extra } of vergelijkingen) {
  const { openbaar, uur } = exports1608[naam];
  assert.ok(uur, naam);
  const tijd = openbaar.gegenereerd;
  const december31 = naam.startsWith("3112");
  const bevestigd = december31 ? [nibc] : handgroepen[naam];
  const publiek = meetOpname(naam, JSON.stringify(openbaar), tijd, uur, bevestigd);
  const opslag = meetOpname(naam, JSON.stringify(uur), tijd, undefined, bevestigd);
  const koppeling = publiek.kv.uur;
  assert.equal(koppeling.status, "gelezen", naam);
  assert.equal(koppeling.zelfdeGeneratie, true, naam);
  assert.deepEqual(koppeling.alleenKv, extra, naam);
  assert.deepEqual(koppeling.alleenRespons, [], naam);
  for (const [gemeten, verwacht] of [[publiek, web], [opslag, kv]] as const) {
    assert.deepEqual(oppervlakNamen.map((veld) => meetwaarden(gemeten.oppervlakken[veld])), verwacht, naam);
    assert.deepEqual(gemeten.oppervlakken.dagfeed.dubbeleFeiten?.groepen, groepen, naam);
    if (december31) {
      assert.deepEqual(oppervlakNamen.map((veld) => {
        const { dedup1608 } = gemeten.oppervlakken[veld];
        assert.ok(typeof dedup1608 === "object", naam);
        return dedup1608.groepen;
      }), [[nibc], [], [], []], naam);
      const overzicht = gemeten.kaarten.find((k) => k.id === asn);
      assert.ok(overzicht, naam);
      for (const veld of oppervlakNamen) assert.ok(overzicht.in.includes(veld), naam);
      assert.deepEqual(gemeten.oppervlakken.nederland.dubbeleFeiten?.groepen, [[nibc[1], asn]], naam);
    }
  }
  if (naam === "3012-1230") {
    const overbodig = [publiek, opslag].map((o) => {
      const m = o.oppervlakken.dagfeed.dedup1608;
      assert.ok(typeof m === "object");
      return m.overbodig;
    });
    assert.deepEqual(overbodig, [2, 3], naam);
  }
}

// Trek dezelfde detector-negatieve kaarten als in de handcontrole, per openbare dagfeed.
const steekproeven = [
  { naam: "2912-1745", zonderTreffer: 165, bank: ["89dgmw7q", "3ydx2kp5"], treffer: [], onbeslist: [] },
  { naam: "3012-1230", zonderTreffer: 243, bank: ["5op16cag"], treffer: ["15mfv5ci", "68rfigcy"], onbeslist: [] },
  { naam: "3112-2200", zonderTreffer: 211, bank: [], treffer: ["47kvdf0f", "aljat82z"], onbeslist: ["12h5c6n9"] },
  { naam: "0101-0900", zonderTreffer: 85, bank: [], treffer: ["cggcp1pj", "cz8xnir3"], onbeslist: [] },
  { naam: "0201-0800", zonderTreffer: 55, bank: [], treffer: [], onbeslist: [] },
];
for (const { naam, zonderTreffer, bank, treffer, onbeslist } of steekproeven) {
  const opname = naam === "2912-1745"
    ? historie.opnamen.find((o) => o.naam === naam)!
    : meetOpname(naam, JSON.stringify(exports1608[naam].openbaar), exports1608[naam].openbaar.gegenereerd);
  assert.ok("oppervlakken" in opname, naam);
  const kandidaten = new Set(opname.dubbelgroepen.flatMap((g) => g.ids));
  const dagfeed = new Set(opname.kaarten.filter((k) => k.status === "dagfeed").map((k) => k.id));
  const vrij = [...dagfeed].filter((id) => !kandidaten.has(id));
  const selectie = new Set(vrij.map((id) => [createHash("sha256").update(`1608:${id}`).digest("hex"), id])
    .sort(([a], [b]) => a.localeCompare(b)).slice(0, 24).map(([, id]) => id));
  assert.equal(vrij.length, zonderTreffer, naam);
  for (const id of [...bank, ...treffer, ...onbeslist]) assert.ok(selectie.has(id), `${naam} ${id}`);
  const gevonden = (handgroepen[naam] ?? []).filter((g) => g.filter((id) => dagfeed.has(id)).length > 1)
    .flatMap((g) => g.filter((id) => selectie.has(id)));
  assert.deepEqual(gevonden.sort(), [...treffer].sort(), naam);
}
