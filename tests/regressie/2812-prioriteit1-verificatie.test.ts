// Prioriteit 1 (28-12): verplichte feitencontrole & toeschrijving, 0900-0904/112-regressie, fail-closed bij uitval en her-samenvatten met 'Bijgewerkt om HH:MM'.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { controleerSom, telefoonnummerFout, bevatOpvulling } from "../../worker/src/somcheck";
import { verifieerSommen, leesVerificatie, bronTekstKern, isInhoudelijkGewijzigd } from "../../worker/src/verificatie";
import { summarizeMetVerificatie, type In, type Usage } from "../../worker/src/ai";
import { samenvattingen, voorafArtikels, budget, items } from "../../worker/src/run-samenvatten";
import { fotos } from "../../worker/src/run-media";
import { cluster, type Cand } from "../../worker/src/cluster";
import { magPubliceren } from "../../src/publicatie";
import { berichtHtml } from "../../src/berichthtml";
import { DetailView } from "../../src/detail";

const usage = (): Usage => ({ neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 });

// 1. Expliciete regressietest 0900-0904 / 112 brandweervoorbeeld
{
  const bron = "De brandweer vraagt inwoners om bij stormschade zonder spoed 0900-0904 te bellen. Bel 112 alleen bij spoed of levensbedreigende situaties.";
  const goed = {
    kop: "Brandweer: bel 0900-0904 bij stormschade zonder spoed",
    ai: "Volgens de brandweer moeten inwoners bij stormschade zonder spoed 0900-0904 bellen en 112 alleen bij spoed.",
    samenvatting: "De brandweer roept op om het noodnummer 112 vrij te houden voor levensbedreigende situaties. Voor niet-spoedeisende stormschade geldt het nummer 0900-0904.",
    punten: [],
  };
  assert.equal(telefoonnummerFout(goed, bron), false, "juiste nummers 0900-0904 en 112 worden goedgekeurd");
  assert.equal(controleerSom(goed, bron).ok, true, "controleerSom keurt juist 0900-0904/112 bericht goed");

  // Veranderd telefoonnummer (0900-0904 -> 0900-8844 of 0900-0905)
  const foutNummer = { ...goed, ai: goed.ai.replace("0900-0904", "0900-8844") };
  assert.equal(telefoonnummerFout(foutNummer, bron), true, "verkeerd 0900-nummer wordt geweigerd");
  assert.equal(controleerSom(foutNummer, bron).ok, false);

  // Verwisseld spoednummer: 112 gekoppeld aan geen spoed
  const verwisseld112 = {
    kop: "Brandweer geeft telefoonnummer voor stormschade",
    ai: "Volgens de brandweer kunnen inwoners bij geen spoed 112 bellen voor stormschade.",
    samenvatting: "De brandweer vraagt inwoners bij stormschade om het juiste nummer te gebruiken.",
    punten: [],
  };
  assert.equal(telefoonnummerFout(verwisseld112, bron), true, "112 voor geen spoed wordt geweigerd");
  assert.equal(controleerSom(verwisseld112, bron).ok, false);

  // Verwisseld: 0900-0904 gekoppeld aan levensbedreigende spoed
  const verwisseld0900 = {
    kop: "Brandweer geeft advies bij stormschade",
    ai: "Volgens de brandweer moeten inwoners 0900-0904 bellen bij levensbedreigende situaties.",
    samenvatting: "De brandweer geeft inwoners advies over het melden van stormschade in de regio.",
    punten: [],
  };
  assert.equal(telefoonnummerFout(verwisseld0900, bron), true, "0900-0904 voor spoed wordt geweigerd");
  assert.equal(controleerSom(verwisseld0900, bron).ok, false);
  console.log("✓ 0900-0904 / 112 brandweervoorbeeld regressietest");
}

// 2. Ongesourced commentaar, opvulling en herhaling
{
  const bron = "Het KNMI geeft voor Noord-Holland code geel af wegens zware windstoten tot 85 kilometer per uur.";
  const opvulling = {
    kop: "KNMI geeft code geel af voor Noord-Holland",
    ai: "Het KNMI waarschuwt voor zware windstoten tot 85 kilometer per uur. Dit is erg belangrijk.",
    samenvatting: "Volgens het KNMI geldt code geel in Noord-Holland wegens zware windstoten tot 85 kilometer per uur.",
    punten: [],
  };
  assert.equal(bevatOpvulling(opvulling, bron), true);
  assert.equal(controleerSom(opvulling, bron).ok, false);

  const ongesourced = {
    kop: "KNMI geeft code geel af voor Noord-Holland",
    ai: "Het KNMI waarschuwt voor zware windstoten tot 85 kilometer per uur in Noord-Holland.",
    samenvatting: "Volgens het KNMI geldt code geel in Noord-Holland. Het is nog onduidelijk wat dit betekent voor het verkeer.",
    punten: [],
  };
  assert.equal(bevatOpvulling(ongesourced, bron), true);
  assert.equal(bevatOpvulling(ongesourced, bron + " Het is nog onduidelijk wat dit betekent."), false);

  const herhaling = {
    kop: "KNMI geeft code geel af voor Noord-Holland",
    ai: "Het KNMI waarschuwt voor zware windstoten tot 85 kilometer per uur.",
    samenvatting: "Volgens het KNMI geldt code geel voor Noord-Holland wegens zware windstoten. Volgens het KNMI geldt code geel voor Noord-Holland wegens zware windstoten.",
    punten: [],
  };
  assert.equal(bevatOpvulling(herhaling, bron), true);
  console.log("✓ ongesourced commentaar, opvulling en herhaling geweigerd");
}

// 3. 1x afkeur -> strengere herpoging -> goedgekeurd (inclusief verificatie op poging 2)
{
  const invoer: In[] = [{
    id: 1, cat: "haarlem", bronnen: ["NH Nieuws"],
    titels: ["Politie zoekt getuigen van aanrijding in Haarlem"],
    tekst: "De politie in Haarlem zoekt getuigen van een aanrijding op de Kruisweg op 27 december rond 18.00 uur. Tips kunnen worden doorgegeven via 0900-8844.",
  }];
  const prompts: string[] = [];
  let samPoging = 0;
  let verifPoging = 0;
  const ai: any = {
    run: async (_m: string, o: any) => {
      const user = String(o?.messages?.[1]?.content || "");
      prompts.push(user);
      if (user.includes("Te controleren:\n")) {
        verifPoging++;
        if (verifPoging === 1) {
          return { response: JSON.stringify({ items: [{ id: 1, ok: false, reden: "ontbrekende toeschrijving aan de politie" }] }) };
        }
        return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) };
      }
      samPoging++;
      if (samPoging === 1) {
        return { response: JSON.stringify({ items: [{ id: 1, kop: "Getuigen gezocht na aanrijding op Kruisweg in Haarlem", ai: "Op 27 december rond 18.00 uur was er een aanrijding op de Kruisweg in Haarlem.", samenvatting: "Tips over de aanrijding op de Kruisweg kunnen worden gemeld via 0900-8844.", punten: [] }] }) };
      }
      return { response: JSON.stringify({ items: [{ id: 1, kop: "Politie zoekt getuigen van aanrijding in Haarlem", ai: "Volgens de politie vond op 27 december rond 18.00 uur een aanrijding plaats op de Kruisweg in Haarlem.", samenvatting: "De politie vraagt getuigen om tips door te geven via 0900-8844.", punten: [] }] }) };
    },
  };
  const u = usage(), af = new Set<number>(), uitval = new Set<number>();
  const res = await summarizeMetVerificatie(ai, "m", invoer, u, { afgekeurd: af, controleUitval: uitval });
  assert.equal(res.size, 1);
  assert.equal(af.size, 0);
  assert.equal(uitval.size, 0);
  assert.equal(samPoging, 2);
  assert.equal(verifPoging, 2);
  assert.ok(prompts.some((p) => p.includes("STRENGE HERPOGING") && p.includes("ontbrekende toeschrijving")), "herpoging krijgt strengere instructie met afkeuringsreden");
  console.log("✓ 1x afkeur -> strengere herpoging -> verificatie keurt poging 2 goed");
}

// 4. Uitval van de controle zelf (timeout, HTTP-fout, ongeldige JSON, afgekapt, ontbrekend id): altijd fail-closed!
{
  const bron: In = {
    id: 1, cat: "nl", bronnen: ["KNMI"],
    titels: ["KNMI geeft code geel af"],
    tekst: "Het KNMI geeft vandaag code geel af wegens zware windstoten tot 85 kilometer per uur in de kustprovincies.",
  };
  const som = {
    kop: "KNMI geeft code geel af voor kustprovincies",
    ai: "Volgens het KNMI geldt vandaag code geel wegens zware windstoten tot 85 kilometer per uur.",
    samenvatting: "Het KNMI waarschuwt inwoners van de kustprovincies voor zware windstoten tot 85 kilometer per uur.",
    punten: [],
  };
  const modes: { naam: string; ai: any }[] = [
    { naam: "timeout", ai: { run: async () => { throw new Error("timeout na 15000ms"); } } },
    { naam: "HTTP 503", ai: { run: async () => { throw new Error("AI-aanbieder HTTP 503"); } } },
    { naam: "ongeldige JSON", ai: { run: async () => ({ response: "dit is geen json" }) } },
    { naam: "afgekapte JSON", ai: { run: async () => ({ response: '{"items":[{"id":1,"ok":true}]}', finish_reason: "length" }) } },
    { naam: "lege items", ai: { run: async () => ({ response: '{"items":[]}' }) } },
  ];
  for (const m of modes) {
    const v = await verifieerSommen(m.ai, "m", [{ id: 1, bron, som }], usage());
    assert.equal(v.status, "fout", `uitval (${m.naam}) moet status fout geven`);
  }
  assert.equal(leesVerificatie('{"items":[{"id":1,"ok":"ja"}]}', [1]), null, "niet-boolean ok wordt nooit goedgekeurd");
  console.log("✓ uitval van de controle zelf in alle foutmodi strikt fail-closed");
}

// 5. End-to-end Worker-pipeline: 2x afkeur én controle-uitval vallen terug op neutrale kop + 'Lees bij <uitgever>' (nooit ongecontroleerde som)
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

{
  const t0 = Date.parse("2026-12-28T10:00:00Z"); // 11:00 CET
  const cand: Cand = { cat: "haarlem", site: "NH Nieuws", href: "https://www.nhnieuws.nl/nieuws/2026/december/28/04-haarlem-test", t: "Politie zoekt getuigen in Haarlem", s: "De politie in Haarlem zoekt getuigen van een inbraak op de Grote Houtstraat. Bel 0900-8844 met tips.", d: t0 };

  // 5a. 2x afkeur -> neutrale link 'Lees bij NH Nieuws'
  const c2x = maakCtx([cand], async (_m, o) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) return { response: JSON.stringify({ items: [{ id: 1, ok: false, reden: "verzonnen feit" }] }) };
    return { response: JSON.stringify({ items: [{ id: 1, kop: "Politie zoekt getuigen van inbraak in Haarlem", ai: "Volgens de politie was er een inbraak op de Grote Houtstraat in Haarlem.", samenvatting: "Getuigen kunnen volgens de politie tips doorgeven via 0900-8844.", punten: [] }] }) };
  }, { now: t0 });
  await draai(c2x);
  assert.equal(c2x.items.length, 1);
  assert.equal(c2x.items[0].alleenLink, true);
  assert.equal(c2x.items[0].kop, cand.t);
  assert.equal(c2x.items[0].ai, "Lees bij NH Nieuws");
  assert.equal(c2x.items[0].samenvatting, "");
  assert.equal(magPubliceren(c2x.items[0]), true);
  assert.equal(Object.keys(c2x.st.sums).length, 0);

  // 5b. Controle-uitval -> neutrale link 'Lees bij NH Nieuws', nooit ongecontroleerde samenvatting
  const cUitval = maakCtx([cand], async (_m, o) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) throw new Error("timeout");
    return { response: JSON.stringify({ items: [{ id: 1, kop: "Politie zoekt getuigen van inbraak in Haarlem", ai: "Volgens de politie was er een inbraak op de Grote Houtstraat in Haarlem.", samenvatting: "Getuigen kunnen volgens de politie tips doorgeven via 0900-8844.", punten: [] }] }) };
  }, { now: t0 });
  await draai(cUitval);
  assert.equal(cUitval.items.length, 1);
  assert.equal(cUitval.items[0].alleenLink, true);
  assert.equal(cUitval.items[0].ai, "Lees bij NH Nieuws");
  assert.equal(Object.keys(cUitval.st.sums).length, 0);
  console.log("✓ end-to-end: 2x afkeur en controle-uitval vallen beide terug op neutrale Lees bij-kaart");
}

// 6. Her-samenvatten bij wijziging in gebruikte brontekst + 'Bijgewerkt om HH:MM' (Europe/Amsterdam)
{
  const bron1 = "De politie zoekt een vermiste man van 72 jaar uit Haarlem met een blauwe jas. Bel 0800-6070 met tips.";
  const bronTriviaal = "De politie zoekt een vermiste man van 72 jaar uit Haarlem met een blauwe jas.  Bel 0800-6070 met tips!";
  const bronGewijzigd = "Update: de vermiste man van 72 jaar uit Haarlem is in goede gezondheid gevonden. De oproep is ingetrokken.";
  const kern1 = bronTekstKern(bron1);
  assert.equal(isInhoudelijkGewijzigd(kern1, bronTriviaal), false, "de oude bronkern negeert spaties en gewone leestekens");
  assert.equal(isInhoudelijkGewijzigd(kern1, bronGewijzigd), true, "gevonden/ingetrokken triggert direct her-samenvatting");

  const t1 = Date.parse("2026-12-28T10:00:00Z"); // 11:00 CET
  const t2 = Date.parse("2026-12-28T11:35:00Z"); // 12:35 CET
  let samCalls = 0;
  const aiRun = async (_m: string, o: any) => {
    const user = String(o?.messages?.[1]?.content || "");
    if (user.includes("Te controleren:\n")) return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) };
    samCalls++;
    if (user.includes("ingetrokken")) {
      return { response: JSON.stringify({ items: [{ id: 1, kop: "Vermiste man uit Haarlem in goede gezondheid gevonden", ai: "Volgens de politie is de vermiste 72-jarige man uit Haarlem in goede gezondheid gevonden.", samenvatting: "De politie laat weten dat de vermissingsoproep is ingetrokken.", punten: [] }] }) };
    }
    return { response: JSON.stringify({ items: [{ id: 1, kop: "Politie zoekt vermiste 72-jarige man in Haarlem", ai: "De politie zoekt in Haarlem een vermiste man van 72 jaar met een blauwe jas.", samenvatting: "Volgens de politie kunnen tips worden gemeld via 0800-6070.", punten: [] }] }) };
  };

  // Run 1: oorspronkelijke samenvatting
  const c1 = maakCtx([{ cat: "haarlem", site: "NH Nieuws", href: "https://www.nhnieuws.nl/vermist/haarlem-72", t: "Vermiste man Haarlem", s: bron1, d: t1 }], aiRun, { now: t1 });
  await draai(c1);
  assert.equal(samCalls, 1);
  assert.equal(c1.items[0].bijgewerkt, undefined);

  // Run 2: een gewijzigde prompttekst krijgt een nieuwe controle
  const c2 = maakCtx([{ cat: "haarlem", site: "NH Nieuws", href: "https://www.nhnieuws.nl/vermist/haarlem-72", t: "Vermiste man Haarlem", s: bronTriviaal, d: t1 }], aiRun, { now: t1 + 600e3, st: c1.st });
  await draai(c2);
  assert.equal(samCalls, 2, "de exacte prompttekst veranderde");
  assert.equal(c2.items[0].bijgewerkt, "11:10");

  // Run 3: inhoudelijke wijziging -> her-samenvatten + 'Bijgewerkt om 12:35'
  const c3 = maakCtx([{ cat: "haarlem", site: "NH Nieuws", href: "https://www.nhnieuws.nl/vermist/haarlem-72", t: "Vermiste man Haarlem", s: bronGewijzigd, d: t2 }], aiRun, { now: t2, st: c2.st });
  await draai(c3);
  assert.equal(samCalls, 3);
  assert.equal(c3.items[0].bijgewerkt, "12:35", "Bijgewerkt om HH:MM in Nederlandse tijd (Europe/Amsterdam)");
  assert.match(c3.items[0].kop, /gevonden/i);
  const detailHtml = renderToStaticMarkup(createElement(DetailView, { item: c3.items[0], dag: "2026-12-28", bionic: false, onBack: () => {} }));
  assert.match(detailHtml, /Bijgewerkt om 12:35/);
  const sjabloon = '<html><head><title>x</title><link rel="canonical" href="x" /><script type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>';
  const serverHtml = berichtHtml(sjabloon, c3.items[0], "2026-12-28");
  assert.match(serverHtml, /Bijgewerkt om 12:35/);
  console.log("✓ her-samenvatten bij inhoudelijke bronwijziging met Bijgewerkt om HH:MM (NL-tijd)");
}
