import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { meetRubriekDag, type RubriekKaart } from "../src/rubriekdagmeting";
import { officieleBronnen } from "../src/rubriekreferentie";

const nu = (sectie: string) => [{ site: "NU.nl", href: `https://www.nu.nl/${sectie}/123/artikel.html` }];
const kaarten: RubriekKaart[] = [
  { id: "a", cat: "buitenland", kop: "Berlijn opent nieuwe luchthaven", bronnen: nu("buitenland") },
  { id: "b", cat: "nl", kop: "Berlijn sluit een luchthaven", bronnen: nu("buitenland") },
  { id: "c", cat: "nl", kop: "Berlijn debatteert over huurprijzen", bronnen: nu("binnenland") },
  { id: "d", cat: "nl", kop: "Brandweer sluit plein af", bronnen: [] },
  { id: "e", cat: "nl", kop: "Tweede Kamer behandelt voorstel", bronnen: [{ site: "Tweede Kamer · Standpunt", href: "https://www.tweedekamer.nl/kamerstukken/detail?id=2026D12345" }] },
];
const voor = [
  { ...kaarten[0], cat: "nl" },
  { ...kaarten[1], bronnen: [{ site: "AD", href: "https://www.ad.nl/ander-bericht" }] },
];
const frontend = new Map(kaarten.filter((k) => k.id !== "d").map((k) => [k.id, k.cat!]));
const dag = meetRubriekDag([...kaarten, kaarten[0]], frontend, voor);
assert.equal(dag.dubbeleInvoerIds, 1);
assert.deepEqual(
  [dag.referenties.totaal, dag.referenties.overeenstemming, dag.referenties.dubbelBeoordeeld, dag.referenties.verschil, dag.referenties.onvolledig],
  [5, 3, 4, 1, 1],
);
assert.equal(dag.lagen.api.juist, 2);
assert.equal(dag.lagen.api.aandeelJuist, 2 / 3);
assert.equal(dag.lagen.api.ondergrens, 2 / 5);
assert.equal(dag.lagen.api.doel98, "niet gehaald");
assert.equal(dag.lagen.api.verwisselingen[0].perBron["NU.nl"], 1);
assert.equal(dag.lagen.worker.zonderLaag, 4);
assert.equal(dag.laagverschillen.workerFrontend.vergeleken, 1);
assert.equal(dag.laagverschillen.workerFrontend.verschillend, 1);
assert.equal(dag.laagverschillen.apiFrontend.verschillend, 0);
assert.equal(dag.officieel.find((b) => b.naam === "Tweede Kamer")?.kaarten, 1);
assert.deepEqual([officieleBronnen.filter((b) => b.groep === "primair").length, officieleBronnen.filter((b) => b.groep === "#1636").length], [8, 4]);
const zonder = meetRubriekDag([], new Map(), null);
assert.equal(zonder.lagen.api.doel98, "onbekend");
assert.equal(zonder.lagen.api.ondergrens, null);
assert.equal(meetRubriekDag([kaarten[3]], new Map(), null).lagen.api.doel98, "onbekend");

const historie = JSON.parse(execFileSync(process.execPath, ["scripts/meet-rubrieken.mjs", "--historie"], {
  encoding: "utf8", env: { ...process.env, GIT_DIR: "/ontbrekende-git-map-1620" },
}));
const { voor: oud, na, main, werkboom } = historie.metingen;
assert.equal(oud.commit, "a192907566a830ff9274e5aa1a191977c6a3d58a");
assert.equal(na.commit, "7aaf500f791dcd51a6e4f73d20167e5faf04dec5");
assert.equal(main.commit, "4488ad7afee7daec9153f3278e34a78c199e9189");
assert.equal(oud.workerFrontend.verschillend, 12);
assert.equal(na.workerFrontend.verschillend, 0);
for (const laag of ["worker", "api", "frontend"]) {
  const uit = werkboom.lagen[laag];
  assert.deepEqual([uit.rubriekJuist, uit.rubriekTotaal, uit.promotieUitgesloten, uit.promotieTotaal], [28, 28, 13, 13]);
  assert.equal(uit.regressiesSindsVoor.aantal, 0);
  assert.equal(uit.regressiesSindsNa.aantal, 0);
}
for (const [id, verwacht] of [
  ["a1-nl", "auto"], ["a2-nl", "auto"], ["i1-auto", "nl"], ["29h8whij", "uitgesloten"], ["0mnom7f4", "uitgesloten"],
]) {
  const controle = historie.controles.find((r: { id: string }) => r.id === id);
  assert.equal(controle.uitkomsten.werkboom.frontend, verwacht, id);
}
const navo = historie.controles.find((r: { id: string }) => r.id === "n1-nl");
assert.equal(navo.verwacht, "behouden");
assert.notEqual(navo.uitkomsten.werkboom.frontend, "uitgesloten");
