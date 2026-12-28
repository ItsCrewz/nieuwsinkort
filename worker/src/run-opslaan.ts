import type { RunCtx } from "./run-ctx";
import { berekenBody, etag, voorafTekst } from "../../functions/data.json";
import { schrijfRun, uurFout } from "../../src/kv";
import { ams } from "../../src/tijd";
import { datumNL } from "./basis";
import { groqTokens, telOp, type LlmState, verschilStand } from "./llm";
import { MEER_MIN_MS, bewaarKvStand, leesKvDag, moetPubliceren, moetSchrijven, publiceerInterval, schrijfState, type KvStand, uurInhoudVandaag } from "./opslag";
import { uurSleutel, voorafTeller } from "./runslot";
import { hash } from "./state";
import { videomoment, zonderGisteren } from "./videomoment";
import { isWeigering } from "./weigering";
import { bronGeblokkeerd, meetOverzicht, telBronnen, type BronMeting, type Uitkomst } from "./bronterugval";
import { normLink } from "./cluster";

export async function wegschrijven(c: RunCtx) {
    const { FACTOR, T0, T1, U, W, artErr, bronTier, bronstats, bundel, cands, dD, dF, dOut, diepN, diepRun, env, fOut, fg, gehaaldYt, groqChatKey, interval, items, jLinks, ketenStand, ketenVoor, mc, meer, meerKeys, model, modelsUsed, nCovered, nodig, now, ogLinks, ogOnbekend, opslag, results, runBudget, runsLeft, st, stat, tabSam, tier, usage, vd, xDiagnose, ytDiag, ytGeblokkeerd, ytToegestaan, ytWeggelaten } = c;
    // ---- wegschrijven
    st.stAt = now;
    telOp(st.llm!, verschilStand(ketenVoor, ketenStand)); // alleen het eigen verschil, niet de meegenomen Function-stand
    c.llmKlaar = { stAt: now, llm: JSON.stringify(st.llm) };
    const groqVandaag = groqTokens(U, st.llm, (await env.NIEUWS.get(groqChatKey, "json").catch(() => { console.error("opslaan: KV Groq-teller lezen mislukt"); return null; })) as LlmState | null);
    st.neurons += usage.neurons; st.calls += usage.calls;
    st.inTok = (st.inTok || 0) + usage.inTok; st.outTok = (st.outTok || 0) + usage.outTok; st.geschat = (st.geschat || 0) + (usage.geschat || 0); st.foutN = (st.foutN || 0) + (usage.foutN || 0);
    const out = {
      datum: datumNL(now), gegenereerd: new Date(now).toISOString(), dag_samenvatting: c.kort, tab_samenvatting: tabSam, weer: W.weer, filmpjes: fOut, dumpert: dOut, items, bronstats, meerKeys, ytGeblokkeerd,
      meta: { tier: bronTier, xFouten: xDiagnose, ytStoring: c.ytStoring, ytFeeds: gehaaldYt.filter((r) => r.ytPad).map((r) => ({ url: r.url, pad: r.ytPad })), bronnenOvergeslagen: vd.overgeslagen, fetcherHoofd: c.fetcherHoofd, kvWrites: 0, kvWritesRun: 0, kvWritesDag: 0, publiceerInterval: 10 as number | string, kvSleutels: [] as string[], kvWritesOg: 0, ogTreffers: ogLinks.length - ogOnbekend.length, ogNieuw: ogOnbekend.length, ytWeggelaten, ytControles: c.ytControles, ytDiag, model, routine: stat?.gegenereerd || null, nieuweSamenvattingen: Object.values(st.sums).filter((s) => s.at === now).length, kandidaten: cands.length, clusters: c.clusters.length + nCovered, alInRoutine: nCovered, items: items.length, ruw: items.filter((i) => i.ruw).length, quotaOp: c.quotaOut, aiStand: ["", "normaal", "zuinig", "krap", "op"][c.quotaOut ? 4 : tier()], aiModellen: [...modelsUsed], runBudget: Math.round(runBudget), runInterval: interval, runsLeft: Math.round(runsLeft * 100) / 100, runVol: c.runCapped, aiWachtend: bundel.uitgesteld ? bundel.wachtend : 0, aiGebundeld: bundel.uitgesteld, dubbeleFilmpjes: dF.removed + dD.removed, filmGroepNieuw: fg.nieuw, filmGroepAi: fg.aiCall, filmGroepUitgesteld: fg.uitgesteld, dubbelVoorbeelden: [...dD.groups, ...dF.groups].slice(0, 8), metFoto: items.filter((i) => i.beelden?.length).length, ogOpgehaald: ogLinks.length, leesVerder: { berichten: mc.length, metMeer: meerKeys.length, metUitleg: meerKeys.filter((k) => meer[k].uitleg).length, nieuweUitleg: c.diepNieuw, uitlegStop: c.diepStop, uitlegRunBudget: Math.round(diepRun), neuronenUitleg: Math.round(diepN), artikelenOpgehaald: nodig.length, artikelenMetTekst: c.artOk, artikelenZonderTekst: c.artFout, viaJina: c.artJina, jinaGeprobeerd: jLinks.length, artikelFouten: artErr }, neuronenRun: Math.round(usage.neurons), tokensRun: { in: usage.inTok, uit: usage.outTok }, aiGeschat: usage.geschat || 0, neuronenFoutRun: Math.round(usage.foutN || 0), aiTijdelijk: c.tijdelijk, quotaReden: c.quotaReden || null, neuronFactor: FACTOR, budgetDag: U, dag: { neuronen: Math.round(st.neurons), calls: st.calls, tokensIn: st.inTok, tokensUit: st.outTok, geschat: st.geschat, neuronenFout: Math.round(st.foutN || 0) }, neuronenVandaag: Math.round(st.neurons), neuronenVideo: Math.round(c.vidN), aiTokens: usage.aanbieders || {}, aiCalls: usage.calls, aiFouten: usage.fails, aiFoutenAanroep: usage.fAanroep || 0, aiFoutenOutput: usage.fOutput || 0, aiLaatsteFout: usage.laatsteFout || null, aiTerugval: usage.terugval || 0, aiTerugvalGroq: usage.terugvalGroq || 0, somAfgekeurd: usage.somAfgekeurd || 0, somHerpoging: usage.somHerpoging || 0, somOpgegeven: usage.somOpgegeven || 0, somOpgegevenOpen: Object.keys(st.somAfgekeurd!).length, groqTokensVandaag: groqVandaag, feeds: results.length, feedsFout: results.filter((r) => !r.ok).map((r) => `${r.url} ${r.err}`), msOphalen: T1 - T0, msTotaal: Date.now() - T0 },
    };
    c.out = out;
    // Meting van de bronterugval: aparte DO-sleutel, zodat de telling over middernacht heen blijft bestaan.
    try {
      const gepubliceerd = new Map<string, Uitkomst>();
      for (const i of [...(c.statItems || []), ...items]) for (const b of i.bronnen || []) {
        const l = normLink(b.href || "");
        const u: Uitkomst = i.alleenLink ? "leesBij" : "samenvatting";
        if (u === "samenvatting" || !gepubliceerd.has(l)) gepubliceerd.set(l, u);
      }
      const huidig = new Map<string, Uitkomst>();
      for (const b of cands || []) if (bronGeblokkeerd(st, b.href)) huidig.set(normLink(b.href), gepubliceerd.get(normLink(b.href)) || "wachtend");
      for (const [l, u] of gepubliceerd) {
        const href = "https://" + l;
        if (bronGeblokkeerd(st, href) && !huidig.has(l)) huidig.set(l, u);
      }
      const oud = await opslag.get<BronMeting>("bronterugval-meting");
      const meting = await telBronnen(oud, now, [...huidig].map(([l, uitkomst]) => ({ href: "https://" + l, uitkomst })));
      if (JSON.stringify(oud || {}) !== JSON.stringify(meting)) await opslag.put("bronterugval-meting", meting);
      const overzicht = meetOverzicht(meting);
      (out.meta as any).bronterugval = overzicht;
      (out as any).bronterugval = overzicht;
    } catch { console.error("bronterugval: meting opslaan mislukt"); }
    const dynamisch = Object.keys(st.bronGeblokkeerd || {});
    if (dynamisch.length) (out as any).bronnenGeblokkeerd = dynamisch;
    if (c.bronnenOngecontroleerd?.length) (out as any).bronnenOngecontroleerd = c.bronnenOngecontroleerd;
    (out as any).broncontrole = 1;
    (out as any).broncontroleData = 1;
    // De inhoudshash volgt uitsluitend de oorspronkelijke selectie van vandaag.
    const momenten: [string, { dag: string; lijst: any[] }][] = [];
    c.momenten = momenten;
    for (const tab of ["filmpjes", "dumpert"] as const) {
      const sleutel = `video-moment:${tab}`;
      try {
        const vorig = await opslag.get<{ dag: string; lijst: any[] }>(sleutel);
        const keuze = videomoment(out[tab], vorig, now, ytToegestaan);
        if (keuze.bewaar) momenten.push([sleutel, keuze.bewaar]);
        out[tab] = keuze.lijst as typeof out["dumpert"] & typeof out["filmpjes"];
      } catch { console.error("videomoment lezen mislukt"); }
    }
    // oude samenvattingen (niet meer in de feeds) opruimen
    for (const [k, t] of Object.entries(st.somAfgekeurd!)) if (now - t >= 24 * 3600e3) delete st.somAfgekeurd![k];
    const live = new Set(c.clusters.map((k) => k.key));
    for (const id of Object.keys(st.sums)) if (!live.has(id) && now - st.sums[id].at >= 24 * 3600e3) { delete st.sums[id]; }
    for (const [l, id] of Object.entries(st.links)) if (!st.sums[id]) delete st.links[l];
    for (const [h, id] of Object.entries(st.hashes!)) if (!st.sums[id] || now - st.sums[id].at >= 24 * 3600e3) delete st.hashes![h];
}

export async function kvOpslaan(c: RunCtx) {
    const { A, U, env, meer, momenten, now, opslag, out, st, stat, tel, vorigeDelen } = c;
    // ---- KV alleen bij wijziging (of hartslag van 50 minuten); state staat primair in DO-opslag (#452)
    const ks: KvStand = (await opslag.get("kvstand")) || {}, wijz: KvStand = {};
    const uurH = await hash(`${A.iso}\n${uurInhoudVandaag(out)}`), meerH = await hash(JSON.stringify({ datum: A.iso, items: meer }));
    // publicatie hooguit elke PUBLICEER_MIN_MS (en bij veel writes vandaag langzamer, zie publiceerInterval); hartslag blijft 50 minuten
    const kvDag = await leesKvDag(c.runner.ctx.storage, U), pubInt = publiceerInterval(kvDag);
    const schrijfUur = moetPubliceren(ks.uur, uurH, now, pubInt), schrijfStateKv = moetSchrijven(ks.state, undefined, now);
    // data-vooraf: de body volgt `uur` (nieuw, of anders de laatst geschreven versie), de statische data en sv-klaar; alleen schrijven bij een andere etag
    let voorafNieuw: { h: string; waarde: string } | null = null;
    if (stat) {
      try {
        const sv = await env.NIEUWS.get("sv-klaar", "json");
        const H: any = schrijfUur ? out : await env.NIEUWS.get("uur", "json");
        if (Array.isArray(H?.items)) H.items = H.items.filter((i: any) => !isWeigering(i));
        if (H) {
          const body = await berekenBody(stat, H, sv, Date.now()), tag = await etag(body), h = `${A.iso}|${await etag(await berekenBody(zonderGisteren(stat), zonderGisteren(H), sv, Date.now()))}`;
          if (moetPubliceren(ks["data-vooraf"], h, now, pubInt)) voorafNieuw = { h, waarde: voorafTekst(A.iso, tag, body) };
        }
      } catch { console.error("data-vooraf berekenen mislukt"); }
    }
    // H2 (#2712): `uur` en `data-vooraf` verwijzen naar sleutels in KV "meer"; die blob volgt de afgeremde cadans (MEER_MIN_MS), tenzij er gepubliceerd wordt
    // terwijl hij gewijzigd is. Dan gaat hij in dezelfde run mee, voor data-vooraf (die als laatste wordt geschreven), zodat /meer geen 404 geeft op nieuwe sleutels.
    const schrijfMeer = moetPubliceren(ks.meer, meerH, now, Math.max(pubInt, MEER_MIN_MS)) || (ks.meer?.h !== meerH && (schrijfUur || !!voorafNieuw));
    // vooraf meegeteld zodat de opgeslagen `uur`-metadata ze bevat (kvWritesRun = puts tot nu + de geplande eindschrijfacties)
    const gepland = [...(schrijfUur ? ["uur"] : []), ...(schrijfStateKv ? ["state"] : []), ...(schrijfMeer ? ["meer"] : []), ...(voorafNieuw ? ["data-vooraf"] : [])];
    out.meta.kvWritesRun = out.meta.kvWrites = tel.kvN() + gepland.length;
    out.meta.kvSleutels = [...new Set([...tel.kvSleutels(), ...gepland])];
    out.meta.kvWritesDag = kvDag + out.meta.kvWritesRun; out.meta.publiceerInterval = Number.isFinite(pubInt) ? Math.round(pubInt / 60e3) : "hartslag";
    let stateOpgeslagen = false;
    // tellende proxy: slaagt de put niet, dan komt de stand niet in `wijz` en probeert de volgende run het opnieuw
    const kvPut = async (naam: string, v: string, h: string | undefined) => { await env.NIEUWS.put(naam, v); wijz[naam] = { at: now, ...(h !== undefined ? { h } : {}) }; };
    const uurGelukt = await schrijfRun({ put: async (k: string, v: string) => {
      if (k === "uur") { if (schrijfUur) await kvPut("uur", v, uurH); }
      else if (k === "meer") { if (schrijfMeer) await kvPut("meer", v, meerH); }
      else {
        const status = { volledig: true };
        try { await schrijfState(opslag, st, vorigeDelen, status); stateOpgeslagen = true; }
        catch (x) { console.error("opslagfout state (DO)", x); status.volledig = false; }
        // KV-kopie voor /samenvatting en terugdraaien: hooguit ±50 minuten oud; mislukte DO-write = altijd schrijven (de volgende run en /samenvatting hebben de neuronenstand nodig)
        // ook bij een overgeslagen deel (geen st:at): de KV-kopie wint dan bij de volgende run, zie kvStateWint
        if (schrijfStateKv || !status.volledig) { await kvPut("state", v, undefined); if (!stateOpgeslagen) stateOpgeslagen = true; /* KV-kopie bevat de llm-stand van deze run al */ }
      }
    } }, out, st, { datum: A.iso, gegenereerd: out.gegenereerd, items: meer }, async () => {
      // Eigen CPU/subrequest-budget voor video-samenvattingen na het nieuws.
      // teller per Amsterdams uur: bij runs elke 5 minuten niet bij elke run resetten
      await opslag.put("vooraf", voorafTeller(await opslag.get<{ uur: number; n: number }>("vooraf"), uurSleutel(Date.now()), Date.now()));
      const gepland = await opslag.getAlarm(), over = Date.now() + 60e3;
      if (gepland === null || gepland > over) await opslag.setAlarm(over);
    });
    if (schrijfUur && uurGelukt) for (const [sleutel, moment] of momenten) {
      await opslag.put(sleutel, moment).catch(() => console.error("videomoment schrijven mislukt"));
    }
    if (stateOpgeslagen) c.runner.llmBewaar = null; else await c.runner.bewaarLlm(); // state niet weggeschreven: Groq-verbruik toch bijschrijven
    if (voorafNieuw && uurGelukt && ams().iso === A.iso) {
      try { await kvPut("data-vooraf", voorafNieuw.waarde, voorafNieuw.h); } catch { console.error("KV-schrijffout data-vooraf"); }
    }
    await bewaarKvStand(opslag, wijz).catch(() => console.error("kvstand opslaan mislukt"));
    // de afronding hierboven is gedaan; een mislukte nieuwswrite telt voor bewaakteRun toch als mislukte run (500, faalReeks)
    const fout = uurFout(schrijfUur, uurGelukt);
    if (fout) throw fout;
    return { ok: true, ...out.meta, gegenereerd: out.gegenereerd, kvWritesRun: tel.kvN(), kvWritesDag: out.meta.kvWritesDag, publiceerInterval: out.meta.publiceerInterval, kvSleutels: tel.kvSleutels(), doWritesRun: tel.doN() };
}
