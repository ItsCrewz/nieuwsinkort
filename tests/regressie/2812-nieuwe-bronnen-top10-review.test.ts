import assert from "node:assert/strict";
import { OPEN_BRONNEN, type OpenId } from "../../src/open-bronnen";
import { cluster, normLink } from "../../worker/src/cluster";
import { runArt, runJob } from "../../worker/src/ophalen";
import { bewaarOpenWachttijden, haalOpenArtikelen, ontdubbelOpen } from "../../worker/src/open-run";
import { wisRobotsCache } from "../../worker/src/open-robots";
import { verdeelJobs } from "../../worker/src/tier";

const MIN = 60e3;
const urlVan = (id: OpenId) => {
  const p = OPEN_BRONNEN.find((b) => b.id === id)!;
  if (id === "eu") return "https://" + p.domein + "/nieuws-en-evenementen/nieuws/gezamenlijk_nl";
  if (id === "prorail") return "https://www.prorail.nl/nieuws/gezamenlijk";
  if (id === "cpb") return "https://www.cpb.nl/publicatie/gezamenlijk";
  if (id === "surf") return "https://www.surf.nl/nieuws/gezamenlijk";
  return "https://www." + p.domein + "/actueel/nieuws/2026/12/28/gezamenlijk";
};
const cand = (id: OpenId, d: number, t = "Nieuwe maatregelen beschermen gegevens van alle burgers") =>
  ({ cat: "nl", site: OPEN_BRONNEN.find((b) => b.id === id)!.naam, href: urlVan(id), t, s: "", d });

{
  const now = Date.UTC(2026, 11, 28, 12, 0);
  for (const p of OPEN_BRONNEN) {
    const job = { url: "https://www." + p.domein + "/rss", kind: "feed" };
    const bron = p.id === "eu" ? { ...job, url: "https://" + p.domein + "/rss" } : job;
    for (const mislukt of [false, true]) {
      const entry = mislukt
        ? { at: 0, poging: now, r: { url: bron.url, ok: false } }
        : { at: now, r: { url: bron.url, ok: true } };
      const cache = new Map([[bron.url, entry]]);
      for (const tier of ["5", "15", "30", "alles"] as const) {
        for (const na of [0, 30 * MIN, 59 * MIN, 60 * MIN - 1]) {
          const v = verdeelJobs([bron], tier, cache, 0, now + na);
          assert.equal(v.uitvoeren.length, 0, p.id + " na " + na);
          assert.equal(v.uitCache.length, 1);
        }
        assert.equal(verdeelJobs([bron], tier, cache, 0, now + 60 * MIN).uitvoeren.length, 1, p.id);
      }
      assert.equal(verdeelJobs([bron], "alles", cache, 0, now - 1).uitvoeren.length, 0, "klok terug");
    }
  }
  const bestaand = { url: "https://www.youtube.com/feeds/videos.xml?channel_id=test", kind: "feed" };
  const cache = new Map([[bestaand.url, { at: now, r: { url: bestaand.url, ok: true } }]]);
  assert.equal(verdeelJobs([bestaand], "alles", cache, 0, now + 5 * MIN).uitvoeren.length, 1);
  console.log("✓ nieuwe feeds wachten minimaal een volledig uur; bestaande bronnen blijven ongewijzigd");
}

{
  const origFetch = globalThis.fetch, origNow = Date.now;
  let now = Date.UTC(2026, 11, 28, 22, 30);
  try {
    Date.now = () => now;
    for (const geval of ["seconden", "datum", "503", "robots", "kort", "ongeldig"] as const) {
      wisRobotsCache();
      const start = now;
      const wacht = geval === "kort" ? 10 * MIN : 120 * MIN;
      const header = geval === "datum" ? new Date(start + wacht).toUTCString()
        : geval === "kort" ? "600" : geval === "ongeldig" ? "later" : "7200";
      let weiger = true;
      let artikelVerzoeken = 0;
      globalThis.fetch = (async (input: any) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith("/robots.txt")) {
          if (weiger && geval === "robots") return new Response("nee", { status: 429, headers: { "Retry-After": header } });
          return new Response("User-agent: *\nAllow: /", { headers: { "content-type": "text/plain" } });
        }
        artikelVerzoeken++;
        if (weiger) return new Response("nee", { status: geval === "503" ? 503 : 429, headers: { "Retry-After": header } });
        return new Response("<html><body><div class='field--name-body'><p>Het CPB verwacht dat de Nederlandse economie volgend jaar groeit door hogere investeringen en meer bestedingen van huishoudens.</p></div></body></html>", { headers: { "content-type": "text/html" } });
      }) as typeof fetch;

      let fetcherVerzoeken = 0;
      const resultaten: any[] = [];
      const env = { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => {
        const jobs = JSON.parse(init.body).jobs;
        const uit = [];
        for (const j of jobs) {
          fetcherVerzoeken++;
          const r = await runArt(j, Date.now());
          resultaten.push(r);
          uit.push(r);
        }
        return Response.json(uit);
      } }) } };
      const b = cand("cpb", start, "CPB verwacht groei van de Nederlandse economie");
      let st: any = { datum: "2026-12-28", art: {} };
      const l = normLink(b.href);
      const run = async () => {
        const clusters = cluster([{ ...b }]);
        const c: any = { st, env, since: 0, now, clusters, todo: [...clusters], cands: clusters.flatMap((k) => k.c) };
        await haalOpenArtikelen(c);
        st = JSON.parse(JSON.stringify(st));
        return c;
      };

      await run();
      assert.equal(fetcherVerzoeken, 1, geval);
      if (geval === "ongeldig") {
        assert.equal(resultaten[0].openWachtTot, undefined);
        assert.equal(st.openPoging[l].wachtTot, undefined);
      } else {
        assert.equal(resultaten[0].openWachtTot, start + wacht, geval);
        assert.equal(st.openPoging[l].wachtTot, start + wacht, geval);
      }
      const eersteArtikelen = artikelVerzoeken;
      weiger = false;
      const minimum = geval === "ongeldig" || geval === "kort" ? 60 * MIN : wacht;
      for (const na of [5 * MIN, 60 * MIN, minimum - 1].filter((x) => x < minimum)) {
        now = start + na;
        await run();
        assert.equal(fetcherVerzoeken, 1, geval + " te vroeg na " + na / MIN);
      }
      assert.equal(artikelVerzoeken, eersteArtikelen, geval);

      if (minimum > 90 * MIN) {
        // Middernacht: de dagelijkse state wordt vernieuwd, de gevraagde wachttijd blijft.
        const nieuw: any = { datum: "2026-12-29", art: {} };
        bewaarOpenWachttijden(st, nieuw, now);
        st = nieuw;
        await run();
        assert.equal(fetcherVerzoeken, 1, geval + " over middernacht");
      }
      now = start + minimum;
      const c = await run();
      assert.equal(fetcherVerzoeken, 2, geval + " na afloop");
      assert.ok(st.art[l]?.length, geval + ": " + JSON.stringify(resultaten.at(-1)));
      assert.equal(c.todo.length, 1, geval);
      assert.equal(st.openPoging[l], undefined, geval);
      now = start + 24 * 60 * MIN;
    }

    wisRobotsCache();
    globalThis.fetch = (async (input: any) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith("/robots.txt")) return new Response("nee", { status: 503, headers: { "Retry-After": "7200" } });
      throw new Error("feed mag niet worden opgehaald");
    }) as typeof fetch;
    const feed = await runJob({ url: "https://www.surf.nl/rss", kind: "feed" }, 0);
    assert.equal(feed.ok, false);
    assert.equal(feed.openWachtTot, now + 120 * MIN);

    const leeg: any = { datum: "2026-12-30" };
    bewaarOpenWachttijden({ datum: "2026-12-29", openPoging: { oud: { at: now - 3 * 60 * MIN, n: 1, wachtTot: now } } } as any, leeg, now);
    assert.deepEqual(leeg, { datum: "2026-12-30" });
  } finally {
    globalThis.fetch = origFetch;
    Date.now = origNow;
    wisRobotsCache();
  }
  console.log("✓ artikelen van nieuwe bronnen bewaren en respecteren Retry-After");
}

{
  const now = Date.now();
  const bestaand = { cat: "nl", site: "NU.nl", href: "https://www.nu.nl/economie/1/gezamenlijk", t: "Nieuwe maatregelen beschermen gegevens van alle burgers", s: "", d: now };
  for (const a of OPEN_BRONNEN) for (const b of OPEN_BRONNEN) {
    if (a.id === b.id) continue;
    const cs = [cand(a.id, now - 1000), cand(b.id, now, "NIEUWE maatregelen beschermen gegevens van alle burgers!"), { ...bestaand }];
    const c: any = { st: {}, cands: cs, clusters: cluster(cs) };
    c.todo = [...c.clusters];
    ontdubbelOpen(c);
    assert.deepEqual(c.clusters.map((k: any) => k.c[0].href).sort(), [urlVan(a.id), bestaand.href].sort(), a.id + "/" + b.id);
    assert.deepEqual(c.todo.map((k: any) => k.c[0].href).sort(), [urlVan(a.id), bestaand.href].sort(), a.id + "/" + b.id);
  }

  // Een eerder gepubliceerd bericht blijft staan, ook als een ander bericht ouder is.
  const cs = [cand("cpb", now - 1000), cand("surf", now)];
  const c: any = { st: { openDag: { surf: [normLink(urlVan("surf"))] } }, cands: cs, clusters: cluster(cs) };
  ontdubbelOpen(c);
  assert.deepEqual(c.clusters.map((k: any) => k.c[0].href), [urlVan("surf")]);

  const verschillend = [cand("cpb", now, "Economie groeit door hogere investeringen"), cand("surf", now, "Universiteiten krijgen nieuw beveiligd netwerk")];
  const d: any = { st: {}, cands: verschillend, clusters: cluster(verschillend) };
  ontdubbelOpen(d);
  assert.equal(d.clusters.length, 2);
  console.log("✓ alle tien nieuwe bronnen worden onderling ontdubbeld; bestaande berichten blijven staan");
}
