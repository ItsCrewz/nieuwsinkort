import { ARTIKEL_SEO, versieerArtikelen, type ArtikelSeo } from "./artikel-seo";
import type { Uur } from "./samenvat-wachtrij";
import type { RunCtx } from "./run-ctx";
import { berekenBody, etag, voorafTekst } from "../../functions/data.json";
import { schrijfRun, uurFout } from "../../src/kv";
import { ams } from "../../src/tijd";
import { zonderOphaaltijd } from "../../src/youtube-api";
import { datumNL } from "./basis";
import { groqTokens, telOp, type LlmState, verschilStand } from "./llm";
import { MEER_MIN_MS, bewaarKvStand, leesKvDag, moetPubliceren, moetSchrijven, publiceerInterval, schrijfState, verwijderDumpertState, type KvStand, uurInhoudVandaag } from "./opslag";
import { uurSleutel, voorafTeller } from "./runslot";
import { hash } from "./state";
import { videomoment, zonderGisteren } from "./videomoment";
import { AFKEUR_WACHT_MS } from "./samenvat-wachtrij";
import { isWeigering } from "./weigering";

export function bewaarRunVerbruik(c: RunCtx) {
  const { st, now, usage, ketenVoor, ketenStand } = c;
  st.stAt = now;
  telOp(st.llm!, verschilStand(ketenVoor, ketenStand)); // alleen het eigen verschil
  c.llmKlaar = { stAt: now, llm: JSON.stringify(st.llm) };
  st.neurons += usage.neurons; st.calls += usage.calls;
  st.inTok = (st.inTok || 0) + usage.inTok; st.outTok = (st.outTok || 0) + usage.outTok;
  st.geschat = (st.geschat || 0) + (usage.geschat || 0); st.foutN = (st.foutN || 0) + (usage.foutN || 0);
}

export async function wegschrijven(c: RunCtx) {
    const { FACTOR, T0, T1, U, W, artErr, bronTier, bronstats, bundel, cands, dF, diepN, diepRun, env, fOut, fg, gehaaldYt, groqChatKey, interval, items, jLinks, mc, meer, meerKeys, model, modelsUsed, nCovered, nodig, now, ogLinks, ogOnbekend, opslag, results, runBudget, runsLeft, st, stat, tier, usage, vd, xDiagnose, ytDiag, ytGeblokkeerd, ytToegestaan, ytWeggelaten } = c;
    // ---- wegschrijven
    bewaarRunVerbruik(c);
    const groqVandaag = groqTokens(U, st.llm, (await env.NIEUWS.get(groqChatKey, "json").catch(() => { console.error("opslaan: KV Groq-teller lezen mislukt"); return null; })) as LlmState | null);
    // Bewaar de oorspronkelijke RSS-invoer voor de nachtrun buiten de publieke kaarten.
    const linkkaartBronnen = Object.fromEntries(items.filter((i) => i.alleenLink && c.linkkaartBronnen?.[i.id]).map((i) => [i.id, c.linkkaartBronnen![i.id]]));
    const out = {
      ...(Object.keys(linkkaartBronnen).length ? { linkkaartBronnen } : {}),
      datum: datumNL(now), gegenereerd: new Date(now).toISOString(), weer: W.weer, filmpjes: fOut, ...(env.YOUTUBE_API_KEY ? { artikelVideos: c.artikelVideos || [] } : {}), items, bronstats, meerKeys, ytGeblokkeerd,
      meta: { tier: bronTier, xFouten: xDiagnose, ytStoring: c.ytStoring, ytFeeds: gehaaldYt.filter((r) => r.ytPad).map((r) => ({ url: r.url, pad: r.ytPad })), bronnenOvergeslagen: vd.overgeslagen, fetcherHoofd: c.fetcherHoofd, kvWrites: 0, kvWritesRun: 0, kvWritesDag: 0, publiceerInterval: 10 as number | string, kvSleutels: [] as string[], kvWritesOg: 0, ogTreffers: ogLinks.length - ogOnbekend.length, ogNieuw: ogOnbekend.length, ytWeggelaten, ytControles: c.ytControles, ytDiag, model, routine: stat?.gegenereerd || null, nieuweSamenvattingen: Object.values(st.sums).filter((s) => s.at === now).length, kandidaten: cands.length, clusters: c.clusters.length + nCovered, alInRoutine: nCovered, items: items.length, ruw: items.filter((i) => i.ruw).length, quotaOp: c.quotaOut, aiStand: ["", "normaal", "zuinig", "krap", "op"][c.quotaOut ? 4 : tier()], aiModellen: [...modelsUsed], runBudget: Math.round(runBudget), runInterval: interval, runsLeft: Math.round(runsLeft * 100) / 100, runVol: c.runCapped, aiWachtend: bundel.uitgesteld ? bundel.wachtend : 0, aiGebundeld: bundel.uitgesteld, dubbeleFilmpjes: dF.removed, filmGroepNieuw: fg.nieuw, filmGroepAi: fg.aiCall, filmGroepUitgesteld: fg.uitgesteld, dubbelVoorbeelden: dF.groups.slice(0, 8), metFoto: items.filter((i) => i.beelden?.length).length, ogOpgehaald: ogLinks.length, leesVerder: { berichten: mc.length, metMeer: meerKeys.length, metUitleg: meerKeys.filter((k) => meer[k].uitleg).length, nieuweUitleg: c.diepNieuw, uitlegStop: c.diepStop, uitlegRunBudget: Math.round(diepRun), neuronenUitleg: Math.round(diepN), artikelenOpgehaald: nodig.length, artikelenMetTekst: c.artOk, artikelenZonderTekst: c.artFout, viaJina: c.artJina, jinaGeprobeerd: jLinks.length, artikelFouten: artErr }, neuronenRun: Math.round(usage.neurons), tokensRun: { in: usage.inTok, uit: usage.outTok }, aiGeschat: usage.geschat || 0, neuronenFoutRun: Math.round(usage.foutN || 0), aiTijdelijk: c.tijdelijk, quotaReden: c.quotaReden || null, neuronFactor: FACTOR, budgetDag: U, dag: { neuronen: Math.round(st.neurons), calls: st.calls, tokensIn: st.inTok || 0, tokensUit: st.outTok || 0, geschat: st.geschat || 0, neuronenFout: Math.round(st.foutN || 0) }, neuronenVandaag: Math.round(st.neurons), neuronenVideo: Math.round(c.vidN), aiTokens: usage.aanbieders || {}, aiCalls: usage.calls, aiFouten: usage.fails, aiFoutenAanroep: usage.fAanroep || 0, aiFoutenOutput: usage.fOutput || 0, aiLaatsteFout: usage.laatsteFout || null, aiTerugval: usage.terugval || 0, aiTerugvalGroq: usage.terugvalGroq || 0, somAfgekeurd: usage.somAfgekeurd || 0, somHerpoging: usage.somHerpoging || 0, somOpgegeven: usage.somOpgegeven || 0, somOpgegevenOpen: Object.keys(st.somAfgekeurd!).length, groqTokensVandaag: groqVandaag, feeds: results.length, feedsFout: results.filter((r) => !r.ok).map((r) => `${r.url} ${r.err}`), msOphalen: T1 - T0, msTotaal: Date.now() - T0 },
    };
    c.out = out;
    // De inhoudshash volgt uitsluitend de oorspronkelijke selectie van vandaag.
    const momenten: [string, { dag: string; lijst: any[] }][] = [];
    c.momenten = momenten;
    for (const tab of ["filmpjes"] as const) {
      const sleutel = `video-moment:${tab}`;
      try {
        const vorig = await opslag.get<{ dag: string; lijst: any[] }>(sleutel);
        const keuze = videomoment(out[tab], vorig, now, ytToegestaan);
        if (keuze.bewaar) momenten.push([sleutel, keuze.bewaar]);
        out[tab] = keuze.lijst;
      } catch { console.error("videomoment lezen mislukt"); }
    }
    // oude samenvattingen (niet meer in de feeds) opruimen
    for (const [k, t] of Object.entries(st.somAfgekeurd!)) if (now - t >= AFKEUR_WACHT_MS) delete st.somAfgekeurd![k];
    if (st.somAfgekeurdBron) for (const k of Object.keys(st.somAfgekeurdBron)) if (!st.somAfgekeurd![k]) delete st.somAfgekeurdBron[k];
    if (st.somHerkansd) for (const k of Object.keys(st.somHerkansd)) if (!st.somAfgekeurd![k]) delete st.somHerkansd[k];
    const live = new Set(c.clusters.map((k) => k.key));
    for (const id of Object.keys(st.sums)) if (!live.has(id) && now - st.sums[id].at >= 24 * 3600e3) { delete st.sums[id]; }
    for (const [l, id] of Object.entries(st.links)) if (!st.sums[id]) delete st.links[l];
    for (const [h, id] of Object.entries(st.hashes!)) if (!st.sums[id] || now - st.sums[id].at >= 24 * 3600e3) delete st.hashes![h];
}

export async function bewaarRunState(c: RunCtx, schrijfKv: () => Promise<void>, hartslag: boolean, gedaan: () => void): Promise<void> {
  const { opslag, st, vorigeDelen } = c;
  const status = { volledig: true };
  try { await schrijfState(opslag, st, vorigeDelen, status); gedaan(); }
  catch { console.error("opslagfout state (DO)"); status.volledig = false; }
  // Een onvolledige DO-stand heeft een volledige KV-kopie nodig, ook vóór de volgende hartslag.
  if (hartslag || !status.volledig) { await schrijfKv(); gedaan(); }
}

export async function kvOpslaan(c: RunCtx) {
    const { A, U, env, meer, momenten, now, opslag, out, st, stat, tel } = c;
    // ---- KV alleen bij wijziging (of hartslag van 50 minuten); state staat primair in DO-opslag (#452)
    verwijderDumpertState(st);
    const ks: KvStand = (await opslag.get("kvstand")) || {}, wijz: KvStand = {};
    const vorigeSeo = await opslag.get<ArtikelSeo>(ARTIKEL_SEO);
    // Eenmalige migratie: behoud de identiteit en metadata van de al gepubliceerde dag.
    const vorigUur = !vorigeSeo && ks.uur
      ? c.vorigUur === undefined ? await env.NIEUWS.get("uur", "json") as Uur | null : c.vorigUur
      : null;
    const zaai = (d: Uur | null) => {
      const generatie = Date.parse(d?.gegenereerd || "");
      return Array.isArray(d?.items) && Number.isFinite(generatie) && ams(generatie).iso === A.iso ? d.items : [];
    };
    const seo = versieerArtikelen(out.items, A.iso, now, vorigeSeo, [...zaai(vorigUur), ...zaai(stat)]);
    out.items = seo.items;
    const uurH = await hash(`${A.iso}\n${uurInhoudVandaag(out)}`), meerH = await hash(JSON.stringify({ datum: A.iso, items: meer }));
    // publicatie hooguit elke PUBLICEER_MIN_MS (en bij veel writes vandaag langzamer, zie publiceerInterval); hartslag blijft 50 minuten
    const kvDag = await leesKvDag(opslag, U), pubInt = publiceerInterval(kvDag);
    const schrijfUur = moetPubliceren(ks.uur, uurH, now, pubInt), schrijfStateKv = moetSchrijven(ks.state, undefined, now);
    // data-vooraf: de body volgt `uur` (nieuw, of anders de laatst geschreven versie), de statische data en sv-klaar; alleen schrijven bij een andere etag
    let voorafNieuw: { h: string; waarde: string } | null = null;
    if (stat) {
      try {
        const sv = await env.NIEUWS.get("sv-klaar", "json");
        const H: any = schrijfUur ? out : await env.NIEUWS.get("uur", "json");
        if (Array.isArray(H?.items)) H.items = H.items.filter((i: any) => !isWeigering(i));
        if (H) {
          const body = await berekenBody(stat, H, sv, Date.now()), tag = await etag(body), h = `${A.iso}|${await etag(zonderOphaaltijd(await berekenBody(zonderGisteren(stat), zonderGisteren(H), sv, Date.now())))}`;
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
      else await bewaarRunState(c, () => kvPut("state", v, undefined), schrijfStateKv, () => { stateOpgeslagen = true; });
    } }, out, st, { datum: A.iso, gegenereerd: out.gegenereerd, items: meer }, async () => {
      // Eigen CPU/subrequest-budget voor video-samenvattingen na het nieuws.
      // teller per Amsterdams uur: bij runs elke 5 minuten niet bij elke run resetten
      await opslag.put("vooraf", voorafTeller(await opslag.get<{ uur: number; n: number }>("vooraf"), uurSleutel(Date.now()), Date.now()));
      const gepland = await opslag.getAlarm(), over = Date.now() + 60e3;
      if (gepland === null || gepland > over) await opslag.setAlarm(over);
    });
    if (schrijfUur && uurGelukt && seo.veranderd) {
      await opslag.put(ARTIKEL_SEO, seo.stand).catch(() => console.error("artikelmetadata opslaan mislukt"));
    }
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
