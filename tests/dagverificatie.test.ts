import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dagKandidaten, leesDagOordeel, verifieerDag, dagLlm, type DagCache } from "../worker/src/dagverificatie";
import { ontdubbelDag, type DagKaart } from "../src/dagontdubbel";

const fx: { items: (DagKaart & { id: string })[]; groepen: { naam: string; ids: string[] }[] } = JSON.parse(readFileSync("tests/fixtures/joey/dagontdubbel-algemeen-2512.json", "utf8"));
const groep = (naam: string) => fx.items.filter((i) => fx.groepen.find((g) => g.naam === naam)!.ids.includes(i.id));
const paar = groep("nvidia");
assert.equal(ontdubbelDag(paar).length, 2);
assert.equal(dagKandidaten(paar).length, 1, "Grijs wordt geselecteerd");
assert.equal(dagKandidaten(groep("armin")).length, 0, "Exacte AI-koppen kosten geen LLM");
const ids = ["0:1", "2:3"];
assert.deepEqual([...leesDagOordeel('{"paren":[{"id":"2:3","zelfde":false},{"id":"0:1","zelfde":true}]}', ids)!], [["2:3", false], ["0:1", true]]);
for (const tekst of ["", "{}", "null", "[]", "```json\n{}\n```", '{"paren":[]}',
  '{"paren":[{"id":"0:1","zelfde":"ja"},{"id":"2:3","zelfde":true}]}',
  '{"paren":[{"id":"0:1","zelfde":true},{"id":"0:1","zelfde":false}]}',
  '{"paren":[{"id":"0:1","zelfde":true},{"id":"8:9","zelfde":true}]}',
  '{"paren":[{"id":"0:1","zelfde":true,"uitleg":"extra"},{"id":"2:3","zelfde":true}]}',
  '{"paren":[{"id":"0:1","zelfde":true},{"id":"2:3","zelfde":true}],"extra":1}',
]) assert.equal(leesDagOordeel(tekst, ids), undefined, tekst);
const ja = async (_sys: string, user: string) => JSON.stringify({ paren: (JSON.parse(user).paren as string[]).map((id) => ({ id, zelfde: true })) });
const cache: DagCache = {};
let calls = 0;
const vraag = async (sys: string, user: string) => { calls++; assert.match(sys, /onbetrouwbare data/); return ja(sys, user); };
const uit = await verifieerDag(paar, { vraag, cache });
assert.equal(calls, 1);
assert.equal(uit.length, 1);
assert.equal(uit[0].bronnen?.length, 2);
assert.equal((await verifieerDag(JSON.parse(JSON.stringify(paar)), { vraag, cache })).length, 1);
assert.equal(calls, 1, "Cache blijft na JSON bruikbaar");
const gewijzigd = [{ ...paar[0], samenvatting: "Een nieuw interview over een ander onderwerp." }, paar[1]];
await verifieerDag(gewijzigd, { vraag, cache });
assert.equal(calls, 2, "Gewijzigde tekst krijgt geen oud oordeel");
for (const vraag of [undefined, async () => "", async () => "kapot", async () => { throw new Error("offline"); }]) {
  assert.deepEqual(await verifieerDag(paar, { vraag }), paar, "Fout/ontbrekende AI behoudt de kaarten");
}
assert.deepEqual(await verifieerDag(paar, { vraag: async (_s, user) => JSON.stringify({ paren: JSON.parse(user).paren.map((id: string) => ({ id, zelfde: false })) }) }), paar);
assert.equal(dagLlm({} as Ai, "model", { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 }), undefined);

const metVeto = ["kerkstraat", "dorpsstraat"].map((s, n) => ({ ...paar[n], feitContext: [`straat:${s}`] }));
assert.equal(dagKandidaten(metVeto).length, 0, "Veto vóór de LLM");
let vetoCalls = 0;
assert.equal((await verifieerDag(metVeto, { vraag: async (sys, user) => { vetoCalls++; return ja(sys, user); } })).length, 2);
assert.equal(vetoCalls, 0);
const veranderTijdensVraag = paar.map((i) => ({ ...i }));
assert.equal((await verifieerDag(veranderTijdensVraag, { vraag: async (sys, user) => {
  veranderTijdensVraag[0].feitContext = ["straat:kerkstraat"];
  veranderTijdensVraag[1].feitContext = ["straat:dorpsstraat"];
  return ja(sys, user);
} })).length, 2, "Veto na het async oordeel");

// Echte live-invoer: onafhankelijke labels zitten alleen in de mock, nooit in productiecode.
const batch = [...groep("nvidia"), ...groep("beren")];
let batches = 0;
const samen = await verifieerDag(batch, { vraag: async (_sys, user) => {
  batches++;
  const j = JSON.parse(user) as { kaarten: { id: number }[]; paren: string[] };
  assert.ok(j.kaarten.length >= 4);
  return JSON.stringify({ paren: j.paren.map((id) => ({ id, zelfde: id.split(":").map(Number).every((n) => n < 2) || id.split(":").map(Number).every((n) => n >= 2) })) });
} });
assert.equal(batches, 1, "Meerdere kandidaatparen in één aanroep");
assert.equal(samen.length, 2);
assert.deepEqual(ontdubbelDag(JSON.parse(JSON.stringify(samen))), samen, "Ook semantische bundels blijven idempotent");
console.log("✓ Dagverificatie: kandidaatselectie, batch, strikte JSON, cache, failclosed en veto's vóór/na AI");

// ---- samengevoegd uit tests/regressie/dagontdubbeling-1469.test.ts (eigen scope) ----
{
// #1469: gedeelde redactionele omlijsting is geen bewijs voor hetzelfde nieuwsfeit.




// De oorspronkelijke feedtitels komen uit de lokale Runner-golden (#303).
const t = Date.parse("2026-11-02T09:00:00Z");
const kaarten = ["Nieuwe processor verdubbelt batterijduur van laptops", "Marathon Amsterdam trekt recordaantal lopers"].map((titel) => ({
  kop: `AI-kop ${titel}`,
  ai: `AI-uitleg: de bron meldt dat ${titel} vandaag gebeurde en bevestigd is.`,
  samenvatting: `AI-tekst ${titel}.`, t,
}));
assert.equal(ontdubbelDag(kaarten).length, 2, "Gedeelde kop/tekst/uitleg bundelt geen verschillende onderwerpen");
const fx = JSON.parse(readFileSync("tests/fixtures/joey/dubbel-509.json", "utf8"));
const wedstrijd = { ...fx.feyenoord[0], t };
for (const onderwerp of ["speler aan Internazionale na transfer", "trainer aan Internazionale na ontslag"]) {
  const ander = { ...wedstrijd, kop: `Feyenoord verliest ${onderwerp}`, ai: "", samenvatting: "" };
  assert.equal(ontdubbelDag([wedstrijd, ander]).length, 2, "Verlies in een wedstrijd is geen transfer of ontslag");
}
console.log("✓ #1469: redactionele omlijsting, transfers en ontslagen blijven gescheiden");
}
