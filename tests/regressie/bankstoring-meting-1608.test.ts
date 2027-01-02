import assert from "node:assert/strict";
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
assert.ok(bevestigd2512 !== "niet beschikbaar");
assert.equal(bevestigd2512.groepen.length, 9);
assert.equal(bevestigd2512.overbodig, 17);

type Oppervlak = { kaarten: number; kandidaatIds: string[] };
type Export = { gegenereerd: string; oppervlakken: Record<"dagfeed" | "homeVolledigMobiel" | "homeVolledigDesktop" | "nederland", Oppervlak> };
const dec31: {
  kaarten: (MeetKaart & { bronlabels: string[] })[];
  bevestigdeGroepen: string[][];
  onbeslisteKoppelingen: { id: string; groep: string[] }[];
  opnamen: { naam: string; openbaar: Export; uur: Export }[];
} = JSON.parse(lees(`${map}/manifest-3112-1608.json`));
const nibc = ["7moibxwa", "3ee6xnki"];
const asn = "ajdp7jt4";
assert.deepEqual(dec31.bevestigdeGroepen, [nibc]);
assert.deepEqual(dec31.onbeslisteKoppelingen.map(({ id, groep }) => [id, groep]), [[asn, nibc]]);
assert.deepEqual(feitGroepen(dec31.kaarten.filter((kaart) => kaart.id !== asn)).map((groep) => groep.ids), [nibc]);
const automatischeGroepen = feitGroepen(dec31.kaarten).map((groep) => groep.ids);
assert.deepEqual(automatischeGroepen, [[...nibc, asn]], "De detector telt ook de onbesliste overzichtskaart mee");

// Projecteer dezelfde groepen als het dagrapport op de vastgelegde kaartselecties.
function telling({ kandidaatIds, kaarten }: Oppervlak) {
  const binnen = (groep: string[]) => groep.filter((id) => kandidaatIds.includes(id)).length;
  const overbodig = (groepen: string[][]) => groepen.reduce((som, groep) => som + Math.max(0, binnen(groep) - 1), 0);
  const onbeslist = dec31.onbeslisteKoppelingen.filter(({ id, groep }) => kandidaatIds.includes(id) && binnen(groep) > 0).length;
  return [overbodig(automatischeGroepen), overbodig(dec31.bevestigdeGroepen), onbeslist, kaarten];
}

const noemers = [[214, 215, 54, 55], [217, 218, 56, 57], [212, 213, 52, 53]];
assert.equal(dec31.opnamen.length, noemers.length);
for (const [index, { naam, openbaar, uur }] of dec31.opnamen.entries()) {
  const [dagfeed, kvDagfeed, nederland, kvNederland] = noemers[index];
  assert.equal(openbaar.gegenereerd, uur.gegenereerd, naam);
  for (const [opname, dag, nl] of [[openbaar, dagfeed, nederland], [uur, kvDagfeed, kvNederland]] as const) {
    assert.deepEqual(telling(opname.oppervlakken.dagfeed), [2, 1, 1, dag], naam);
    assert.deepEqual(telling(opname.oppervlakken.homeVolledigMobiel), [0, 0, 0, 28], naam);
    assert.deepEqual(telling(opname.oppervlakken.homeVolledigDesktop), [0, 0, 0, 28], naam);
    assert.deepEqual(telling(opname.oppervlakken.nederland), [1, 0, 1, nl], naam);
  }
}
