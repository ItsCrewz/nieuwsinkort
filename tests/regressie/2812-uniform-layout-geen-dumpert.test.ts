import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHash } from "../../src/route";
import { tabOpties } from "../../src/tabs";
import { leesRubriekPrefs, schrijfRubriekPrefs } from "../../src/rubriekprefs";
import { readOff, GROUP_ORDER } from "../../src/sources";
import { heroTekstInhoud } from "../../src/redactie";
import { leesBewaard } from "../../src/bewaard";
import { zoekVideos } from "../../src/zoek";
import type { Video } from "../../src/types";
import type { Item } from "../../src/types";

// 1. #/dumpert en #/dumpert/... sturen stil door naar Home ("alles")
for (const h of ["#/dumpert", "#/dumpert/", "#/dumpert/123_abc", "#/DUMPERT"]) {
  assert.deepEqual(parseHash(h), { view: "alles", selected: null, video: null }, h);
}

// 2. Dumpert zit niet in tabOpties of GROUP_ORDER
assert.equal(tabOpties([], "alles").some((t) => (t.id as string) === "dumpert"), false);
assert.equal(GROUP_ORDER.some((g) => (g.id as string) === "dumpert"), false);

// 3. Oude localStorage-voorkeuren met "dumpert" worden veilig genegeerd (geen crash)
const opslag = new Map<string, string>();
const prevLS = (globalThis as any).localStorage;
(globalThis as any).localStorage = {
  getItem: (k: string) => opslag.get(k) ?? null,
  setItem: (k: string, v: string) => opslag.set(k, v),
  removeItem: (k: string) => opslag.delete(k),
};
try {
  opslag.set(
    "nieuwsinkort-rubrieken",
    JSON.stringify({ volgorde: ["dumpert", "nl", "filmpjes"], fav: ["dumpert", "haarlem"], gezien: { dumpert: 123, nl: 456 } })
  );
  const prefs = leesRubriekPrefs((globalThis as any).localStorage);
  assert.equal((prefs.volgorde as string[]).includes("dumpert"), false);
  assert.equal((prefs.fav as string[]).includes("dumpert"), false);
  assert.equal(prefs.fav.includes("haarlem"), true);
  assert.doesNotThrow(() => schrijfRubriekPrefs(prefs, (globalThis as any).localStorage));

  opslag.set("nieuwsinkort-bronnen-uit", JSON.stringify(["dumpert|dumpert", "nl|nos"]));
  const uit = readOff();
  assert.equal(uit.has("dumpert|dumpert"), false);
  assert.equal(uit.has("nl|nos"), true);
} finally {
  if (prevLS === undefined) delete (globalThis as any).localStorage;
  else (globalThis as any).localStorage = prevLS;
}

// 4. Tekst-hero (hoofdkaart zonder of met kapotte foto): max 3 kernpunten, langere samenvatting zonder punten, kort-vlag bij weinig tekst
const basis: Item = {
  cat: "haarlem",
  kop: "Drie maanden geen lift bij perrons station Haarlem",
  ai: "Reizigers moeten drie maanden omreizen.",
  samenvatting: "ProRail vervangt de lift op spoor 3 en 4.",
  tijd: "10:15",
  punten: [],
  bronnen: [{ site: "Haarlem105", href: "https://haarlem105.nl/lift" }],
};

// Oude bewaarde Dumpert-waarde negeren, geldige nieuwsberichten blijven beschikbaar.
const bewaardeData = JSON.stringify([
  { dag: "2026-12-28", item: { ...basis, cat: "dumpert" } },
  { dag: "2026-12-28", item: basis },
]);
assert.equal(leesBewaard({ getItem: () => bewaardeData }).length, 1);
assert.equal(leesBewaard({ getItem: () => bewaardeData })[0].item.cat, "haarlem");

const metPunten = heroTekstInhoud({
  ...basis,
  punten: ["Punt 1", "Punt 2", "Punt 3", "Punt 4 moet weg"],
});
assert.equal(metPunten.punten.length, 3);
assert.equal(metPunten.kort, false);
assert.equal(metPunten.tekst, basis.ai);

const zonderPuntenLang = heroTekstInhoud({
  ...basis,
  ai: "Een uitgebreide hoofdsamenvatting van het nieuwsbericht in Haarlem over de vernieuwing van de liften op het station en de gevolgen voor mindervaliden en reizigers met bagage in de komende drie maanden.",
  samenvatting: "ProRail raadt reizigers aan gebruik te maken van de alternatieve opgang aan de noordzijde van het station, waar extra begeleiding aanwezig is tijdens de spitsuren en waar ook een tijdelijke hellingbaan wordt geplaatst voor rolstoelen en kinderwagens.",
});
assert.equal(zonderPuntenLang.punten.length, 0);
assert.equal(zonderPuntenLang.kort, false);
assert.ok(zonderPuntenLang.tekst.includes("ProRail raadt reizigers aan"));

const zonderPuntenKort = heroTekstInhoud({ ...basis, ai: "Kort bericht.", samenvatting: "Kort bericht." });
assert.equal(zonderPuntenKort.punten.length, 0);
assert.equal(zonderPuntenKort.kort, true);
assert.equal(zonderPuntenKort.tekst, "Kort bericht.");

// 5. Geen dagsamenvatting in App.tsx; artikel "In het kort" blijft in detail.tsx
const appSrc = readFileSync("src/App.tsx", "utf8");
assert.equal(appSrc.includes("TabBriefing"), false);
assert.equal(appSrc.includes("dag_samenvatting"), false);
const detailSrc = readFileSync("src/detail.tsx", "utf8");
assert.equal(detailSrc.includes("In het kort"), true);

console.log("✓ uniforme layout, tekst-hero, geen dagsamenvatting en Dumpert verwijderd");

// Echte video uit de openbare fallback: gedeelde regels, opties en behoud van spelersdata.
const videoFixture = JSON.parse(readFileSync("public/data.json", "utf8")).filmpjes[0] as Video;
assert.deepEqual(zoekVideos([videoFixture], "Israël stemmen"), [videoFixture]);
assert.deepEqual(zoekVideos([videoFixture], "Israël onbekend", "of"), [videoFixture]);
assert.deepEqual(zoekVideos([videoFixture], "Israël onbekend"), []);
assert.deepEqual(zoekVideos([videoFixture], "stem"), [videoFixture]);
assert.deepEqual(zoekVideos([videoFixture], "stem", "alle", false, true), []);
assert.deepEqual(zoekVideos([videoFixture], "Netanyahu"), [videoFixture]);
assert.deepEqual(zoekVideos([videoFixture], "Netanyahu", "alle", true), []);
assert.deepEqual(zoekVideos([videoFixture], "Israël -stemmen", "of"), []);
assert.deepEqual(zoekVideos([videoFixture], "!!!"), []);
assert.equal(zoekVideos([videoFixture], "Israël")[0], videoFixture);
assert.deepEqual(zoekVideos([videoFixture], "Nederland"), [], "geen verzonnen nieuwsrubriek in videozoektekst");
assert.deepEqual(zoekVideos([{ ...videoFixture, titel: basis.kop }], "Haarlem lift").map((v) => v.titel), [basis.kop]);
