// #1683: een kaart met gewijzigde bron staat op alleen link; bij een volle wachtrij gaat die voor op nieuwe berichten.
import assert from "node:assert/strict";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import kaart from "./fixtures/1683-herzien-bng.json";

const t0 = Date.parse("2026-12-30T10:00:00Z"), MIN = 60e3, CAP = 4;
const herzienCand: Cand = { cat: "tech", site: kaart.site, href: kaart.href, t: kaart.kop, s: `${kaart.ai} ${kaart.samenvatting}`, d: t0 - 120 * MIN };

// Nieuwe berichten met twee bronnen: die stonden vóór de fix altijd boven de oudere kaart met één bron.
const onderwerpen = ["Zwembad Heemstede sluit tijdelijk", "Spoorbrug Deventer weer open", "Kaasmarkt Alkmaar trekt recordpubliek", "Vuurtoren Texel krijgt verf",
  "Molenaar Kinderdijk stopt ermee", "Tulpenveiling Aalsmeer verhuist volgend voorjaar", "Havenkraan Vlissingen omgevallen", "IJsbaan Heerenveen verlengt seizoen"];
const nieuw: Cand[] = onderwerpen.flatMap((o, i) => ["NOS", "NU.nl"].map((site) => ({
  cat: "tech", site, href: `https://voorbeeld-${site === "NOS" ? "a" : "b"}.nl/${i}`, t: o,
  s: `${o}, meldt de organisatie woensdag. Bezoekers en omwonenden krijgen daarover deze week een brief met uitleg.`, d: t0 - i * MIN,
})));

const ai: any = {
  run: async (_m: string, o: any) => {
    const user = String(o.messages[1].content);
    if (user.includes("Te controleren:\n")) {
      const paren = JSON.parse(user.split("Te controleren:\n")[1]);
      return { response: JSON.stringify({ items: paren.map((p: any) => ({ id: p.id, ok: true })) }) };
    }
    const lijst = JSON.parse(user.split("Berichten:\n")[1].split("\nVolg per bericht")[0]);
    return { response: JSON.stringify({ items: lijst.map((b: any) => ({ id: b.id, kop: b.titel.split(" | ")[0], ai: b.tekst.split(". ")[0] + ".", samenvatting: b.tekst.split(" // ")[0], punten: [] })) }) };
  },
};

const st: any = { datum: "2026-12-30", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} };
async function draai(cands: Cand[], now: number, stand: any = st, cap = CAP) {
  const c: any = {
    U: "2026-12-30", A: { iso: "2026-12-30" }, BUDGET: 9000, CAP: cap, force: true, interval: 60, model: "m", now, since: now - 24 * 3600e3, st: stand,
    env: {
      NIEUWS: { get: async () => null, put: async () => {} }, AI: ai,
      FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([]) }) },
    },
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    clusters: cluster(cands.map((x) => ({ ...x }))), cands, statItems: [], buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} },
  };
  await samenvattingen(c); await voorafArtikels(c); await budget(c); await items(c);
  return c;
}

const sleutel = normLink(kaart.href);
const eerste = await draai([herzienCand], t0);
const oudeMerk = st.sums[eerste.clusters[0].key]?.geverifieerd;
assert.ok(oudeMerk, "eerste run maakt een goedgekeurde samenvatting");

const gewijzigd = { ...herzienCand, s: `${herzienCand.s} De bank verwacht het probleem donderdag op te lossen.` };
const c = await draai([gewijzigd, ...nieuw], t0 + 30 * MIN);
assert.equal(c.clusters.length, onderwerpen.length + 1, "elk bericht een eigen cluster");
const k = c.clusters.find((x: any) => x.c.some((b: any) => normLink(b.href) === sleutel));
assert.ok(c.herzienClusters.has(k.key), "bronwijziging herkend");
assert.ok(c.sumOf(k), "de gewijzigde kaart krijgt in dezelfde run weer een samenvatting");
assert.notEqual(st.sums[k.key].geverifieerd, oudeMerk);
assert.equal(c.clusters.filter((x: any) => x !== k && c.sumOf(x)).length, CAP - 1, "de overige plekken blijven voor nieuwe berichten; maximum per run ongewijzigd");
console.log("✓ #1683: gewijzigde kaart gaat voor in de wachtrij");

// Meerdere gewijzigde kaarten tegelijk: eerst elk een samenvatting (los, F1/Voetbal/Auto mogen er één per run), dan de bron wijzigen.
const titels = [...onderwerpen, "Stadsmolen Weert draait weer", "Veerpont Gorinchem uit de vaart", "Bloemencorso Zundert zoekt vrijwilligers"];
const kaartje = (cat: string, i: number): Cand => ({
  cat, site: "NOS", href: `https://voorbeeld-a.nl/h/${i}`, t: titels[i],
  s: `${titels[i]}, meldt de organisatie woensdag. Bezoekers en omwonenden krijgen daarover deze week een brief met uitleg.`, d: t0 - 120 * MIN,
});

// `cats` van langst naar kortst wachtend; geeft terug welke kaarten (index) opnieuw een samenvatting kregen.
async function herzie(cats: string[], cap: number) {
  const stand: any = { ...structuredClone(st), neurons: 0, calls: 0, sums: {}, links: {}, hashes: {}, art: {}, artJ: {}, aiGezien: {} };
  const kaarten = cats.map(kaartje);
  const keys: string[] = [];
  for (const k of kaarten) keys.push((await draai([k], t0, stand, cap)).clusters[0].key);
  keys.forEach((key, i) => { assert.ok(stand.sums[key], "beginsamenvatting"); stand.aiGezien[key] = t0 - (cats.length - i) * MIN; });
  const gewijzigd = kaarten.map((k) => ({ ...k, s: `${k.s} De organisatie verwacht donderdag meer te weten.` }));
  // omgekeerd aangeboden, zodat de volgorde niet toevallig uit de invoer komt
  const run = await draai([...gewijzigd].reverse(), t0 + 30 * MIN, stand, cap);
  assert.equal(run.herzienClusters.size, cats.length, "alle bronwijzigingen herkend");
  return keys.flatMap((key, i) => run.sumOf(run.clusters.find((x: any) => x.key === key)) ? [i] : []);
}

assert.deepEqual(await herzie(["nl", "tech", "haarlem", "sport"], 4), [0, 1], "CAP 4: hooguit 2, langst wachtend eerst, ook niet via de gewone selectie");
assert.deepEqual(await herzie(Array(10).fill("nl"), 15), [0, 1, 2, 3, 4, 5, 6], "CAP 15: hooguit 7");
console.log("✓ #1683: gewijzigde kaarten samen hooguit de helft, langst wachtend eerst");

assert.deepEqual(await herzie(["f1", "f1", "f1", "voetbal", "voetbal", "auto", "auto"], 15), [0, 3, 5], "F1/Voetbal/Auto: één per run");
console.log("✓ #1683: voorrang houdt de rubriekgrens voor F1, Voetbal en Auto aan");
