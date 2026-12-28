import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OPEN_BRONNEN, openLicentie, openBron } from "../../src/open-bronnen";
import { maakBewaard, leesBewaard, toonBewaard, werkBewaardBij } from "../../src/bewaard";
import { voorafArtikels } from "../../worker/src/run-samenvatten";
import { runArt } from "../../worker/src/ophalen";
import { wisRobotsCache } from "../../worker/src/open-robots";
import { OPEN_UA } from "../../src/open-bronnen";
import { normLink } from "../../src/linknorm";
import type { Data, Item } from "../../src/types";

// Echte publicatiefixture uit #1585; ook met nieuwe metadata blijft de controle verplicht.
const fx = JSON.parse(readFileSync("tests/fixtures/brandweer-0900-0904-2812.json", "utf8"));
const item: Item = { ...fx.item, geverifieerd: true, aanvulling: ["Stop niet zelf met uw medicijn. Neem contact op met uw arts."],
  bronnen: [openLicentie({ site: "CBG", href: "https://www.cbg-meb.nl/actueel/nieuws/2026/12/28/waarschuwing" })] };
const dag = "2026-12-28";
const lees = (b: unknown) => leesBewaard({ getItem: () => JSON.stringify([b]) })[0];
const bewaard = lees(maakBewaard(item, dag));
assert.deepEqual(bewaard.item.aanvulling, item.aanvulling);
assert.deepEqual(bewaard.item.bronnen, item.bronnen);
item.aanvulling!.push("Extra waarschuwing.");
assert.equal(bewaard.item.aanvulling!.length, 1, "eigen kopie");
assert.equal(toonBewaard(bewaard).item.aanvulling!.length, 1);
for (const velden of [{ geverifieerd: false }, { alleenLink: true }, { geverifieerd: undefined }]) {
  const b = lees({ ...bewaard, item: { ...bewaard.item, ...velden } });
  assert.equal(toonBewaard(b).item.aanvulling, undefined);
  assert.equal(b.item.aanvulling!.length, 1, "weergave wijzigt opslag niet");
}
const ongeldig = lees({ ...bewaard, item: { ...bewaard.item, aanvulling: [{}], bronnen: [{ ...item.bronnen[0], vermelding: {}, licentie: 42, licentieUrl: [] }] } });
assert.equal(ongeldig.item.aanvulling, undefined);
assert.equal(ongeldig.item.bronnen[0].vermelding, undefined);
assert.equal(ongeldig.item.bronnen[0].licentieUrl, undefined);
assert.equal(ongeldig.item.bronnen[0].licentie, undefined);
assert.ok(lees({ item: fx.item, dag }), "oude berichten zonder velden blijven leesbaar");
const sync = werkBewaardBij([bewaard], { gegenereerd: dag + "T12:00:00Z", items: [item] } as Data)[0];
assert.deepEqual(sync.item.aanvulling, item.aanvulling, "ook alleen gewijzigde waarschuwing wordt bijgewerkt");

const now = Date.parse(dag + "T12:00:00Z");
const tekst = fx.item.samenvatting.repeat(12);
const kandidaten = OPEN_BRONNEN.flatMap((p) => Array.from({ length: 7 }, (_, i) => ({
  cat: "nl", site: p.naam, href: `https://${p.domein}/nieuws/bericht-${i}`, t: `${p.naam} nieuws ${i}`, s: tekst, d: now,
})));
const clusters = kandidaten.map((b, i) => ({ key: String(i), cat: "nl", c: [b] }));
const jobs: any[] = [];
const c: any = { now, since: 0, clusters, todo: [...clusters], cands: kandidaten,
  st: { art: Object.fromEntries(kandidaten.map((b) => [normLink(b.href), [tekst]])), artAt: {}, diep: {} },
  env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_: string, init: any) => {
    const js = JSON.parse(init.body).jobs;
    jobs.push(...js);
    return Response.json(js.map((j: any) => ({ url: j.url, ok: false, status: 429, openWachtTot: now + 3 * 3600e3 })));
  } }) } },
};
await voorafArtikels(c);
assert.equal(jobs.length, 20, "nieuwe en gecachete artikelen delen maximum");
assert.equal(jobs.filter((j) => openBron(j.url)?.id === "prorail").length, 5);
assert.ok(jobs.every((j) => j.kind === "art"), "geen Jina of beelden");
const eerste = jobs[0].url;
assert.equal(c.st.openPoging[normLink(eerste)].wachtTot, now + 3 * 3600e3);
c.clusters = [clusters.find((k) => k.c[0].href === eerste)]; c.todo = [...c.clusters];
await voorafArtikels(c);
assert.equal(jobs.length, 20, "geen tweede verse fetch in dezelfde run");
c.now += 2 * 3600e3;
await voorafArtikels(c);
assert.equal(jobs.length, 20, "Retry-After geldt ook voor gecachete artikelen");
console.log("✓ #1586: verversbudget, verse cache, Retry-After, tekst-only en veilige bewaarde metadata");

// Ook verversen bereikt de echte robots-/UA-controle; weigering krijgt geen alternatief.
const origineelFetch = globalThis.fetch;
try {
  for (const robotsWeigert of [true, false]) {
    wisRobotsCache();
    const verzoeken: string[] = [];
    globalThis.fetch = (async (input: any, init: any) => {
      const url = String(input instanceof Request ? input.url : input);
      verzoeken.push(url);
      assert.equal(new Headers(init?.headers).get("User-Agent"), OPEN_UA);
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\n" + (robotsWeigert ? "Disallow: /" : "Allow: /"));
      return new Response("geweigerd", { status: 403 });
    }) as typeof fetch;
    const k = clusters.find((k) => openBron(k.c[0].href)?.id === "cpb")!;
    const l = normLink(k.c[0].href);
    const ctx: any = { now, since: 0, clusters: [k], todo: [k], st: { art: { [l]: [tekst] } },
      env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_: string, init: any) => {
        const uit = [];
        for (const j of JSON.parse(init.body).jobs) uit.push(await runArt(j, now));
        return Response.json(uit);
      } }) } } };
    await voorafArtikels(ctx);
    assert.equal(verzoeken.length, robotsWeigert ? 1 : 2);
    assert.deepEqual(ctx.st.art[l], []);
    ctx.now += 4 * 3600e3;
    await voorafArtikels(ctx);
    assert.equal(verzoeken.length, robotsWeigert ? 1 : 2, "weigering blijft definitief");
  }
} finally { globalThis.fetch = origineelFetch; wisRobotsCache(); }

// Routineartikelen blijven verversen; gewijzigde broninhoud verliest oude uitgebreide uitleg.
{
  const k = clusters.find((k) => openBron(k.c[0].href)?.id === "cpb")!;
  const l = normLink(k.c[0].href);
  let aantal = 0;
  const ctx: any = { now, since: 0, clusters: [], todo: [], routineClusters: [{ k, items: [] }],
    st: { art: { [l]: [tekst] }, artAt: { [l]: now - 3600e3 }, diep: { [l]: { uitleg: ["Oude uitleg."] } } },
    env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_: string, init: any) => {
      const js = JSON.parse(init.body).jobs;
      aantal += js.length;
      return Response.json(js.map((j: any) => ({ url: j.url, ok: true, status: 200, json: [tekst + " Nieuwe informatie."] })));
    } }) } } };
  await voorafArtikels(ctx);
  assert.equal(aantal, 1);
  assert.deepEqual(ctx.st.art[l], [tekst + " Nieuwe informatie."]);
  assert.equal(ctx.st.diep[l], undefined);
  assert.equal(ctx.st.artAt[l], now);
  await voorafArtikels(ctx);
  assert.equal(aantal, 1, "verse routinebron niet opnieuw ophalen");
}
