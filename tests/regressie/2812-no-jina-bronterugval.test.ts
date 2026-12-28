// DO-30: geen r.jina.ai; terugval op toegestane en primaire bronnen, neutrale links en dagelijkse meting.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { Fetcher, runJob, runArtJ } from "../../worker/src/ophalen";
import { wisRobotsCache, leesRobots } from "../../worker/src/robots";
import { routine, samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { kort, leesVerder } from "../../worker/src/run-uitleg";
import { wegschrijven } from "../../worker/src/run-opslaan";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import { isPrimair, beveiligData } from "../../src/brontoegang";
import { magPubliceren } from "../../src/publicatie";
import { metHoofdselectie, berekenBody, voorafTekst, etag, dagdata } from "../../src/dagdata";
import { berichtHtml } from "../../src/berichthtml";
import { DetailView } from "../../src/detail";
import { onRequestGet as meerGet } from "../../functions/meer";

const now = Date.parse("2026-12-28T12:00:00Z");
const echteNow = Date.now;
Date.now = () => now;

const primairTekst = "De minister presenteerde vandaag in Den Haag het nieuwe klimaatplan om de uitstoot van broeikasgassen te verminderen. Het plan omvat meer windenergie op zee, elektrische voertuigen en strengere isolatienormen voor woningen.";
const nosTekst = "De minister presenteerde in Den Haag een nieuw klimaatplan met extra windenergie op zee. Volgens het kabinet moeten ook woningen beter worden geïsoleerd en rijden er meer elektrische voertuigen.";
const geheim = "GEHEIMBLOKKADE De minister zou volgens onbevestigde berichten ook een belasting van negentig procent invoeren voor alle huishoudens.";

const cand = (site: string, href: string, t: string, s: string, cat = "nl"): Cand => ({ cat, site, href, t, s, d: now });
const geblokkeerd = () => cand("Telegraaf", "https://www.telegraaf.nl/nieuws/klimaatplan", "Minister presenteert nieuw klimaatplan GEHEIMKOP", geheim);
const nos = () => cand("NOS", "https://nos.nl/artikel/klimaatplan", "Minister presenteert nieuw klimaatplan", nosTekst);
const primair = () => cand("Rijksoverheid", "https://www.rijksoverheid.nl/actueel/nieuws/klimaatplan", "Minister presenteert nieuw klimaatplan", primairTekst);

function opslag() {
  const m = new Map<string, any>();
  return { m, get: async (k: string) => structuredClone(m.get(k)), put: async (k: string, v: any) => { m.set(k, structuredClone(v)); }, delete: async (k: string) => { m.delete(k); } };
}

function context(cands: Cand[], opties: { blok?: Record<string, string>; artikelen?: Record<string, string[]>; apart?: boolean; st?: any; opslag?: any } = {}) {
  const jobs: { url: string; kind: string }[] = [];
  const prompts: any[] = [];
  const st: any = opties.st || { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} };
  const clusters = opties.apart ? cands.map((b) => ({ key: normLink(b.href), cat: b.cat, c: [b], tok: new Set<string>(), tokS: new Set<string>(), leden: [] })) : cluster([...cands]);
  const env: any = {
    NIEUWS: { get: async () => null, put: async () => {} },
    FETCHER: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (_u: string, init: any) => {
          const js = JSON.parse(init.body).jobs as { url: string; kind: string }[];
          jobs.push(...js);
          return Response.json(js.map((j) => {
            if (j.kind === "og") return { url: j.url, ok: true, status: 200, ms: 1, text: "" };
            if (opties.blok?.[j.url]) return { url: j.url, ok: false, status: 403, ms: 1, err: opties.blok[j.url], geblokkeerd: true, json: [] };
            return { url: j.url, ok: true, status: 200, ms: 1, json: opties.artikelen?.[j.url] || [] };
          }));
        },
      }),
    },
    AI: {
      run: async (_m: string, opts: any) => {
        const user = String(opts?.messages?.[1]?.content || "");
        const m = user.match(/Berichten:\n(\[[\s\S]*\])/);
        if (!m) return { response: "{}" };
        const lijst = JSON.parse(m[1]);
        prompts.push(...lijst);
        return { response: JSON.stringify({ items: lijst.map((x: any) => ({
          id: x.id,
          kop: "Minister presenteert nieuw klimaatplan",
          ai: "De minister presenteerde in Den Haag een nieuw klimaatplan met meer windenergie op zee.",
          samenvatting: "Het klimaatplan omvat meer windenergie op zee, elektrische voertuigen en betere isolatie van woningen.",
          punten: [],
        })) }) };
      },
    },
  };
  const c: any = {
    U: "2026-12-28", A: { iso: "2026-12-28" }, BUDGET: 9000, CAP: 20, env, force: true, interval: 60, model: "m", now, since: now - 3600e3, st,
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    clusters, cands, statItems: [], buitenL: new Set(), opslag: opties.opslag || opslag(),
    ytControles: true, verwerkYt: () => {}, voegYtToe: () => {},
  };
  return { c, jobs, prompts };
}

async function draai(c: any) {
  await samenvattingen(c);
  await voorafArtikels(c);
  await budget(c);
  await items(c);
  await fotos(c);
}

// 1. Geen enkel verzoek naar r.jina.ai, ook niet via een oude artj-job.
{
  const oud = globalThis.fetch;
  const verzoeken: string[] = [];
  let pagina = "";
  let robots = "User-agent: *\nAllow: /";
  let status = 200;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    verzoeken.push(url);
    if (url.endsWith("/robots.txt")) return new Response(robots, { headers: { "content-type": "text/plain" } });
    return new Response(pagina, { status, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  try {
    wisRobotsCache();
    assert.equal((await runJob({ url: "https://www.telegraaf.nl/a", kind: "artj" }, 0)).ok, false);
    assert.equal((await runArtJ({ url: "https://nos.nl/a", kind: "artj" }, 0)).ok, false);
    assert.equal((await runJob({ url: "https://www.nu.nl/a", kind: "art" }, 0)).geblokkeerd, true);
    assert.equal(verzoeken.length, 0, "bekende geblokkeerde uitgevers worden niet opgehaald");

    const artikel = "<html><head><title>Klimaatplan</title></head><body><article><p>" + primairTekst + "</p></article></body></html>";
    pagina = artikel;
    const goed = await runJob({ url: "https://www.rijksoverheid.nl/a", kind: "art" }, 0);
    assert.equal(goed.ok, true);
    assert.ok(goed.json.length > 0);

    status = 403;
    assert.equal((await runJob({ url: "https://weigert.example/a", kind: "art" }, 0)).geblokkeerd, true);
    status = 200;
    pagina = '<html><script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}<\/script><body><article><p>' + primairTekst + "</p></article></body></html>";
    const betaald = await runJob({ url: "https://betaald.example/a", kind: "art" }, 0);
    assert.equal(betaald.geblokkeerd, true);
    assert.deepEqual(betaald.json, []);
    pagina = "<html><head><title>Just a moment...</title></head><body>challenge</body></html>";
    assert.equal((await runJob({ url: "https://challenge.example/a", kind: "art" }, 0)).geblokkeerd, true);

    robots = "User-agent: *\nDisallow: /prive";
    const voor = verzoeken.length;
    assert.equal((await runJob({ url: "https://robots.example/prive/a", kind: "art" }, 0)).geblokkeerd, true);
    assert.deepEqual(verzoeken.slice(voor), ["https://robots.example/robots.txt"]);
    assert.equal(leesRobots("User-agent: *\nAllow: /\nContent-Signal: ai-input=no", "https://x.example/a").bron, false);
    assert.equal(leesRobots("User-agent: *\nDisallow: /prive\nAllow: /prive/open", "https://x.example/prive/open").artikel, true);

    globalThis.fetch = (async (input: any) => {
      const url = String(input);
      verzoeken.push(url);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return new Response(null, { status: 302, headers: { location: "https://myprivacy.dpgmedia.nl/consent" } });
    }) as typeof fetch;
    assert.equal((await runJob({ url: "https://cookie.example/a", kind: "art" }, 0)).geblokkeerd, true);
    assert.ok(!verzoeken.some((u) => u.includes("myprivacy.dpgmedia.nl")), "cookiemuur wordt niet gevolgd");
    assert.ok(!verzoeken.some((u) => u.includes("jina.ai")), "geen verzoek naar r.jina.ai");
  } finally {
    globalThis.fetch = oud;
    wisRobotsCache();
  }
  console.log("✓ geen Jina; blokkades, betaalmuur, cookiemuur en robots herkend");
}

// 2. Primaire bron gaat voor, ook als die in een apart cluster staat.
{
  for (const u of ["https://www.rijksoverheid.nl/a", "https://www.politie.nl/a", "https://www.veiligheidsregio-kennemerland.nl/a", "https://www.haarlem.nl/a", "https://uitspraken.rechtspraak.nl/a", "https://www.cbs.nl/a", "https://www.knmi.nl/a", "https://bedrijf.example/persberichten/a"]) assert.equal(isPrimair(u), true, u);
  assert.equal(isPrimair("https://nos.nl/a"), false);
  assert.equal(isPrimair("https://rijksoverheid.nl.example.com/a"), false);

  const { c, jobs, prompts } = context([geblokkeerd(), nos(), primair()], { apart: true });
  // Alleen het geblokkeerde cluster samenvatten.
  c.clusters = [c.clusters[0]];
  await draai(c);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].bron, "Rijksoverheid");
  assert.ok(prompts[0].tekst.includes("broeikasgassen"));
  assert.ok(!prompts[0].tekst.includes("Volgens het kabinet"), "secundaire bron niet nodig als primaire bron bruikbaar is");
  const prompt = JSON.stringify(prompts);
  assert.ok(!prompt.includes("GEHEIM") && !prompt.includes("Telegraaf"), "geblokkeerde uitgever levert geen feiten");
  assert.ok(!jobs.some((j) => j.kind === "artj" || j.url.includes("jina.ai") || j.url.includes("telegraaf.nl")));
  assert.equal(c.items.length, 1);
  const i = c.items[0];
  assert.equal(i.alleenLink, undefined);
  assert.equal(i.bronnen[0].site, "Rijksoverheid");
  const link = i.bronnen.find((b: any) => b.site === "Telegraaf");
  assert.deepEqual(link, { site: "Telegraaf", href: "https://www.telegraaf.nl/nieuws/klimaatplan", alleenLink: true });
  assert.ok(magPubliceren(i));
  console.log("✓ primaire bron voor andere toegestane bronnen; geblokkeerde uitgever alleen als link");
}

// 3. Zonder primaire bron: andere toegestane bron. Dynamisch geblokkeerde alternatieven vallen af.
{
  const { c, prompts } = context([geblokkeerd(), nos()]);
  await draai(c);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].bron, "NOS");
  assert.ok(!JSON.stringify(prompts).includes("GEHEIM"));
  assert.ok(c.items[0].bronnen.some((b: any) => b.site === "Telegraaf"));

  const p = primair();
  const tweede = context([geblokkeerd(), p, nos()], { blok: { [p.href]: "robots.txt" } });
  await draai(tweede.c);
  assert.equal(tweede.prompts.length, 1);
  assert.equal(tweede.prompts[0].bron, "NOS", "geblokkeerde primaire bron wordt overgeslagen");
  assert.ok(!JSON.stringify(tweede.prompts).includes("broeikasgassen"));
  console.log("✓ andere toegestane bron als er geen toegankelijke primaire bron is");
}

// 4. Geen toegestane bron: neutrale kop, uitgever en Lees bij <uitgever>.
{
  const b = geblokkeerd();
  const st: any = { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: { [normLink(b.href)]: "oud" }, sums: { oud: { kop: "GEHEIMKOP oude kop", ai: geheim, samenvatting: geheim, punten: [], at: now } }, llm: {}, art: { [normLink(b.href)]: [geheim] }, artJ: { [normLink(b.href)]: 1 } };
  const { c, prompts, jobs } = context([b], { st });
  await draai(c);
  assert.equal(prompts.length, 0);
  assert.ok(!jobs.some((j) => j.url.includes("telegraaf.nl") || j.kind === "artj"));
  assert.equal(c.items.length, 1);
  const i = c.items[0];
  assert.equal(i.alleenLink, true);
  assert.equal(i.kop, "Nieuwsbericht van Telegraaf");
  assert.equal(i.ai, "Lees bij Telegraaf");
  assert.equal(i.samenvatting, "");
  assert.deepEqual(i.punten, []);
  assert.ok(!JSON.stringify(i).includes("GEHEIM"));
  assert.ok(magPubliceren(i));

  const html = renderToStaticMarkup(createElement(DetailView, { item: i, onBack: () => {}, bionic: false, dag: "2026-12-28" }));
  assert.match(html, /<h1 class="d-title"[^>]*>Nieuwsbericht van Telegraaf<\/h1>/);
  assert.match(html, /Lees bij Telegraaf/);
  assert.doesNotMatch(html, /GEHEIM|In het kort/);
  const server = berichtHtml('<html><head></head><body><div id="root"></div></body></html>', i, "2026-12-28");
  assert.match(server, /Lees bij Telegraaf/);
  assert.match(server, /noindex/);

  const tweede = cand("Telegraaf", "https://www.telegraaf.nl/nieuws/ander", "Ander bericht", "");
  const twee = context([geblokkeerd(), tweede], { apart: true });
  await draai(twee.c);
  assert.equal(metHoofdselectie({ items: twee.c.items }, now).items!.length, 2, "verschillende neutrale verwijzingen blijven apart");

  const oud = { items: [{ id: "abcdefgh", cat: "nl", kop: "GEHEIMKOP", ai: geheim, samenvatting: geheim, punten: [], bronnen: [{ site: "Telegraaf", href: b.href, ft: "GEHEIMKOP", fd: geheim }], meer: normLink(b.href), t: now }], dag_samenvatting: geheim, tab_samenvatting: { nl: { tekst: geheim } } };
  const schoon = beveiligData(oud);
  assert.ok(!JSON.stringify(schoon).includes("GEHEIM"), "oude opgeslagen data wordt niet meer geserveerd");
  const body = JSON.stringify(oud);
  const kv = { get: async (k: string) => k === "data-vooraf" ? voorafTekst("2026-12-28", await etag(body), body) : null };
  const resp = await dagdata({ request: new Request("https://nieuwsinkort.nl/data.json"), env: { NIEUWS: kv, ASSETS: { fetch: async () => new Response("", { status: 404 }) } } } as any);
  assert.ok(!(await resp.text()).includes("GEHEIM"));
  const gemengd = await berekenBody(null, { gegenereerd: new Date(now).toISOString(), items: oud.items }, null, now);
  assert.ok(!gemengd.includes("GEHEIM"));

  const meer = await meerGet({ request: new Request("https://nieuwsinkort.nl/meer?k=oud"), env: { NIEUWS: { get: async () => ({ items: { oud: { uitleg: [geheim], perBron: [] } } }) } } } as any);
  assert.equal(meer.status, 404);
  console.log("✓ neutrale verwijzing in Worker, server-HTML en frontend; oude caches geschoond");
}

// 5. Later ontdekte blokkade tijdens Lees verder maakt de kaart direct neutraal.
{
  const n = nos();
  const { c } = context([n], { blok: { [n.href]: "betaalmuur" } });
  await draai(c);
  assert.equal(c.items.length, 1);
  c.leesVid = async () => 0;
  c.runsLeft = 1;
  await leesVerder(c);
  assert.equal(c.items[0].alleenLink, true);
  assert.equal(c.items[0].ai, "Lees bij NOS");
  assert.deepEqual(c.meer, {});
  console.log("✓ later ontdekte betaalmuur werkt direct door");
}

// 6. Meting: unieke berichten per dag, behouden over runs en middernacht.
{
  const alleen = cand("NU.nl", "https://www.nu.nl/a/alleen", "Vissers herstellen beschadigde havenkade", "");
  const tweede = cand("AD", "https://www.ad.nl/a/klimaat", "Minister presenteert nieuw klimaatplan", "");
  const ops = opslag();
  const { c } = context([geblokkeerd(), primair(), tweede, alleen], { opslag: ops });
  await draai(c);

  // De opslagfase heeft alleen de benodigde contextvelden nodig; vul overige diagnosevelden met lege waarden.
  const vul = (c: any) => {
    c.st.somAfgekeurd ||= {}; Object.assign(c, {
      FACTOR: 1, T0: now, T1: now, W: { weer: {} }, artErr: {}, bronTier: "alles", bronstats: {}, dD: { removed: 0, groups: [] }, somAfgekeurd: {}, dF: { removed: 0, groups: [] }, dOut: [], diepN: 0, diepRun: 0,
      fOut: [], fg: { nieuw: 0, aiCall: 0, uitgesteld: 0, groups: [] }, gehaaldYt: [], jLinks: [], mc: [], meer: {}, meerKeys: [], nCovered: 0, nodig: [],
      ogLinks: [], ogOnbekend: [], results: [], stat: null, tabSam: {}, vd: { overgeslagen: [] }, xDiagnose: {}, ytGeblokkeerd: [], ytToegestaan: () => true,
    });
    return c;
  };
  // Controleer eerst de pure teller; daarna de volledige opslagfase.
  const { telBronnen, meetOverzicht } = await import("../../worker/src/bronterugval");
  let m = await telBronnen(undefined, now, [
    { href: geblokkeerd().href, uitkomst: "samenvatting" },
    { href: alleen.href, uitkomst: "leesBij" },
  ]);
  m = await telBronnen(m, now, [{ href: alleen.href, uitkomst: "leesBij" }]);
  assert.deepEqual(meetOverzicht(m).dagen["2026-12-28"], { geblokkeerd: 2, samenvatting: 1, leesBij: 1, wachtend: 0 });

  await wegschrijven(vul(c));
  assert.deepEqual(c.out.bronterugval.dagen["2026-12-28"], { geblokkeerd: 3, samenvatting: 2, leesBij: 1, wachtend: 0 });
  assert.deepEqual(c.out.meta.bronterugval, c.out.bronterugval);

  // Zelfde dag opnieuw: geen dubbeltelling.
  const opnieuw = context([geblokkeerd(), primair(), tweede, alleen], { opslag: ops, st: c.st });
  await draai(opnieuw.c);
  await wegschrijven(vul(opnieuw.c));
  assert.deepEqual(opnieuw.c.out.bronterugval.dagen["2026-12-28"], { geblokkeerd: 3, samenvatting: 2, leesBij: 1, wachtend: 0 });

  const morgen = context([alleen], { opslag: ops });
  morgen.c.now = Date.parse("2026-12-28T23:30:00Z"); // 29 december, 00:30 Nederlandse tijd
  await draai(morgen.c);
  await wegschrijven(vul(morgen.c));
  assert.deepEqual(morgen.c.out.bronterugval.dagen["2026-12-29"], { geblokkeerd: 1, samenvatting: 0, leesBij: 1, wachtend: 0 });
  assert.equal(morgen.c.out.bronterugval.totaal.geblokkeerd, 4);

  Date.now = () => morgen.c.now; const body = JSON.parse(await berekenBody(null, morgen.c.out, null, morgen.c.now));
  assert.deepEqual(body.bronterugval, morgen.c.out.bronterugval, "meting is openbaar uitleesbaar via data.json");
  console.log("✓ dagelijkse meting zonder dubbeltelling, over middernacht en via data.json");
}

// 7. Gewone bronnen worden vóór de AI gecontroleerd.
{
  Date.now = () => now;
  const n = nos();
  const { c, prompts, jobs } = context([n, primair()], { blok: { [n.href]: "betaalmuur" } });
  c.clusters = [{ key: normLink(n.href), cat: "nl", c: [n], tok: new Set<string>(), tokS: new Set<string>(), leden: [] }];
  await draai(c);
  assert.ok(jobs.some((j) => j.kind === "art" && j.url === n.href));
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].bron, "Rijksoverheid");
  assert.ok(!JSON.stringify(prompts).includes("Volgens het kabinet"), "betaalde RSS-tekst bereikt de AI niet");

  const alleen = context([nos()], { blok: { [n.href]: "robots.txt" } });
  await draai(alleen.c);
  assert.equal(alleen.prompts.length, 0);
  assert.equal(alleen.c.items[0].ai, "Lees bij NOS");
  console.log("✓ gewone bron vóór de AI gecontroleerd, daarna terugval");
}

// 8. Later ontdekte blokkade werkt door in verdieping en statische routinekaarten.
{
  const n = nos();
  const { c } = context([n]);
  await draai(c);
  const item = c.items[0];
  const routine = structuredClone(item);
  delete c.st.art[normLink(n.href)];
  c.env.FETCHER.get = () => ({ fetch: async (_u: string, init: any) => { const js = JSON.parse(init.body).jobs; return Response.json(js.map((j: any) => ({ url: j.url, ok: false, status: 403, ms: 1, err: "betaalmuur", geblokkeerd: true, json: [] }))); } });
  c.items = [];
  c.statItems = [routine];
  c.leesVid = async () => 0;
  c.runsLeft = 1;
  const ai: string[] = [];
  c.env.AI.run = async (_m: string, o: any) => { ai.push(JSON.stringify(o)); return { response: "{}" }; };
  await leesVerder(c);
  assert.equal(c.statItems[0].alleenLink, true);
  assert.equal(c.mc.length, 0);
  assert.deepEqual(c.meer, {});
  assert.equal(ai.length, 0);
  const body = JSON.parse(await berekenBody(
    { gegenereerd: new Date(now).toISOString(), items: [item], dag_samenvatting: item.ai },
    { gegenereerd: new Date(now).toISOString(), items: [], bronnenGeblokkeerd: [normLink(n.href)] },
    null, now));
  assert.equal(body.items[0].alleenLink, true);
  assert.ok(!JSON.stringify(body).includes(item.ai));

  // Gemengde kaart: één bron valt later af, de andere blijft toegestaan.
  const a = cand("NOS", "https://nos.nl/artikel/gemengd-a", "Minister presenteert nieuw klimaatplan", nosTekst);
  const b = cand("Hart", "https://www.hartvannederland.nl/gemengd-b", "Minister presenteert nieuw klimaatplan", nosTekst);
  const g = context([a, b]);
  await draai(g.c);
  for (const x of [a, b]) delete g.c.st.art[normLink(x.href)];
  const diep: string[] = [];
  g.c.env.FETCHER.get = () => ({ fetch: async (_u: string, init: any) => {
    const js = JSON.parse(init.body).jobs;
    return Response.json(js.map((j: any) => j.url === a.href
      ? { url: j.url, ok: false, status: 403, ms: 1, err: "betaalmuur", geblokkeerd: true, json: [] }
      : { url: j.url, ok: true, status: 200, ms: 1, json: [primairTekst, primairTekst] }));
  } });
  g.c.env.AI.run = async (_m: string, o: any) => { diep.push(JSON.stringify(o)); return { response: "{}" }; };
  g.c.leesVid = async () => 0;
  g.c.runsLeft = 1;
  g.c.tier = () => 1;
  await leesVerder(g.c);
  assert.equal(g.c.items[0].alleenLink, true);
  assert.ok(!diep.some((d) => d.includes(g.c.items[0].kop) && d.includes("Minister presenteert")), "ingetrokken samenvatting gaat niet naar de verdieping");
  assert.equal(diep.length, 0);
  console.log("✓ latere blokkade werkt door in verdieping, routinekaarten en openbare data");
}

// 9. Fetcher blijft onder 50 subrequests, ook met veel redirects.
{
  const oud = globalThis.fetch;
  let aantal = 0;
  wisRobotsCache();
  globalThis.fetch = (async (input: any) => {
    aantal++;
    const url = new URL(String(input));
    if (url.pathname === "/robots.txt") return new Response("", { status: 404 });
    const n = Number(url.searchParams.get("r") || 0);
    if (n < 4) { url.searchParams.set("r", String(n + 1)); return new Response(null, { status: 302, headers: { location: url.toString() } }); }
    return new Response("<html><body><article><p>" + primairTekst + "</p></article></body></html>", { headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  try {
    const fetcher = new Fetcher({ storage: {} } as any, {} as any);
    const jobs = Array.from({ length: 20 }, (_, i) => ({ url: "https://site" + i + ".example/artikel", kind: "art" }));
    const res: any[] = await (await fetcher.fetch(new Request("https://do/f", { method: "POST", body: JSON.stringify({ jobs, since: 0 }) }))).json() as any[];
    assert.ok(aantal <= 50, "subrequests: " + aantal);
    assert.ok(res.some((r) => r.uitgesteld), "resterende artikelen worden uitgesteld");
    assert.ok(!res.some((r) => r.geblokkeerd), "uitgesteld is niet hetzelfde als geblokkeerd");
  } finally {
    globalThis.fetch = oud;
    wisRobotsCache();
  }
  console.log("✓ Fetcher bewaakt de limiet van 50 subrequests");
}

// 10. Oude directe caches en gecachete samenvattingen worden opnieuw gecontroleerd.
{
  Date.now = () => now;
  for (const cache of [[nosTekst], []]) {
    const n = nos();
    const eerste = context([n]);
    await draai(eerste.c);
    const st = eerste.c.st;
    delete st.broncontrole;
    st.art = { [normLink(n.href)]: cache };
    st.artJ = {};
    const oud = structuredClone(eerste.c.items[0]);
    const opnieuw = context([nos()], { st, blok: { [n.href]: "betaalmuur" } });
    opnieuw.c.statItems = [];
    await draai(opnieuw.c);
    assert.ok(opnieuw.jobs.some((j) => j.kind === "art" && j.url === n.href), "oude cache wordt opnieuw gecontroleerd");
    assert.equal(opnieuw.c.items.length, 1);
    assert.equal(opnieuw.c.items[0].ai, "Lees bij NOS");
    assert.equal(opnieuw.prompts.length, 0);

    // Nieuwe dag: de samenvatting bestaat nog, maar de artikelcontrole van gisteren niet.
    const gisteren = context([nos()]);
    await draai(gisteren.c);
    gisteren.c.st.art = {};
    const vandaag = context([nos()], { st: gisteren.c.st, blok: { [n.href]: "robots.txt" } });
    await draai(vandaag.c);
    assert.equal(vandaag.c.items[0].alleenLink, true);

    // Mislukte controle: noch de gecachete kaart noch de routinekaart wordt gepubliceerd.
    const basis = context([nos()]);
    await draai(basis.c);
    basis.c.st.art = {};
    const mislukt = context([nos()], { st: basis.c.st });
    mislukt.c.env.FETCHER.get = () => ({ fetch: async () => { throw new Error("tijdelijk weg"); } });
    mislukt.c.statItems = [structuredClone(oud)];
    await draai(mislukt.c);
    assert.deepEqual(mislukt.c.items, []);
    mislukt.c.leesVid = async () => 0;
    mislukt.c.runsLeft = 1;
    await leesVerder(mislukt.c);
    assert.deepEqual(mislukt.c.statItems, []);
    assert.deepEqual(mislukt.c.bronnenOngecontroleerd, [normLink(n.href)]);
    const body = JSON.parse(await berekenBody(
      { gegenereerd: new Date(now).toISOString(), items: [oud], dag_samenvatting: oud.ai },
      { gegenereerd: new Date(now).toISOString(), items: [], bronnenOngecontroleerd: mislukt.c.bronnenOngecontroleerd },
      null, now));
    assert.deepEqual(body.items, []);
    assert.ok(!JSON.stringify(body).includes(oud.ai));
  }

  // Een toegestane gecachete samenvatting blijft staan zonder nieuwe AI-aanroep.
  const goed = context([nos()]);
  await draai(goed.c);
  delete goed.c.st.broncontrole;
  const herhaald = context([nos()], { st: goed.c.st });
  await draai(herhaald.c);
  assert.equal(herhaald.prompts.length, 0);
  assert.equal(herhaald.c.items.length, 1);
  assert.ok(!herhaald.c.items[0].alleenLink);
  console.log("✓ oude en gecachete samenvattingen worden vóór publicatie gecontroleerd");
}

// 11. Robotscontrole geldt voor elke redirect, ook binnen dezelfde host.
{
  const oud = globalThis.fetch;
  const verzoeken: string[] = [];
  wisRobotsCache();
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    verzoeken.push(url);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /prive", { headers: { "content-type": "text/plain" } });
    if (url.endsWith("/open")) return new Response(null, { status: 302, headers: { location: "/prive/artikel" } });
    if (url.endsWith("/start")) return new Response(null, { status: 301, headers: { location: "/eind" } });
    return new Response("<html><body><article><p>" + primairTekst + "</p></article></body></html>", { headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  try {
    const verboden = await runJob({ url: "https://redirect.example/open", kind: "art" }, 0);
    assert.equal(verboden.geblokkeerd, true);
    assert.deepEqual(verboden.json, []);
    assert.ok(!verzoeken.includes("https://redirect.example/prive/artikel"));
    const toegestaan = await runJob({ url: "https://redirect.example/start", kind: "art" }, 0);
    assert.equal(toegestaan.ok, true);
  } finally {
    globalThis.fetch = oud;
    wisRobotsCache();
  }
  console.log("✓ redirects op dezelfde host respecteren robots.txt");
}

// 12. Een mislukte controle is geen toestemming; de volgende run probeert opnieuw.
{
  Date.now = () => now;
  const oud = globalThis.fetch;
  wisRobotsCache();
  globalThis.fetch = (async (input: any) => {
    if (String(input).endsWith("/robots.txt")) return new Response("tijdelijk weg", { status: 503 });
    throw new Error("artikel mag niet worden opgehaald");
  }) as typeof fetch;
  let misluktRes: any;
  try {
    misluktRes = await runJob({ url: nos().href, kind: "art" }, 0);
  } finally {
    globalThis.fetch = oud;
    wisRobotsCache();
  }
  assert.equal(misluktRes.ok, false);
  assert.ok(!misluktRes.geblokkeerd);

  const n = nos();
  const eerste = context([n]);
  eerste.c.env.FETCHER.get = () => ({ fetch: async (_u: string, init: any) => {
    const js = JSON.parse(init.body).jobs;
    return Response.json(js.map((j: any) => ({ ...misluktRes, url: j.url })));
  } });
  await draai(eerste.c);
  assert.equal(eerste.prompts.length, 0);
  assert.deepEqual(eerste.c.items, []);
  assert.ok(!(normLink(n.href) in eerste.c.st.art));
  eerste.c.leesVid = async () => 0;
  eerste.c.runsLeft = 1;
  await leesVerder(eerste.c);
  assert.ok(!(normLink(n.href) in eerste.c.st.art));

  const tweede = context([nos()], { st: eerste.c.st, blok: { [n.href]: "betaalmuur" } });
  await draai(tweede.c);
  assert.ok(tweede.jobs.some((j) => j.kind === "art" && j.url === n.href));
  assert.equal(tweede.prompts.length, 0);
  assert.equal(tweede.c.items[0].ai, "Lees bij NOS");

  // Ook een bestaande samenvatting verdwijnt tijdelijk als de hercontrole mislukt.
  const bestaand = context([nos()]);
  await draai(bestaand.c);
  bestaand.c.st.art = {};
  const later = context([nos()], { st: bestaand.c.st });
  later.c.env.FETCHER.get = () => ({ fetch: async (_u: string, init: any) => {
    const js = JSON.parse(init.body).jobs;
    return Response.json(js.map((j: any) => ({ url: j.url, ok: false, status: 500, ms: 1, err: "HTTP 500", json: [] })));
  } });
  await draai(later.c);
  assert.deepEqual(later.c.items, []);
  later.c.leesVid = async () => 0;
  later.c.runsLeft = 1;
  await leesVerder(later.c);
  assert.ok(!(normLink(n.href) in later.c.st.art));
  const hersteld = context([nos()], { st: later.c.st });
  await draai(hersteld.c);
  assert.equal(hersteld.prompts.length, 0);
  assert.equal(hersteld.c.items.length, 1);
  assert.ok(!hersteld.c.items[0].alleenLink);
  console.log("✓ mislukte broncontrole blijft ongecontroleerd en wordt opnieuw geprobeerd");
}

// 13. Blokkade tijdens de voorcontrole maakt ook dag- en rubriekoverzichten ongeldig.
{
  Date.now = () => now;
  const eerste = context([nos()]);
  await draai(eerste.c);
  const st = eerste.c.st;
  st.art = {};
  st.kort = "INGETROKKEN FEIT uit de eerdere dagoverzichttekst.";
  st.kortHash = "oud";
  st.kortAt = now;
  const kv = new Map<string, string>();
  const ander = cand("Hart", "https://www.hartvannederland.nl/ander", "Gemeente opent nieuwe bibliotheek", "De gemeente opent vandaag een nieuwe bibliotheek in het centrum.");
  const volgende = context([nos(), ander], { st, apart: true, blok: { [nos().href]: "betaalmuur" } });
  const c = volgende.c;
  c.env.NIEUWS = {
    get: async (k: string) => kv.get(k) ?? null,
    put: async (k: string, v: string) => { kv.set(k, v); },
  };
  await draai(c);
  assert.ok(c.items.some((i: any) => i.alleenLink && i.ai === "Lees bij NOS"));
  const veilig = { id: "veilig12", cat: "nl", kop: "Gemeente opent nieuwe bibliotheek", ai: "De gemeente opent vandaag een nieuwe bibliotheek in het centrum.", samenvatting: "De gemeente opent vandaag een nieuwe bibliotheek in het centrum.", punten: [], tijd: "13:00", t: now, bronnen: [{ site: "Hart", href: ander.href }] };
  c.statItems = [veilig];
  st.art[normLink(ander.href)] = [];
  const { tabSleutel } = await import("../../worker/src/tabsam");
  kv.set("tabsam:nl:laatste-broncontrole", JSON.stringify({
    hash: await tabSleutel("nl", [veilig]),
    sam: { tekst: "INGETROKKEN FEIT uit de eerdere rubriektekst.", ai: true, bron: "ai", gegenereerd: new Date(now).toISOString() },
  }));
  Object.assign(c, { tier: () => 4, quotaOut: true, runBudget: 0, force: false, modelNu: () => "m", aiFoutAf: async () => {}, cfStand: async () => {} });
  c.leesVid = async () => 0;
  c.runsLeft = 1;
  await leesVerder(c);
  await kort(c);
  assert.ok(!JSON.stringify([c.kort, c.tabSam]).includes("INGETROKKEN"), "ingetrokken feiten verdwijnen uit overzichten");
  await kort(c);
  assert.ok(!JSON.stringify([c.kort, c.tabSam]).includes("INGETROKKEN"), "oude rubriekcache komt niet terug");
  console.log("✓ blokkade vóór de AI maakt dag- en rubriekoverzichten blijvend ongeldig");
}

// 14. Geblokkeerde routinekaart zoekt alsnog een primaire vervanger.
{
  Date.now = () => now;
  const eerste = context([nos()]);
  await draai(eerste.c);
  const oud = structuredClone(eerste.c.items[0]);
  const st = eerste.c.st;
  st.art = {};
  const p = primair();
  const volgende = context([nos()], { st, blok: { [nos().href]: "betaalmuur" } });
  const c = volgende.c;
  c.cands = [nos(), p];
  c.stat = { gegenereerd: new Date(now).toISOString(), items: [oud] };
  await routine(c);
  assert.equal(c.clusters.length, 0);
  await draai(c);
  assert.ok(volgende.jobs.some((j) => j.kind === "art" && j.url === p.href));
  assert.equal(volgende.prompts.length, 1);
  assert.equal(volgende.prompts[0].bron, "Rijksoverheid");
  assert.equal(c.items.length, 1);
  assert.ok(!c.items[0].alleenLink);
  assert.ok(c.items[0].bronnen.some((b: any) => b.href === nos().href && b.alleenLink));
  console.log("✓ geblokkeerde routinekaart krijgt een primaire vervanger");
}

// 15. Oude samenvatting zonder herkomst wordt niet via de titelhash hergebruikt.
{
  Date.now = () => now;
  const { clusterHash } = await import("../../worker/src/clusterhash");
  const p = primair();
  const oud = { kop: "Minister presenteert nieuw klimaatplan", ai: "GEHEIMBLOKKADE De minister voert een nieuwe belasting in.", samenvatting: "GEHEIMBLOKKADE De minister voert een nieuwe belasting in.", punten: [], at: now };
  const st: any = { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: { [clusterHash(p.t, p.cat)]: "oud" }, links: {}, sums: { oud }, llm: {}, art: {}, artJ: {}, broncontrole: 1 };
  const { c, prompts } = context([p], { st });
  await draai(c);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].bron, "Rijksoverheid");
  assert.equal(c.items.length, 1);
  assert.ok(!JSON.stringify(c.items).includes("GEHEIMBLOKKADE"));
  console.log("✓ oude samenvatting zonder herkomst wordt opnieuw gemaakt");
}

Date.now = echteNow;
