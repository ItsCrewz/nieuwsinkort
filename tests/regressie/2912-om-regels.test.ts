// OM-regels voor directe verwerking, AI-samenvattingen en geverifieerde caches.
import assert from "node:assert/strict";
import { summarize, type Usage } from "../../worker/src/ai";
import { anonimiseer, pasRegelsToe, verdachtenNamen, type TekstSom } from "../../worker/src/primair-regels";
import { samenvattingen } from "../../worker/src/run-samenvatten";
import { bronTekstKern, tekstHash, verificatieMerk } from "../../worker/src/verificatie";
import { normLink } from "../../src/linknorm";
import type { RunCtx } from "../../worker/src/run-ctx";

const url = "https://www.om.nl/actueel/nieuws/2026/12/29/onderzoek";
const titel = "Onderzoek van het Openbaar Ministerie";
const maak = (zin: string): TekstSom => ({
  kop: "Strafzaken en slachtoffers in Haarlem",
  ai: "Het Openbaar Ministerie meldt: " + zin,
  samenvatting: "Volgens het Openbaar Ministerie geeft het onderzoek meer duidelijkheid. " + zin,
  punten: [],
});

async function alleRoutes(bron: string, zin: string): Promise<[(TekstSom | null), string][]> {
  const som = maak(zin);
  const direct = pasRegelsToe({ ...som }, url, bron, [bron], titel);
  const ai = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, ...som }] }) }) };
  const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 };
  const res = await summarize(ai as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: ["Openbaar Ministerie"], titels: [titel], tekst: bron, url, artikel: [bron], origineel: bron }], usage);
  const nu = Date.now();
  const b = { cat: "nl", site: "Openbaar Ministerie", href: url, t: titel, s: bron, d: nu };
  const l = normLink(url), id = tekstHash(l);
  const k = { key: "om-test", cat: "nl", tok: new Set<string>(), c: [b] };
  const c: any = {
    U: "2026-12-29", env: { NIEUWS: { get: async () => null, put: async () => {} } }, now: nu, tel: {}, runner: { bewaarLlmDo: async () => {} },
    clusters: [k],
    st: {
      neurons: 0, calls: 0, hashes: {}, llm: {}, somAfgekeurd: {}, diep: {},
      links: { [l]: k.key }, art: { [l]: [bron] },
      sums: { [k.key]: { ...som, geverifieerd: verificatieMerk(som), bronVersie: { rss: { [id]: bronTekstKern(b.t + "\n" + b.s) }, art: { [id]: bronTekstKern(bron) } }, at: nu } },
    },
  };
  await samenvattingen(c as RunCtx);
  return [[direct, "direct"], [((res.get(1) as any) || null), "AI"], [(c.sumOf(k) as TekstSom | null) || null, "cache"]];
}

for (const zin of [
  "Jan Jansen is het slachtoffer en de politie heeft een man aangehouden.",
  "Jan Jansen is het slachtoffer en het OM heeft een man aangeklaagd.",
  "Marie de Boer is vermist en de politie heeft een verdachte aangehouden.",
  "Jan Jansen is getuige en de politie heeft een man aangehouden.",
  "De rechtbank veroordeelde de man; hij heeft de diefstal gepleegd.",
  "De man zou het slachtoffer hebben neergestoken.",
  "De politie onderzoekt of de man het slachtoffer heeft neergestoken.",
]) {
  for (const [r, route] of await alleRoutes(zin, zin)) {
    assert.ok(r, route + ": " + zin);
    assert.ok(r!.ai.includes(zin), route + ": " + JSON.stringify(r));
  }
}
console.log("✓ OM behoudt slachtoffers, vermisten, getuigen en toegestane voorbehouden");

for (const zin of [
  "De rechtbank veroordeelde de man voor diefstal en zijn broer heeft het slachtoffer neergestoken.",
  "De rechtbank veroordeelde de man voor diefstal, zijn buurman heeft het slachtoffer neergestoken.",
  "De man wordt verdacht van diefstal en hij heeft het slachtoffer neergestoken.",
  "De man wordt verdacht van diefstal terwijl zijn broer het slachtoffer heeft neergestoken.",
  "De politie vraagt of iemand iets heeft gezien en de man heeft het slachtoffer neergestoken.",
  "De verdachte stal een fiets.",
]) {
  for (const [r, route] of await alleRoutes("Het Openbaar Ministerie doet onderzoek naar een incident.", zin)) {
    assert.equal(r, null, route + ": " + zin);
  }
}
console.log("✓ OM publiceert geen onvoorwaardelijke schuldbewering");

{
  const bron = "Het Openbaar Ministerie vervolgt Piet Pietersen wegens diefstal.";
  const zin = "Piet Pietersen wordt vervolgd wegens diefstal.";
  assert.deepEqual(verdachtenNamen(bron), ["Piet Pietersen"]);
  for (const [r, route] of await alleRoutes(bron, zin)) {
    assert.ok(!r || !/Piet|Pietersen/.test(JSON.stringify(r)), route + ": " + JSON.stringify(r));
    if (route !== "cache") assert.ok(r, route);
  }
  console.log("✓ OM noemt geen namen van verdachten");
}

{
  const zin = "Jan Jansen is het slachtoffer. Het OM vervolgt Piet Jansen wegens mishandeling.";
  const namen = verdachtenNamen(zin);
  assert.deepEqual(namen, ["Piet Jansen"]);
  assert.equal(anonimiseer(zin, namen), "Jan Jansen is het slachtoffer. Het OM vervolgt de verdachte wegens mishandeling.");
  for (const [r, route] of await alleRoutes(zin, zin)) {
    if (route === "cache") {
      // Een gecontroleerde cachetekst die nog de naam van een verdachte bevat, wordt niet gewijzigd gepubliceerd.
      assert.equal(r, null);
      continue;
    }
    assert.ok(r, route + ": gedeelde achternaam");
    assert.ok(r!.ai.includes("Jan Jansen is het slachtoffer."), route + ": " + JSON.stringify(r));
    assert.ok(!r!.ai.includes("Piet"), route + ": " + JSON.stringify(r));
  }
  const veilig = "Jan Jansen is het slachtoffer. Het OM vervolgt de verdachte wegens mishandeling.";
  for (const [r, route] of await alleRoutes(zin, veilig)) {
    assert.ok(r, route + ": veilige tekst");
    assert.ok(r!.ai.includes(veilig), route + ": " + JSON.stringify(r));
  }

  const gedeeld = "Het OM vervolgt Jan Jansen wegens mishandeling van Jan de Vries. Jan Jansen werd aangehouden.";
  const uit = anonimiseer(gedeeld + " Daarna sprak Jan de Vries. P. Jansen kwam niet.", verdachtenNamen(gedeeld));
  assert.ok(uit.includes("Jan de Vries"));
  assert.ok(!uit.includes("Jan Jansen"), uit);

  assert.ok(!anonimiseer("P. Jansen en Piet Jansen zijn aangehouden.", ["Piet Jansen"]).includes("Jansen"));
  assert.equal(anonimiseer("Jansen werd aangehouden.", ["Piet Jansen"]), "De verdachte werd aangehouden.");
  console.log("✓ OM behoudt andere personen met dezelfde voor- of achternaam als een verdachte");
}
