// Regressie PR #1585: oude caches controleren, ontkenningen herkennen en bestaande artikelteksten verversen.
import assert from "node:assert/strict";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { leesVerder } from "../../worker/src/run-uitleg";
import { fotos } from "../../worker/src/run-media";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import { bronTekstKern, isGeverifieerd, isInhoudelijkGewijzigd } from "../../worker/src/verificatie";

function maakCtx(cands: Cand[], aiRun: (m: string, o: any) => Promise<any>, opts: { now: number; st?: any }) {
  const st = opts.st || { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} };
  const clusters = cluster([...cands]);
  const env: any = {
    NIEUWS: { get: async () => null, put: async () => {} },
    FETCHER: {
      idFromName: (x: string) => x,
      get: () => ({
        fetch: async (_u: string, init: any) => {
          const js = JSON.parse(init.body).jobs as { url: string; kind: string }[];
          return Response.json(js.map((j) => ({ url: j.url, ok: true, status: 200, ms: 1, text: "", json: [] })));
        },
      }),
    },
    AI: { run: aiRun },
  };
  const c: any = {
    U: "2026-12-28", A: { iso: "2026-12-28" }, BUDGET: 9000, CAP: 20, env, force: true, interval: 60, model: "m", now: opts.now, since: opts.now - 3600e3, st,
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    clusters, cands, statItems: [], buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} },
    ytControles: true, verwerkYt: () => {}, voegYtToe: () => {},
  };
  return c;
}

async function draai(c: any) {
  await samenvattingen(c);
  await voorafArtikels(c);
  await budget(c);
  await items(c);
  await fotos(c);
}

const t0 = Date.parse("2026-12-28T10:00:00Z");
const MIN = 60e3;
const rss = "De politie in Haarlem meldt dat de vermiste man van 72 jaar is gevonden. Hij droeg een blauwe jas en is gezond thuis aangekomen bij zijn familie.";
const negatief = rss.replace("is gevonden", "is niet gevonden");
const artikel1 = rss + " De politie heeft de zoektocht beëindigd en bedankt alle inwoners die tips hebben doorgegeven. Volgens de woordvoerder waren er meerdere politieagenten betrokken bij de zoektocht in de omgeving van het centrum.";
const artikel2 = negatief + " De politie zet de zoektocht voort en vraagt alle inwoners om tips door te geven. Volgens de woordvoerder zijn er meerdere politieagenten betrokken bij de zoektocht in de omgeving van het centrum.";

function wereld(href = "https://www.nhnieuws.nl/nieuws/haarlem-vermist") {
  const w = {
    st: undefined as any,
    cand: { cat: "haarlem", site: "NH Nieuws", href, t: "Vermiste man in Haarlem", s: rss, d: t0 } as Cand,
    artikel: artikel1,
    fetchFout: false,
    mode: "ok" as "ok" | "uitval" | "afkeur",
    samen: 0,
    controles: 0,
    prompts: [] as string[],
    jobs: [] as { url: string; kind: string }[],
  };
  const ai = async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
    w.prompts.push(user);
    if (user.includes("Te controleren:\n")) {
      w.controles++;
      if (w.mode === "uitval") throw new Error("timeout");
      const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16));
      return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: w.mode !== "afkeur", reden: "niet onderbouwd" })) }) };
    }
    if (!user.includes("Vat elk bericht samen")) return { response: JSON.stringify({ items: [] }) };
    w.samen++;
    const niet = user.includes("is niet gevonden");
    return { response: JSON.stringify({ items: [{
      id: 1,
      kop: niet ? "Politie Haarlem zoekt nog naar vermiste man" : "Vermiste man uit Haarlem gezond thuis",
      ai: niet ? "Volgens de politie is de vermiste man van 72 jaar in Haarlem niet gevonden." : "Volgens de politie is de vermiste man van 72 jaar in Haarlem gevonden.",
      samenvatting: niet ? "De politie zoekt verder naar de man met een blauwe jas." : "De man met een blauwe jas is gezond thuis aangekomen bij zijn familie.",
      punten: [],
    }] }) };
  };
  async function run(min: number, opts: { cap?: number; verder?: boolean } = {}) {
    const c = maakCtx([{ ...w.cand }], ai, { now: t0 + min * MIN, st: w.st });
    if (opts.cap !== undefined) c.CAP = opts.cap;
    c.runsLeft = 10;
    c.env.FETCHER.get = () => ({
      fetch: async (_u: string, init: any) => {
        const jobs = JSON.parse(init.body).jobs as { url: string; kind: string }[];
        w.jobs.push(...jobs);
        return Response.json(jobs.map((j) => {
          if (j.kind !== "art" && j.kind !== "artj") return { url: j.url, ok: true, status: 200, ms: 1, text: "", json: [] };
          if (w.fetchFout || (href.includes("www.nu.nl") && j.kind === "art")) return { url: j.url, ok: false, status: 503, ms: 1, text: "", json: [] };
          return { url: j.url, ok: true, status: 200, ms: 1, ...(j.kind === "art" ? { vrij: true } : {}), json: [w.artikel] };
        }));
      },
    });
    await draai(c);
    if (opts.verder) await leesVerder(c);
    w.st = JSON.parse(JSON.stringify(c.st));
    return c;
  }
  return { w, run };
}

function terugval(c: any, titel: string) {
  assert.equal(c.items.length, 1, "het artikel blijft zichtbaar");
  assert.equal(c.items[0].alleenLink, true);
  assert.equal(c.items[0].kop, titel, "oorspronkelijke artikelkop blijft staan");
  assert.equal(c.items[0].ai, "Lees bij NH Nieuws");
  assert.equal(c.items[0].samenvatting, "");
}

// 1. Oude caches zonder verificatiemarkering
{
  const { w, run } = wereld();
  await run(0);
  for (const s of Object.values(w.st.sums) as any[]) {
    delete s.geverifieerd; delete s.bronVersie; delete s.bronKern;
  }
  const wacht = await run(5, { cap: 0 });
  terugval(wacht, w.cand.t);
  assert.equal(w.controles, 1, "geen AI zonder capaciteit");

  w.mode = "uitval";
  const uitval = await run(10);
  terugval(uitval, w.cand.t);
  assert.equal(Object.values(w.st.sums).some((s: any) => isGeverifieerd(s)), false);

  w.mode = "ok";
  const goed = await run(15);
  assert.equal(w.samen, 1, "bestaande goede samenvatting wordt alleen gecontroleerd");
  assert.ok(w.controles >= 3);
  const naControle = w.controles;
  assert.ok(!goed.items[0].alleenLink);
  assert.equal(goed.items[0].bijgewerkt, undefined);
  assert.ok(Object.values(w.st.sums).every((s: any) => isGeverifieerd(s)));

  await run(20);
  assert.equal(w.controles, naControle, "geverifieerde cache wordt hergebruikt");

  // Gewijzigde inhoud na controle maakt de markering ongeldig.
  for (const s of Object.values(w.st.sums) as any[]) s.ai = "Volgens de politie is de vermiste man van 72 jaar in Haarlem gevonden in het park.";
  w.mode = "afkeur";
  const af = await run(25);
  terugval(af, w.cand.t);
  assert.equal(Object.keys(w.st.sums).length, 0);
  assert.equal(w.samen, 2, "hooguit één strengere herpoging");
  console.log("✓ oude caches worden gecontroleerd vóór publicatie");
}

// 2. Ontkenningen, woordvolgorde en late tekstwijzigingen
{
  assert.equal(isInhoudelijkGewijzigd(bronTekstKern(rss), negatief), true);
  assert.equal(isInhoudelijkGewijzigd(bronTekstKern("Jan hielp Piet gisteren."), "Piet hielp Jan gisteren."), true);
  assert.equal(isInhoudelijkGewijzigd(bronTekstKern("Het kost 1,5 euro."), "Het kost 15 euro."), true);
  const lang = Array.from({ length: 70 }, (_, i) => "woord" + String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + Math.floor(i / 26))).join(" ");
  assert.equal(isInhoudelijkGewijzigd(bronTekstKern(lang), lang + " niet"), true);
  assert.equal(isInhoudelijkGewijzigd(bronTekstKern(rss), "  " + rss.toUpperCase().replace(/ /g, "  ") + " "), false);

  const { w, run } = wereld();
  await run(0);
  w.cand.s = negatief;
  const c = await run(95);
  assert.equal(w.samen, 2);
  assert.equal(w.controles, 2);
  assert.match(c.items[0].ai, /niet gevonden/);
  assert.equal(c.items[0].bijgewerkt, "12:35");
  console.log("✓ ontkenning in bron leidt tot nieuwe gecontroleerde samenvatting");
}

// 3. Artikeltekst verandert terwijl RSS gelijk blijft
for (const href of ["https://www.nhnieuws.nl/nieuws/haarlem-vermist", "https://www.nu.nl/binnenland/haarlem-vermist"]) {
  const { w, run } = wereld(href);
  // Voor NU.nl gaat Jina alleen bij een korte omschrijving mee naar de AI.
  if (href.includes("www.nu.nl")) w.cand.s = "De politie zoekt een man van 72 jaar in Haarlem.";
  const eerste = await run(0, { verder: true });
  assert.equal(eerste.items.length, 1);
  const l = normLink(href);
  assert.equal(w.st.art[l].join(" "), artikel1);
  assert.equal(w.st.artAt[l], t0);
  w.st.diep[l] = { uitleg: ["Oude uitleg."], perBron: [], at: t0 };

  const voor = w.jobs.length;
  await run(15);
  assert.equal(w.jobs.slice(voor).filter((j) => j.kind === "art" || j.kind === "artj").length, 0, "binnen het interval cache gebruiken");
  assert.equal(w.samen, 1, "eerste artikeltekst veroorzaakt geen onnodige hersamenvatting");

  w.artikel = artikel2;
  const start = w.jobs.length;
  const c = await run(95);
  const gehaald = w.jobs.slice(start).filter((j) => j.kind === "art" || j.kind === "artj");
  assert.ok(gehaald.some((j) => j.url === href && j.kind === (href.includes("www.nu.nl") ? "artj" : "art")));
  assert.equal(w.samen, 2);
  assert.equal(w.controles, 2);
  assert.match(c.items[0].ai, /niet gevonden/);
  assert.equal(c.items[0].bijgewerkt, "12:35");
  assert.equal(w.st.diep[l], undefined, "verouderde uitleg verwijderd");
  assert.ok(w.prompts.slice(-2).every((p) => p.includes("De politie zet de zoektocht voort")), "actuele artikeltekst gaat naar samenvatting en controle");

  w.fetchFout = true;
  const fout = await run(130);
  assert.equal(w.st.art[l].join(" "), artikel2, "mislukte verversing behoudt vorige artikeltekst");
  assert.ok(!fout.items[0].alleenLink);
  assert.equal(w.samen, 2);
}
console.log("✓ bestaande artikelen worden direct en via Jina ververst");

// Zelfstandige leesVerder-fase ververst eveneens gecachete artikelen.
{
  const { w, run } = wereld();
  const c = await run(0, { verder: true });
  delete c.herberekenTodo;
  c.now = t0 + 60 * MIN;
  w.artikel = artikel2;
  await leesVerder(c);
  assert.equal(c.st.art[normLink(w.cand.href)].join(" "), artikel2);
}
