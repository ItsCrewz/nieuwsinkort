import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Invoer } from "../../src/dagrapport";
import { meetVandaag } from "../../src/vandaagmeting";
import type { Item } from "../../src/types";

const tijd = "2026-10-25T12:00:00+01:00";
const meettijd = Date.parse(tijd);
const kaart = (id: string, t: number, urls = [id]): Item => ({
  id, t, kop: `Nieuws over ${id}`, tijd: "", cat: "nl", geverifieerd: true,
  ai: "De organisatie maakt morgen meer informatie bekend.", samenvatting: "", punten: [],
  bronnen: urls.map((url) => ({ site: "Voorbeeld", href: `https://voorbeeld.test/${url}` })),
});
const voor = Date.parse("2026-10-25T00:00:00+02:00");
const vroeg = kaart("vroeg001", voor);
const gebundeld = kaart("bundel01", voor + 1000);
const ingetrokken = kaart("intrek01", voor + 2000);
const afgewezen = { ...kaart("ruw00001", voor + 3000), ruw: true };
const deelverlies = kaart("deellink", voor + 4000, ["a", "b"]);
const gisteren = kaart("gister01", voor - 60e3);
const drager = kaart("drager01", voor + 3600e3, ["andere-link", "bundel01?utm_source=meet"]);
const gewijzigd = kaart("deellink", voor + 4000, ["a"]);
const data = (items: Item[], gegenereerd = tijd, intrekkingen: string[] = []) => ({ datum: "zondag", filmpjes: [], gegenereerd, items, ingetrokken: intrekkingen });
const respons = data([drager, gewijzigd, gisteren], tijd, ["intrek01"]);
const uur = data([vroeg, gebundeld, ingetrokken, afgewezen, deelverlies, gisteren]);
const meting = meetVandaag("test", meettijd, respons, { uur: JSON.stringify(uur) }, [drager, gewijzigd, gisteren], [], new Map());
assert.equal(meting.behoud, "niet gehaald");
assert.equal(meting.geenGisterenInVandaag, "niet gehaald");
assert.deepEqual(meting.vandaag.gisteren, ["gister01"]);
assert.deepEqual(meting.respons.gisteren, ["gister01"]);
assert.deepEqual(meting.respons.vergelijking.verschillen.map(({ id, soort }) => [id, soort]), [
  ["vroeg001", "onverklaard"], ["bundel01", "gebundeld"], ["intrek01", "ingetrokken"],
  ["ruw00001", "uitgesloten"], ["deellink", "onverklaard"],
]);
assert.deepEqual(meting.respons.vergelijking.verschillen.at(-1)?.ontbrekendeLinks, ["voorbeeld.test/b"]);
assert.equal(meting.geldigeInvoer, 3);
assert.equal(meting.uren[0].invoer, 3);
assert.equal(meting.uren.filter((u) => u.uur === "02:00").length, 2);
assert.equal(meting.oudsteUiterlijkZes, "gehaald");
assert.equal(meting.doelmoment, true);

const onbekend = meetVandaag("test", meettijd, respons, {}, [drager], [], new Map());
assert.equal(onbekend.behoud, "onbekend");
assert.equal(onbekend.uren[0].invoer, null);
assert.equal(onbekend.oudsteUiterlijkZes, "onbekend");
assert.equal(onbekend.tijdsdekking, "onbekend");

const vooraf = `2026-10-25\nW/"tag"\n${JSON.stringify(data([vroeg]))}`;
const cache = meetVandaag("cache", meettijd, data([vroeg]), { "data-vooraf": vooraf }, [vroeg], [], new Map());
assert.equal(cache.behoud, "onbekend");
assert.equal(cache.respons.vergelijking.vergeleken, 1);
assert.equal(cache.oudsteUiterlijkZes, "gehaald");
const passend = meetVandaag("uur", meettijd, data([vroeg]), { uur: JSON.stringify(data([vroeg])) }, [vroeg], [], new Map());
assert.equal(passend.behoud, "gehaald");
const laat = kaart("laat0001", Date.parse("2026-10-25T06:01:00+01:00"));
const gat = meetVandaag("laat", meettijd, data([laat]), { uur: JSON.stringify(data([vroeg, laat])) }, [laat], [], new Map());
assert.equal(gat.oudsteUiterlijkZes, "niet gehaald");

const opname = (naam: string, t: string) => ({ naam, tijd: t, respons: naam + ".json" });
const eerste = "2026-10-25T09:00:00+01:00";
const morgen = "2026-10-26T12:00:00+01:00";
const opnamen = [opname("morgen", morgen), opname("later", tijd), opname("eerder", eerste)];
const invoerVan = (d: ReturnType<typeof data>): Invoer => ({ respons: JSON.stringify(d), sha256: null, kv: {}, browseropname: null });
const invoer = {
  eerder: invoerVan(data([vroeg], eerste)),
  later: invoerVan(respons),
  morgen: invoerVan(data([], morgen)),
};
const bundel = pathToFileURL(resolve("scripts/dagrapport-bundel.mjs")).href;
const { laadDagrapport } = await import(bundel) as { laadDagrapport: () => Promise<typeof import("../../src/dagrapport")> };
const { maakDagrapport, rapportTekst } = await laadDagrapport();
const rapport = () => maakDagrapport({ versie: 1, opnamen }, invoer);
const r = rapport();
assert.equal(rapportTekst(r), rapportTekst(rapport()));
assert.equal(JSON.stringify(r), JSON.stringify(rapport()));
const later = r.opnamen[1];
assert.ok("vandaag" in later);
assert.equal(later.vandaag.sindsVorige?.naam, "eerder");
assert.deepEqual(later.vandaag.sindsVorige?.respons.verschillen.map((v) => v.id), ["vroeg001"]);
assert.deepEqual(later.vandaag.respons.gisteren, ["gister01"]);
assert.deepEqual(later.vandaag.vandaag.gisteren, []);
const volgende = r.opnamen[2];
assert.ok("vandaag" in volgende);
assert.equal(volgende.vandaag.sindsVorige, null);
assert.deepEqual(volgende.vandaag.eerdereOpnamen, []);
console.log("✓ Vandaagmeting verantwoordt bronlinks, verliezen, gisteren en ontbrekende invoer per vaste meettijd");
