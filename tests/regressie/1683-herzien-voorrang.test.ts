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
async function draai(cands: Cand[], now: number) {
  const c: any = {
    U: "2026-12-30", A: { iso: "2026-12-30" }, BUDGET: 9000, CAP, force: true, interval: 60, model: "m", now, since: now - 24 * 3600e3, st,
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
