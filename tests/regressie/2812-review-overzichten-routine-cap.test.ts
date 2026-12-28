// Regressie PR #1585: gecontroleerde overzichten, bronwijzigingen bij routineartikelen en één maximum per run.
import assert from "node:assert/strict";
import { routine, samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { kort, leesVerder } from "../../worker/src/run-uitleg";
import { fotos } from "../../worker/src/run-media";
import { cluster, normLink, type Cand } from "../../worker/src/cluster";
import { dagdata, merge, voorafTekst, etag, berekenBody } from "../../src/dagdata";

const t0 = Date.parse("2026-12-28T10:00:00Z");
const MIN = 60e3;
const dag = "2026-12-28";

function kv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string, o?: any) => {
      const v = m.get(k);
      if (v === undefined) return null;
      return o === "json" || o?.type === "json" ? JSON.parse(v) : v;
    },
    put: async (k: string, v: string) => { m.set(k, v); },
  };
}

const goedeZin = "Volgens de brandweer moeten inwoners bij stormschade zonder spoed 0900-0904 bellen en 112 alleen bij spoed.";
const fouteZin = "Bel bij geen spoed 112 en bij spoed 0900-0904. De brandweer vraagt inwoners om het juiste nummer te gebruiken.";
const andereZin = "Volgens de brandweer moeten inwoners bij stormschade zonder spoed 0900-0904 bellen. Bij spoed kunnen zij 112 bellen.";

function overzichtWereld() {
  const w = {
    st: {} as any,
    kv: kv(),
    mode: "ok" as "ok" | "deterministisch" | "ai" | "herstel" | "uitval" | "ontbreekt",
    gegenereerd: 0,
    controles: 0,
    streng: 0,
    item: {
      cat: "nl", geverifieerd: true, kop: "Brandweer geeft advies bij stormschade",
      ai: "Volgens de brandweer moeten inwoners bij stormschade zonder spoed 0900-0904 bellen en 112 alleen bij spoed.",
    } as any,
  };
  async function run(force = true, min = 0) {
    const c: any = {
      now: t0 + min * MIN, force, items: [structuredClone(w.item)], statItems: [], st: w.st,
      tier: () => 1, modelNu: () => "m", runBudget: 9000,
      usage: { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 },
      cfStand: async () => {}, aiFoutAf: async () => {},
      env: {
        NIEUWS: w.kv,
        AI: {
          run: async (_m: string, o: any) => {
            const user = String(o?.messages?.[1]?.content || "");
            if (user.includes("Te controleren:\n")) {
              w.controles++;
              if (w.mode === "uitval") throw new Error("timeout");
              if (w.mode === "ontbreekt") return { response: JSON.stringify({ items: [] }) };
              const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16));
              const af = w.mode === "ai" || (w.mode === "herstel" && arr.some((x: any) => x.samenvatting.ai === andereZin));
              return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: !af, reden: "niet onderbouwd" })) }) };
            }
            w.gegenereerd++;
            const streng = user.includes("STRENGE HERPOGING");
            if (streng) w.streng++;
            let tekst = goedeZin;
            if (w.mode === "deterministisch") tekst = fouteZin;
            if (w.mode === "herstel") tekst = streng ? goedeZin : andereZin;
            return { response: tekst };
          },
        },
      },
    };
    await kort(c);
    w.st = JSON.parse(JSON.stringify(c.st));
    return c;
  }
  return { w, run };
}

{
  const { w, run } = overzichtWereld();
  const c = await run();
  assert.equal(c.kort, goedeZin);
  assert.equal(c.tabSam.nl.tekst, goedeZin);
  assert.equal(w.controles, 2, "dag- en taboverzicht krijgen beide een AI-controle");
  assert.ok(c.kortGeverifieerd);
  assert.ok(c.tabSam.nl.geverifieerd);

  const cache = await run(false, 5);
  assert.equal(cache.kort, goedeZin);
  assert.equal(cache.tabSam.nl.tekst, goedeZin);
  assert.equal(w.controles, 2, "gecontroleerde caches worden hergebruikt");

  // Oude, nog niet gecontroleerde caches mogen niet rechtstreeks worden gepubliceerd.
  w.st.kort = fouteZin;
  delete w.st.kortGeverifieerd;
  const tabKey = "tabsam:nl:laatste";
  const tab = JSON.parse(w.kv.m.get(tabKey)!);
  tab.sam.tekst = fouteZin;
  delete tab.sam.geverifieerd;
  w.kv.m.set(tabKey, JSON.stringify(tab));
  w.mode = "deterministisch";
  const oud = await run(false, 10);
  assert.ok(!oud.kort.includes("bij geen spoed 112"));
  assert.ok(!oud.tabSam.nl.tekst.includes("bij geen spoed 112"));
  assert.equal(oud.kort, goedeZin, "terugval gebruikt het gecontroleerde bericht");

  // Publicatie van oude KV-data en statische data laat ongecontroleerde overzichten weg.
  const orig = Date.now;
  Date.now = () => t0 + 10 * MIN;
  try {
    const artikel = { id: "a", cat: "nl", kop: w.item.kop, ai: w.item.ai, samenvatting: "", punten: [], tijd: "11:00", t: t0, geverifieerd: true, bronnen: [{ site: "Brandweer", href: "https://www.brandweer.nl/nieuws/storm" }] };
    const basis = { datum: dag, gegenereerd: new Date(t0).toISOString(), items: [artikel], filmpjes: [], dumpert: [] };
    const onveilig = { ...basis, dag_samenvatting: fouteZin, tab_samenvatting: { nl: { tekst: fouteZin, ai: true, bron: "ai", gegenereerd: basis.gegenereerd } } };
    const veilig = {
      ...basis, gegenereerd: new Date(t0 + MIN).toISOString(),
      dag_samenvatting: c.kort, dag_samenvatting_geverifieerd: c.kortGeverifieerd, tab_samenvatting: c.tabSam,
    };
    const vraag = async (store: Record<string, any>, stat: any, query = "") => {
      const r = await dagdata({
        request: new Request("https://nieuwsinkort.nl/data.json" + query),
        env: { ASSETS: { fetch: async () => Response.json(stat) }, NIEUWS: { get: async (k: string) => store[k] ?? null } },
      } as any);
      return await r.json() as any;
    };
    for (const d of [
      merge(onveilig, { ...onveilig, gegenereerd: veilig.gegenereerd }),
      await vraag({}, onveilig, "?statisch=1"),
      await vraag({ uur: onveilig }, onveilig),
      await vraag({ "data-vooraf": dag + "\n" + 'W/"' + "a".repeat(40) + '" klaar=' + (t0 + 3600e3) + " v=1\n" + JSON.stringify(onveilig) }, onveilig),
    ]) {
      assert.equal(d.dag_samenvatting, "");
      assert.equal(d.tab_samenvatting?.nl, undefined);
      assert.equal(d.items.length, 1, "artikelen blijven staan");
    }
    const samen = merge(onveilig, veilig);
    assert.equal(samen.dag_samenvatting, goedeZin);
    assert.equal(samen.tab_samenvatting.nl.tekst, goedeZin);
    const body = await berekenBody(onveilig, veilig, null, Date.now());
    const gepubliceerd = await vraag({ "data-vooraf": voorafTekst(dag, await etag(body), body) }, onveilig);
    assert.equal(gepubliceerd.dag_samenvatting, goedeZin);
    assert.equal(gepubliceerd.tab_samenvatting.nl.tekst, goedeZin);
  } finally { Date.now = orig; }
  console.log("✓ dag- en taboverzichten en hun caches worden gecontroleerd");
}

for (const mode of ["deterministisch", "ai", "herstel", "uitval", "ontbreekt"] as const) {
  const { w, run } = overzichtWereld();
  w.mode = mode;
  const c = await run();
  if (mode === "herstel") {
    assert.equal(c.kort, goedeZin);
    assert.equal(c.tabSam.nl.tekst, goedeZin);
    assert.equal(w.streng, 2);
  } else {
    assert.equal(c.tabSam.nl.ai, false, mode);
    assert.equal(c.tabSam.nl.tekst, goedeZin, mode);
    assert.equal(c.kort, goedeZin, mode);
    assert.equal(w.st.kort || "", "", "afgekeurd overzicht wordt niet als AI-cache bewaard");
    assert.equal(w.kv.m.has("tabsam:nl:laatste"), false);
    if (mode === "uitval" || mode === "ontbreekt") assert.equal(w.streng, 0, "bij uitval direct terugvallen");
    else assert.equal(w.streng, 2, "hooguit één strengere herpoging per overzicht");
  }
}
console.log("✓ overzichten vallen veilig terug bij afkeuring of uitval");

const rss = "De politie in Haarlem meldt dat de vermiste man van 72 jaar is gevonden. Hij droeg een blauwe jas en is gezond thuis aangekomen bij zijn familie.";
const negatief = rss.replace("is gevonden", "is niet gevonden");
const artikel1 = rss + " De politie heeft de zoektocht beëindigd en bedankt alle inwoners die tips hebben doorgegeven. Volgens de woordvoerder waren er meerdere politieagenten betrokken bij de zoektocht in de omgeving van het centrum.";
const artikel2 = negatief + " De politie zet de zoektocht voort en vraagt alle inwoners om tips door te geven. Volgens de woordvoerder zijn er meerdere politieagenten betrokken bij de zoektocht in de omgeving van het centrum.";
const href = "https://www.politie.nl/nieuws/haarlem-vermist";

function nieuweState() {
  return { datum: dag, neurons: 0, calls: 0, runs: 1, okAt: {}, hashes: {}, links: {}, sums: {}, llm: {}, art: {}, artJ: {} } as any;
}

function maakCtx(cands: Cand[], aiRun: (m: string, o: any) => Promise<any>, now: number, st: any) {
  const env: any = {
    NIEUWS: kv(),
    FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async () => Response.json([]) }) },
    AI: { run: aiRun },
  };
  return {
    U: dag, A: { iso: dag }, BUDGET: 9000, CAP: 20, env, force: true, interval: 60, model: "m", now, since: now - 3600e3, st,
    tel: { opslag: {}, kv: {} }, runner: { bewaarLlmDo: async () => {} },
    clusters: cluster([...cands]), cands, statItems: [], buitenL: new Set(), opslag: { get: async () => ({}), put: async () => {} },
    ytControles: true, verwerkYt: () => {}, voegYtToe: () => {}, runsLeft: 10,
  } as any;
}

function routineWereld() {
  const routineItem = {
    id: "routine1", cat: "haarlem", kop: "Vermiste man uit Haarlem gezond thuis",
    ai: "Volgens de politie is de vermiste man van 72 jaar in Haarlem gevonden.",
    samenvatting: "De man met een blauwe jas is gezond thuis aangekomen bij zijn familie.",
    punten: [], tijd: "08:00", t: t0 - 120 * MIN, geverifieerd: true,
    bronnen: [{ site: "Politie", href }],
  };
  const stat = { datum: dag, gegenereerd: "2026-12-28T07:00:00Z", dag_samenvatting: "", items: [routineItem], filmpjes: [], dumpert: [] };
  const w = {
    st: nieuweState(),
    cand: { cat: "haarlem", site: "Politie", href, t: "Vermiste man in Haarlem", s: rss, d: t0 - 120 * MIN } as Cand,
    artikel: artikel1, inFeed: true,
    mode: "ok" as "ok" | "uitval" | "afkeur",
    samen: 0, controles: 0, jobs: [] as { url: string; kind: string }[],
  };
  const ai = async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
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
      kop: niet ? "Politie Haarlem zoekt nog naar vermiste man" : routineItem.kop,
      ai: niet ? "Volgens de politie is de vermiste man van 72 jaar in Haarlem niet gevonden." : routineItem.ai,
      samenvatting: niet ? "De politie zoekt verder naar de man met een blauwe jas." : routineItem.samenvatting,
      punten: [],
    }] }) };
  };
  async function run(min: number, cap = 20, verder = false) {
    const c = maakCtx(w.inFeed ? [{ ...w.cand }] : [], ai, t0 + min * MIN, w.st);
    c.CAP = cap;
    c.stat = structuredClone(stat);
    c.env.FETCHER.get = () => ({
      fetch: async (_u: string, init: any) => {
        const jobs = JSON.parse(init.body).jobs as { url: string; kind: string }[];
        w.jobs.push(...jobs);
        return Response.json(jobs.map((j) => ({ url: j.url, ok: true, status: 200, ms: 1, text: "", json: j.kind === "art" || j.kind === "artj" ? [w.artikel] : [] })));
      },
    });
    await routine(c);
    await samenvattingen(c);
    await voorafArtikels(c);
    await budget(c);
    await items(c);
    await fotos(c);
    if (verder) await leesVerder(c);
    w.st = JSON.parse(JSON.stringify(c.st));
    return c;
  }
  function publiceer(c: any) {
    const orig = Date.now;
    Date.now = () => c.now;
    try {
      return merge(structuredClone(stat), { datum: dag, gegenereerd: new Date(c.now).toISOString(), items: c.items, filmpjes: [], dumpert: [] });
    } finally { Date.now = orig; }
  }
  return { w, run, publiceer, routineItem };
}

for (const soort of ["rss", "artikel", "zonder feed"] as const) {
  const { w, run, publiceer, routineItem } = routineWereld();
  const eerste = await run(0, 20, true);
  assert.equal(eerste.clusters.length, 0);
  assert.equal(w.samen, 0, "ongewijzigd routineartikel wordt niet opnieuw samengevat");
  assert.equal(w.st.art[normLink(href)].join(" "), artikel1);

  const tweede = await run(30);
  assert.ok(w.jobs.some((j) => j.url === href && j.kind === "art"));
  assert.equal(tweede.items.length, 0);
  assert.equal(w.samen, 0);

  if (soort === "rss") w.cand.s = negatief;
  else w.artikel = artikel2;
  if (soort === "zonder feed") w.inFeed = false;
  const start = w.jobs.length;
  const c = await run(95);
  assert.ok(w.jobs.slice(start).some((j) => j.url === href), "routineartikel wordt opnieuw opgehaald");
  assert.equal(w.samen, 1, soort);
  assert.equal(w.controles, 1, soort);
  assert.equal(c.items.length, 1, soort);
  assert.match(c.items[0].ai, /niet gevonden/);
  assert.equal(c.items[0].bijgewerkt, "12:35");
  assert.equal(c.statItems.length, 0);
  const d = publiceer(c);
  assert.equal(d.items.length, 1);
  assert.match(d.items[0].ai, /niet gevonden/);
  assert.equal(d.items[0].bijgewerkt, "12:35");
  assert.notEqual(d.items[0].kop, routineItem.kop);

  const later = await run(110);
  assert.equal(w.samen, 1, "bijgewerkte versie wordt hergebruikt");
  assert.match(publiceer(later).items[0].ai, /niet gevonden/, "oude routineversie komt niet terug");
  assert.equal(publiceer(later).items[0].bijgewerkt, "12:35");
}
console.log("✓ gewijzigde routineartikelen worden opnieuw samengevat met Bijgewerkt-tijd");

for (const mode of ["wacht", "uitval", "afkeur"] as const) {
  const { w, run, publiceer } = routineWereld();
  await run(0, 20, true);
  w.cand.s = negatief;
  if (mode !== "wacht") w.mode = mode;
  const c = await run(15, mode === "wacht" ? 0 : 20);
  for (const d of [publiceer(c), publiceer(await run(20, 0))]) {
    assert.equal(d.items.length, 1, mode);
    assert.equal(d.items[0].alleenLink, true, mode);
    assert.equal(d.items[0].kop, w.cand.t, mode);
    assert.equal(d.items[0].ai, "Lees bij Politie", mode);
  }
}
console.log("✓ gewijzigd routineartikel toont nooit de verouderde samenvatting");

// CAP: nieuwe artikelen en oude caches delen één maximum per run.
{
  const woorden = ["spoorbrug", "bibliotheek", "zwembad", "marktplein", "ziekenhuis", "jachthaven", "molenpark", "theatervoorstelling"];
  const maak = (n: number): Cand[] => Array.from({ length: n }, (_, i) => {
    const a = "onderwerp" + String.fromCharCode(97 + Math.floor(i / 26)) + String.fromCharCode(97 + i % 26);
    return {
      cat: "nl", site: "Bron", href: "https://www.politie.nl/nieuws/" + a,
      t: a + " " + woorden[i % woorden.length] + i,
      s: "De gemeente meldt dat " + a + " vandaag wordt besproken door bewoners en ondernemers uit de omgeving van het centrum.",
      d: t0,
    };
  });
  let verwerkt: string[] = [];
  const ai = async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) {
      const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16));
      return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: true })) }) };
    }
    if (!user.includes("Vat elk bericht samen")) return { response: JSON.stringify({ items: [] }) };
    const arr = JSON.parse(user.slice(user.indexOf("Berichten:\n") + "Berichten:\n".length));
    verwerkt.push(...arr.map((x: any) => x.titel));
    return { response: JSON.stringify({ items: arr.map((x: any) => {
      const a = String(x.titel).split(" ")[0];
      return {
        id: x.id, kop: "Gemeente bespreekt " + a,
        ai: "Volgens de gemeente bespreken bewoners vandaag " + a + " met ondernemers.",
        samenvatting: "Bewoners en ondernemers uit de omgeving van het centrum praten mee over de plannen.",
        punten: [],
      };
    }) }) };
  };

  for (const [cap, neurons, verwacht] of [[40, 0, 40], [40, 7000, 15], [40, 8500, 8], [0, 0, 0], [40, 9000, 0]] as const) {
    const st = nieuweState();
    const oud = maak(40);
    // Maak oude caches in twee runs met voldoende capaciteit.
    for (const deel of [oud.slice(0, 20), oud.slice(20)]) {
      const c = maakCtx(deel, ai, t0, st);
      await samenvattingen(c); await voorafArtikels(c); await budget(c);
    }
    assert.equal(Object.keys(st.sums).length, 40);
    for (const s of Object.values(st.sums) as any[]) { delete s.geverifieerd; delete s.bronVersie; }
    const nieuw = maak(80).slice(40);
    st.neurons = neurons;
    const c = maakCtx([...nieuw, ...oud], ai, t0 + 5 * MIN, st);
    c.CAP = cap;
    let gecontroleerd = 0;
    const origineel = c.env.AI.run;
    c.env.AI.run = async (m: string, o: any) => {
      const user = String(o?.messages?.[1]?.content || "");
      if (user.includes("Te controleren:\n")) gecontroleerd += JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16)).length;
      return origineel(m, o);
    };
    verwerkt = [];
    await samenvattingen(c); await voorafArtikels(c); await budget(c);
    assert.equal(gecontroleerd, verwacht, "CAP " + cap + ", neuronen " + neurons);
    assert.ok(verwerkt.length <= verwacht);
  }

  // Alleen oude caches: ook die blijven binnen CAP en gebruiken vrije plaatsen.
  const st = nieuweState();
  const oud = maak(6);
  const eerste = maakCtx(oud, ai, t0, st);
  await samenvattingen(eerste); await voorafArtikels(eerste); await budget(eerste);
  for (const s of Object.values(st.sums) as any[]) { delete s.geverifieerd; delete s.bronVersie; }
  const c = maakCtx(oud, ai, t0 + 5 * MIN, st);
  c.CAP = 3;
  await samenvattingen(c); await voorafArtikels(c); await budget(c);
  assert.equal((Object.values(st.sums) as any[]).filter((s) => s.geverifieerd && s.bronVersie).length, 3);
  console.log("✓ CAP geldt voor nieuwe artikelen en oude caches samen");
}
