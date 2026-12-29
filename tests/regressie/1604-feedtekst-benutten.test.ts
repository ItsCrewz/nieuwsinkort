// #1604: meer bestaande feed- en artikeltekst voor nieuwe samenvattingen. Alleen mocks.
import assert from "node:assert/strict";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import { isGeverifieerd } from "../../worker/src/verificatie";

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

import { fotos } from "../../worker/src/run-media";
import { parseFeed } from "../../worker/src/parse";
import { heleZinnen } from "../../worker/src/samenvat-invoer";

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
  async function run(min: number, opts: { cap?: number; neurons?: number } = {}) {
    const c = maakCtx([{ ...w.cand }], ai, { now: t0 + min * MIN, st: w.st });
    if (opts.cap !== undefined) c.CAP = opts.cap;
    if (opts.neurons !== undefined) c.st.neurons = opts.neurons;
    c.runsLeft = 10;
    c.env.FETCHER.get = () => ({
      fetch: async (_u: string, init: any) => {
        const jobs = JSON.parse(init.body).jobs as { url: string; kind: string }[];
        w.jobs.push(...jobs);
        return Response.json(jobs.map((j) => {
          if (j.kind !== "art" && j.kind !== "artj") return { url: j.url, ok: true, status: 200, ms: 1, text: "", json: [] };
          if (w.fetchFout || (href.includes("www.nu.nl") && j.kind === "art")) return { url: j.url, ok: false, status: 503, ms: 1, text: "", json: [] };
          return { url: j.url, ok: true, status: 200, ms: 1, text: "", json: [w.artikel] };
        }));
      },
    });
    await draai(c);
      w.st = JSON.parse(JSON.stringify(c.st));
    return c;
  }
  return { w, run };
}


const extra = "De politie ontving 385 meldingen van inwoners. Alleen inwoners die zelf getuige waren, hoeven nog contact op te nemen met de politie.";
const lang = rss + "\n" + "Hulpverleners hebben het hele centrum en de omliggende straten doorzocht naar de man. Verschillende buurtbewoners hielpen mee tijdens de zoektocht op straat. De burgemeester bedankte iedereen voor de hulp en de rust in de wijk. De gemeente publiceert morgen een overzicht van de genomen maatregelen.\n" + extra;
const parse = (beschrijving: string, inhoud = "") => parseFeed(
  "<rss><item><title>Vermiste man in Haarlem</title><link>https://www.nhnieuws.nl/nieuws/haarlem-vermist</link><description>" + beschrijving + "</description>" +
  (inhoud ? "<content:encoded><![CDATA[" + inhoud + "]]></content:encoded>" : "") + "</item></rss>", "https://www.nhnieuws.nl/rss")[0];

const html = lang.split("\n").map((x) => "<p>" + x + "</p>").join("") +
  '<figure><img src="https://example.org/a.jpg"><figcaption>Foto van het centrum</figcaption></figure><script>verborgen()<\/script><!-- opmerking --><p>Het bericht Vermiste man verscheen eerst op <a href="https://example.org">NH Nieuws</a>.</p>';
const e = parse(rss, html);
assert.equal(e.s, rss, "bestaande beschrijving blijft gelijk");
assert.equal(e.feedTekst, lang);
assert.equal(parse(rss).feedTekst, undefined);
const atom = parseFeed('<feed><entry><title>Vermiste man</title><link href="https://www.nhnieuws.nl/a"/><summary>' + rss + '</summary><content type="html">' + lang + "</content></entry></feed>", "https://www.nhnieuws.nl/rss")[0];
assert.equal(atom.feedTekst, lang);
assert.equal(parse("Brighton &amp;amp; Hove Albion speelt vanavond tegen een andere club uit de competitie.").feedTekst,
  "Brighton & Hove Albion speelt vanavond tegen een andere club uit de competitie.");

const begin = "De gemeente geeft vandaag aanvullende informatie over de nieuwe regeling voor bewoners.";
const claim = "Bewoners ontvangen een vergoeding voor de kosten van hun verwarming.";
const voorwaarde = "Dit geldt alleen voor huishoudens met een laag inkomen.";
assert.equal(heleZinnen([begin, claim, voorwaarde].join("\n"), begin.length + claim.length + 5), begin);
assert.equal(heleZinnen([begin, claim].join("\n"), begin.length + 5), begin);
console.log("✓ feedvelden en HTML worden opgeschoond met behoud van hele zinnen");

{
  const { w, run } = wereld();
  w.cand.feedTekst = e.feedTekst;
  const c = await run(0);
  assert.equal(w.samen, 1);
  assert.ok(w.prompts.filter((p) => p.includes(extra)).length >= 2, "samenvatting en feitencontrole krijgen dezelfde extra tekst");
  assert.ok(!JSON.stringify(c.items).includes("extraInvoer") && !JSON.stringify(c.items).includes("feedTekst"));
  const som = Object.values(w.st.sums)[0] as any;
  assert.ok(isGeverifieerd(som));
  assert.ok(som.extraInvoer.includes(extra));

  await run(5);
  assert.equal(w.samen, 1, "bestaande samenvatting wordt hergebruikt");

  // Extra getal blijft controleerbaar nadat de lange feedtekst verdwijnt.
  const s = Object.values(w.st.sums)[0] as any;
  s.samenvatting = "De politie ontving 385 meldingen en de man is gezond thuis aangekomen.";
  const { verificatieMerk } = await import("../../worker/src/verificatie");
  s.geverifieerd = verificatieMerk(s);
  delete w.cand.feedTekst;
  const later = await run(10);
  assert.equal(w.samen, 1);
  assert.equal(later.items.length, 1);
  assert.ok(!later.items[0].alleenLink);

  // Bestaande correctie van de RSS-beschrijving blijft werken en gebruikt de oude invoer.
  w.cand.feedTekst = lang;
  w.cand.s = negatief;
  const start = w.prompts.length;
  const gecorrigeerd = await run(15);
  assert.equal(w.samen, 2);
  assert.ok(w.prompts.slice(start).some((p) => p.includes(negatief)));
  assert.ok(w.prompts.slice(start).every((p) => !p.includes(extra)));
  assert.match(gecorrigeerd.items[0].ai, /niet gevonden/);
  console.log("✓ nieuwe samenvatting gebruikt extra feedtekst; hergebruik en correcties blijven werken");
}
{
  const { w, run } = wereld();
  w.st = { datum: "2026-12-28", neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {},
    art: { [normLink(w.cand.href)]: lang.split("\n") }, artJ: {}, artAt: { [normLink(w.cand.href)]: t0 } };
  await run(0);
  assert.ok(w.prompts.some((p) => p.includes(extra)), "bestaande artikelcache wordt gebruikt");

  const start = w.prompts.length;
  w.artikel = artikel2;
  const c = await run(95);
  assert.equal(w.samen, 2);
  assert.ok(w.prompts.slice(start).some((p) => p.includes("De politie zet de zoektocht voort")));
  assert.match(c.items[0].ai, /niet gevonden/);
  console.log("✓ bestaande artikelcache wordt gebruikt en artikelcorrecties blijven werken");
}
{
  const { w, run } = wereld();
  w.cand.feedTekst = lang;
  await run(0, { neurons: 6500 });
  assert.equal(w.samen, 1);
  assert.ok(w.prompts.every((p) => !p.includes(extra)), "vanaf 70% blijft de oude invoer staan");
}
{
  const { w, run } = wereld();
  await run(0);
  const voor = JSON.stringify(Object.values(w.st.sums));
  w.cand.feedTekst = lang;
  await run(5);
  assert.equal(w.samen, 1);
  assert.equal(JSON.stringify(Object.values(w.st.sums)), voor, "eerder bewaarde samenvatting verandert niet");
}
{
  const { w, run } = wereld("https://www.computable.nl/2026/12/29/kort-betaalverkeer-en-meer/");
  w.cand.feedTekst = lang;
  await run(0);
  assert.ok(w.prompts.every((p) => !p.includes(extra)), "verzamelpagina blijft beperkt");
}
console.log("✓ budget, eerder bewaarde samenvattingen en verzamelpagina's blijven ongewijzigd");
