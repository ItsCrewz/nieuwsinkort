import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { meetBronlinkOpnamen, type Bronlinkbewijs } from "../src/bronlinkmeting";

const map = "tests/fixtures/1622";
const respons = JSON.parse(readFileSync(map + "/respons.json", "utf8"));
const bronlinkbewijs: Bronlinkbewijs = JSON.parse(readFileSync(map + "/bronlinkbewijs.json", "utf8"));
const opname = { naam: "middag", tijd: bronlinkbewijs.opnametijd, respons, bronlinkbewijs };
const middag = meetBronlinkOpnamen([opname]).opnamen[0];
assert.ok(middag.telling && middag.kaarten && middag.urls && middag.alleenLink);
assert.deepEqual(middag.telling, {
  totaal: 9, werkend: 2, nietWerkend: 4, onbekend: 3, percentageWerkend: 2 / 9 * 100,
  grenzen: { onder: 2 / 9 * 100, boven: 5 / 9 * 100 }, doel: "niet-aangetoond",
});
assert.deepEqual(middag.kaarten.map(({ id, uitslag }) => [id, uitslag]), [
  ["tweede-bron", "werkend"], ["alleen-link", "werkend"], ["soft-404", "niet-werkend"],
  ["ander-artikel", "niet-werkend"], ["onbekende-status", "onbekend"], ["verboden", "onbekend"],
  ["timeout", "onbekend"], ["ontbrekende-link", "niet-werkend"], ["ontbrekende-bronnen", "niet-werkend"],
]);
assert.equal(middag.alleenLink.doel, "gehaald");
assert.equal(middag.alleenLink.totaal, 1);
assert.deepEqual(middag.urls.map((u) => u.reden), [
  "http-fout", "artikel-bevestigd", "foutpagina", "ander-artikel", "status-onbeslist", "blokkade", "timeout",
]);
assert.deepEqual(middag.kaarten[0].bronnen[1], middag.kaarten[1].bronnen[0]);
assert.equal(middag.urls[1].controle?.tijdstip, "2026-12-29T12:05:00+01:00");
assert.deepEqual(middag.perUitgever, [
  { uitgever: "Onbekende uitgever", werkend: 0, defect: 0, onbekend: 0, ontbrekend: 1 },
  { uitgever: "Voorbeeldkrant", werkend: 0, defect: 3, onbekend: 3, ontbrekend: 1 },
  { uitgever: "Voorbeeldomroep", werkend: 2, defect: 0, onbekend: 0, ontbrekend: 0 },
]);

const url = "https://krant.example/artikel/25";
const controle = { tijdstip: "2026-12-29T12:15:00+01:00", status: 200, eindUrl: url, pagina: "artikel", artikelUrl: url } as const;
const enkel = {
  ...opname,
  respons: { items: [{ id: "25", ai: "Lees bij Voorbeeldkrant", bronnen: [{ site: "Voorbeeldkrant", href: url }] }] },
};
type Rij = Bronlinkbewijs["controles"][number];
const dossier = (rij: Rij) => ({ ...bronlinkbewijs, controles: [rij] });
const meet = (rij: Rij) => meetBronlinkOpnamen([{ ...enkel, bronlinkbewijs: dossier(rij) }]).opnamen[0];
const uitslag = (rij: Rij) => meet(rij).urls?.[0]?.uitslag;

assert.equal(uitslag({ url, http: controle }), "werkend");
assert.equal(meet({ url, http: controle }).alleenLink?.totaal, 1);
assert.equal(uitslag({ url, http: { ...controle, artikelUrl: undefined } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, artikelUrl: url + "?andere=versie" } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, eindUrl: "https://krant.example/artikel/26" } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, eindUrl: "https://krant.example/" } }), "niet-werkend");
assert.equal(uitslag({ url, http: { ...controle, eindUrl: "https://krant.example/zoeken?q=nieuws", pagina: "zoekpagina" } }), "niet-werkend");
assert.equal(uitslag({ url, http: { ...controle, pagina: "blokkade" } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, eindUrl: "https://127.0.0.1/artikel/25" } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, eindUrl: "https://krant.example:8080/artikel/25" } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, status: null } }), "onbekend");
assert.equal(uitslag({ url, http: { ...controle, status: 204 } }), "onbekend");
const verboden = { ...controle, status: 403 };
assert.equal(uitslag({ url, http: verboden, lezerscontrole: { ...controle, toegestaan: false } }), "onbekend");
assert.equal(uitslag({ url, http: verboden, lezerscontrole: { ...controle, toegestaan: true } }), "werkend");
assert.equal(meet({ url, http: verboden, lezerscontrole: { ...controle, toegestaan: true } }).urls?.[0].controle?.methode, "lezerscontrole");
assert.throws(() => meet({ url, http: { ...controle, tijdstip: "2026-12-29T10:00:00+01:00" } }), /controletijd/);
assert.throws(() => meetBronlinkOpnamen([{ ...enkel, tijd: "2026-12-29T21:00:00+01:00" }]), /opnametijd/);
assert.throws(() => meetBronlinkOpnamen([{ ...enkel, bronlinkbewijs: {
  ...bronlinkbewijs, controles: [{ url, http: controle }, { url: url.replace("krant", "KRANT"), http: controle }],
} }]), /dubbele URL/);

const reeks = meetBronlinkOpnamen([
  { ...enkel, bronlinkbewijs: dossier({ url, http: controle }) },
  { ...enkel, naam: "duplicaat", tijd: "2026-12-29T11:00:00Z", respons: null },
  { ...enkel, naam: "niet-opgenomen", tijd: "2026-12-29T21:00:00+01:00", respons: null },
]);
assert.deepEqual(reeks.dubbeleOpnamen, ["duplicaat"]);
assert.equal(reeks.telling.doel, "onbekend");
assert.equal(reeks.ontbrekendeOpnamen, 1);
assert.equal(meetBronlinkOpnamen([{ ...enkel, respons: { items: [] } }]).telling.doel, "onbekend");

const cli = () => execFileSync(process.execPath, ["scripts/meet-bronlink-reeks.mjs", map + "/manifest.json"], { encoding: "utf8" });
const tekst = cli();
assert.equal(tekst, cli());
const rapport: ReturnType<typeof meetBronlinkOpnamen> = JSON.parse(tekst);
assert.equal(rapport.methode, "automatisch");
assert.equal(rapport.telling.totaal, 18);
assert.equal(rapport.telling.werkend, 2);
assert.equal(rapport.telling.onbekend, 10);
assert.equal(rapport.opnamen[1].urls?.length, 7);
assert.equal(rapport.opnamen[1].urls?.[0].reden, "geen-controle");

console.log("Bronlinkbewijs, dekking per kaart en uitgever, offline herhaling en dagrapportmanifest gecontroleerd.");
