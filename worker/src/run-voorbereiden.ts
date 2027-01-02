import { ruimOudeOfficieleCaches } from "./officieel-run";
import type { RunCtx } from "./run-ctx";
import { openBron } from "../../src/open-bronnen";
import { bewaarOpenWachttijden } from "./open-run";
import { instagramToegestaan } from "../../src/bronrechten";
import { ams, midnight } from "../../src/tijd";
import { Env, UA } from "./basis";
import { haal } from "./haal";
import { batchesOphalen, foutcode } from "./bronfouten";
import { neuronFactor, utcDag, zetDagTeller } from "./budget";
import { normLink } from "./cluster";
import { Job, Res } from "./ophalen";
import { OPENROUTER_TELLER, herstelBasis, herstelOpenRouter, kvStateWint, leesState, onvolledigMelding, uurInhoudVandaag, verouderd, type KvStand } from "./opslag";
import { hash } from "./state";
import { linkkaarten, type Uur } from "./samenvat-wachtrij";
import { State } from "./state";
import { jobGroep, tierVan, type TierCache, verdeelJobs } from "./tier";
import { YT_NIEUWS, igUser, ruimYtCache, ytUrl } from "./videos";
import { BR_URL, KNMI_VERW, OM_URL } from "./weer";
import { isWeigering } from "./weigering";
import { X_VIDEO, xFouten, xUser } from "./x";
import { YT_STORING_TEKST, isYtFeed, onbereikbaar, ytCanary } from "./ytstoring";

export async function voorbereiden(c: RunCtx, bindings: Env) {
    const { tel } = c;
    // KV en DO-opslag lopen via de tellende proxy's van deze run (meta.kvWritesRun, tellerregel)
    const env = { ...bindings, NIEUWS: tel.kv }, opslag = tel.opslag as DurableObjectStorage, T0 = Date.now(), now = Date.now(), A = ams(now), U = utcDag(now), since = midnight(now);
    c.env = env;
    c.opslag = opslag;
    c.T0 = T0;
    c.now = now;
    c.A = A;
    c.U = U;
    c.since = since;
    // BUDGET / NEURON_FACTOR: de echte Cloudflare-teller kan hoger staan dan onze schatting (docs/ai-budget.md)
    const model = env.MODEL, CAP = +(env.CAP || 40), FACTOR = neuronFactor(env.NEURON_FACTOR), BUDGET = +(env.BUDGET || 9000) / FACTOR;
    c.model = model;
    c.CAP = CAP;
    c.FACTOR = FACTOR;
    c.BUDGET = BUDGET;
    const site = env.SITE.replace(/\/$/, "");
    const [bronnenR, staticR, geladen, kvState] = await Promise.all([
      c.nacht ? null : haal(`${site}/bronnen.json?t=${now}`, { ua: UA, timeout: 15000 }),
      haal(`${site}/data.json?statisch=1&t=${now}`, { ua: UA, timeout: 15000 }).catch(() => { console.error("voorbereiden: statische data.json ophalen mislukt"); return new Response(null, { status: 503 }); }),
      leesState(opslag),
      env.NIEUWS.get("state", "json").catch(() => { console.error("voorbereiden: KV state lezen mislukt"); return null; }) as Promise<State | null>,
    ]);
    // state staat primair in DO-opslag; de KV-kopie wordt alleen gelezen en wint bij nieuwere inhoud (terugrollen naar de vorige Worker, of een mislukte DO-write), zie kvStateWint
    const kvWint = !geladen || kvStateWint(geladen.st, kvState, geladen.at);
    if (geladen?.onvolledig && !kvWint) console.error(onvolledigMelding(kvState));
    const stateRaw: State | null = kvWint ? (geladen?.onvolledig ? herstelBasis(geladen.st, kvState) : kvState) ?? geladen?.st ?? null : geladen!.st;
    // KV-state gebruikt: alle delen opnieuw schrijven (lege vorige tekst = verschilt altijd) en DO-delen die KV niet kent wissen
    const vorigeDelen = kvWint ? Object.fromEntries(Object.keys(geladen?.json || {}).map((k) => [k, ""])) : geladen!.json;
    c.vorigeDelen = vorigeDelen;
    const bronnen: any = await bronnenR?.json();
    c.bronnen = bronnen;
    const stat: any = staticR.ok ? await staticR.json().catch(() => { console.error("voorbereiden: statische data.json onleesbaar"); return null; }) : null;
    c.stat = stat;
    if (Array.isArray(stat?.items)) stat.items = stat.items.filter((i: any) => !isWeigering(i));
    // cache per Amsterdamse dag, neuronenteller per UTC-dag: de teller loopt door over de Amsterdamse datumgrens
    const st: State = stateRaw && (c.nacht || stateRaw.datum === A.iso) ? stateRaw : { datum: A.iso, neurons: stateRaw?.neurons || 0, calls: stateRaw?.calls || 0, inTok: stateRaw?.inTok, outTok: stateRaw?.outTok, geschat: stateRaw?.geschat, foutN: stateRaw?.foutN, neuronDag: stateRaw?.neuronDag ?? stateRaw?.datum, sums: stateRaw?.sums || {}, links: stateRaw?.links || {}, hashes: stateRaw?.hashes || {}, runs: 0, okAt: stateRaw?.okAt || {} };
    if (st !== stateRaw && stateRaw?.somAfgekeurd) {
      st.somAfgekeurd = stateRaw.somAfgekeurd;
      st.somAfgekeurdBron = stateRaw.somAfgekeurdBron;
      st.somHerkansd = stateRaw.somHerkansd;
    }
    ruimOudeOfficieleCaches(st, stateRaw?.links);
    bewaarOpenWachttijden(stateRaw, st, now);
    c.st = st;
    st.ytEmbed = ruimYtCache(stateRaw?.ytEmbed, now);
    st.officieleNeuronen = stateRaw?.neuronDag === U ? stateRaw.officieleNeuronen : undefined;
    zetDagTeller(st, U);
    st.llm ||= stateRaw?.llm || {};
    if (env.OPENROUTER_API_KEY) {
      const oud = herstelOpenRouter(kvState?.llm?.[OPENROUTER_TELLER], geladen?.st.llm?.[OPENROUTER_TELLER]);
      if (oud) st.llm[OPENROUTER_TELLER] = oud;
    }
    st.okAt ||= {};
    st.hashes ||= {};
    st.runs++;
    if (!c.nacht) {
      // De vorige publicatie is ook de dagstand van kaarten die uit hun feed vallen (#1653).
      // Alleen een mislukte of achterlopende KV-lezing houdt de publicatie tegen; onleesbare inhoud mag een nieuwe `uur` niet blijvend blokkeren.
      const tekst = await env.NIEUWS.get("uur").catch(() => { console.error("voorbereiden: KV vorige uur lezen mislukt"); c.publicatieOverslaan = true; return null; });
      let vorigUur: Uur | null = null;
      try { vorigUur = tekst ? JSON.parse(tekst) as Uur : null; } catch { console.error("voorbereiden: vorige uur onleesbaar"); }
      // Een achterlopende lezing (KV is niet direct overal gelijk) zou kaarten uit de laatste publicatie wissen.
      const ks = ((await opslag.get("kvstand")) as KvStand | undefined) || {};
      const h = vorigUur ? await hash(`${ams(Date.parse(vorigUur.gegenereerd) || 0).iso}\n${uurInhoudVandaag({ ...vorigUur, filmpjes: (vorigUur as any).filmpjes || [] })}`) : undefined;
      if (verouderd(ks.uur, vorigUur?.gegenereerd, h, now) && ks["uur-nacht"]?.h !== (h ?? null)) {
        console.error("voorbereiden: KV vorige uur loopt achter");
        c.publicatieOverslaan = true;
      }
      if (!st.samenvatWachtrij) c.linkkaarten = linkkaarten(vorigUur, now);
      c.vorigUur = vorigUur;
    }
}

export async function jobs(c: RunCtx) {
    const { bronnen, env, geplandTijd, meldBronfouten, now, opslag, since } = c;
    // ---- jobs
    const jobs = new Map<string, Job>();
    const add = (j: Job) => { if (!jobs.has(j.url)) jobs.set(j.url, j); };
    const srcFeeds: { key: string; g: string; s: any; urls: string[] }[] = [];
    c.srcFeeds = srcFeeds;
    for (const g of bronnen.groepen || []) for (const s of g.bronnen || []) {
      const urls: string[] = (s.feeds || []).map((f: any) => f.url).filter((url: string) => !!url && (!igUser(url) || instagramToegestaan(igUser(url))));
      if (!urls.length) continue;
      srcFeeds.push({ key: `${g.id}|${s.id}`, g: g.id, s, urls });
      for (const url of urls) {
        const max = s.feeds.find((f: any) => f.url === url)?.max ?? (g.id === "politiek" ? 2 : undefined);
        const pad = s.feeds.find((f: any) => f.url === url)?.pad;
        add({ url, kind: igUser(url) ? "insta" : xUser(url) ? "x" : "feed", label: s.naam.replace(/^Instagram\s+|\s*\(Kittygram\)$/g, ""), ...(max != null ? { max } : {}), ...(typeof pad === "string" && pad ? { pad } : {}) });
      }
    }
    for (const [naam, cid] of Object.entries(YT_NIEUWS)) add({ url: ytUrl(cid), kind: "feed", label: naam });
    for (const [u, naam] of Object.entries(X_VIDEO)) add({ url: `https://x.com/${u}`, kind: "x", label: naam, alleenVideo: true });
    add({ url: BR_URL, kind: "json" }); add({ url: OM_URL, kind: "json" });
    add({ url: KNMI_VERW, kind: "text" });

    const all = [...jobs.values()];
    const insta = all.filter((j) => j.kind === "insta"), xj = all.filter((j) => j.kind === "x");
    c.insta = insta;
    c.xj = xj;
    const rest = all.filter((j) => !["insta", "x"].includes(j.kind) && jobGroep(j) === "core"), restYt = all.filter((j) => !["insta", "x"].includes(j.kind) && jobGroep(j) !== "core" && !openBron(j.url));
    const openJobs = all.filter((j) => j.kind === "feed" && openBron(j.url));
    const batches: Job[][] = [];
    // X apart en vast verdeeld (zelfde DO = zelfde 'laatst gelukt'-geheugen): 1 verzoek per account, terugval 1 extra
    for (let i = 0; i < xj.length; i += 15) batches.push(xj.slice(i, i + 15));
    // Instagram apart: per account 1 profiel + max 3 video-embeds = max 4 verzoeken (DO-limiet 50)
    for (let i = 0; i < insta.length; i += 10) batches.push(insta.slice(i, i + 10));
    for (let i = 0; i < rest.length; i += 30) batches.push(rest.slice(i, i + 30));
    for (let i = 0; i < restYt.length; i += 30) batches.push(restYt.slice(i, i + 30));
    // Nieuwe open bronnen apart: tien feeds plus robots.txt en eventuele redirects blijven onder de subrequestlimiet.
    if (openJobs.length) batches.push(openJobs);
    // tiers (#465): core elke run, zwaar (YouTube-feeds) elke 15 minuten, social (X, Instagram) elke 30; de rest komt uit de laatst gelukte run (tc:<url> in Runner-opslag)
    const bronTier = tierVan(geplandTijd);
    c.bronTier = bronTier;
    const tcCache = new Map<string, TierCache<Res>>();
    // altijd laden: ook een mislukte fetch in een 15/30-run valt terug op het tc:-resultaat van vandaag
    await Promise.all(all.filter((j) => jobGroep(j) !== "core").map(async (j) => {
      const c = await opslag.get<TierCache<Res>>(`tc:${j.url}`).catch(() => { console.error("voorbereiden: tier-cache lezen mislukt"); return undefined; });
      if (c && c.r && typeof c.at === "number") tcCache.set(j.url, c);
    }));
    const vd = verdeelJobs(all, bronTier, tcCache, since, now), uitvoeren = new Set(vd.uitvoeren.map((j) => j.url));
    c.vd = vd;
    c.fetcherHoofd = 0;
    const haalBatch = async (b: Job[], naam: string): Promise<Res[]> => batchesOphalen([b], async () => {
      c.fetcherHoofd++;
      const stub = env.FETCHER.get(env.FETCHER.idFromName(naam));
      const r = await stub.fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: b, since }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as Res[];
    }, (url, code, ms) => ({ url, ok: false, status: 0, code, ms }));
    // #480: eerst één YouTube-feed (kanarie); bij 404/5xx slaan we de rest van de YouTube-feeds deze run over.
    // Alleen de overige YouTube-feeds wachten op de kanarie: alle andere batches vertrekken er direct naast.
    const isYt = (j: Job) => j.kind === "feed" && isYtFeed(j.url);
    const haalNietYt = async () => (await Promise.all(batches.map(async (b0, i) => {
      const b = b0.filter((j) => uitvoeren.has(j.url) && !isYt(j));
      if (!b.length) return [] as Res[];
      const naam = b[0].kind === "x" ? `x${i}` : b[0].kind === "insta" ? `ig${i}` : `f${i}`;
      return haalBatch(b, naam);
    }))).flat();
    c.ytStoringUrls = new Set<string>();
    c.ytStoring = null;
    const haalYt = async () => {
      const yk = await ytCanary(vd.uitvoeren, (js) => haalBatch(js, "ytc"));
      c.ytStoring = yk.storing;
      if (yk.storing) {
        c.ytStoringUrls = new Set([...yk.canary.map((r) => r.url), ...yk.overslaan.map((j) => j.url)]);
        console.warn(`YouTube-feedstoring: canary HTTP ${yk.storing.status}, ${yk.storing.overgeslagen} feeds overgeslagen`);
      }
      const ytSkipRes: Res[] = yk.overslaan.map((j) => ({ url: j.url, ok: false, status: 0, err: "YouTube-feedstoring", ms: 0 }));
      const ytBatches: Job[][] = [];
      // Ook een netwerkherpoging en een 403/429-herpoging kosten subrequests.
      for (let i = 0; i < yk.rest.length; i += 12) ytBatches.push(yk.rest.slice(i, i + 12));
      const ytRest = (await Promise.all(ytBatches.map((b, i) => haalBatch(b, `fy${i}`)))).flat();
      return [...yk.canary, ...ytSkipRes, ...ytRest];
    };
    const [gehaaldAnder, gehaaldYt] = await Promise.all([haalNietYt(), haalYt()]);
    c.gehaaldYt = gehaaldYt;
    const gehaald = [...gehaaldYt, ...gehaaldAnder];
    meldBronfouten(gehaald.filter((r) => !r.ok).map((r) => ({ url: r.url, code: r.code || foutcode(r.err || "", r.status), ms: r.ms || 0, ...(r.status ? { status: r.status } : {}) })));
    const nieuwsUrls = new Set(srcFeeds.flatMap((f) => f.urls));
    if (nieuwsUrls.size && !gehaald.some((r) => nieuwsUrls.has(r.url) && r.ok)) throw new Error("Geen nieuwsbron bereikbaar; vorige data behouden");
    const xUrls = new Set(xj.map((j) => j.url));
    const xDiagnose = xFouten(gehaald.filter((r) => xUrls.has(r.url)));
    c.xDiagnose = xDiagnose;
    if (xDiagnose.length) console.warn(`X-accounts mislukt: ${xDiagnose.map((f) => f.account).join(", ")}`);
    // laatste gelukte resultaat van niet-core bronnen bewaren voor de runs waarin ze overgeslagen worden (alleen DO-opslag, geen KV)
    const tcNieuw: Record<string, TierCache<Res>> = {};
    for (const r of gehaald) if (r.ok && !(r.url in tcNieuw)) { const j = all.find((x) => x.url === r.url); if (j && jobGroep(j) !== "core") tcNieuw[`tc:${r.url}`] = { at: now, r }; }
    // Mislukte open bron: vorige inhoud bewaren en de poging onthouden, zodat niet elke 5 minuten opnieuw wordt opgehaald.
    for (const r of gehaald) if (!r.ok && openBron(r.url)) {
      const oud = tcCache.get(r.url);
      tcNieuw["tc:" + r.url] = { ...(oud && oud.at >= since ? oud : { at: 0, r }), poging: now, ...(r.openWachtTot ? { wachtTot: r.openWachtTot } : {}) };
    }
    const tcSleutels = Object.keys(tcNieuw);
    for (let i = 0; i < tcSleutels.length; i += 100) await opslag.put(Object.fromEntries(tcSleutels.slice(i, i + 100).map((k) => [k, tcNieuw[k]]))).catch(() => console.error("tier-cache schrijven mislukt"));
    // mislukte niet-core fetch: tc:-resultaat van vandaag gebruiken (items, video's en bronstats blijven gelijk, de inhoudshash springt niet); de fout alleen in `laatsteFout` (buiten de hash)
    const terugval = gehaald.map((r) => {
      if (r.ok) return r;
      const j = all.find((x) => x.url === r.url), c = tcCache.get(r.url);
      return j && jobGroep(j) !== "core" && c && c.at >= since ? { ...c.r, cachedAt: c.at, terugvalFout: r.err || "geen antwoord" } as Res : r;
    });
    const results = [...terugval, ...vd.uitCache];
    c.results = results;
    const R = new Map(results.map((r) => [r.url, r]));
    c.R = R;
    const T1 = Date.now();
    c.T1 = T1;
}

export async function bronstats(c: RunCtx) {
    const { R, insta, now, srcFeeds, st, xj } = c;
    // ---- bronstats
    const bronstats: Record<string, { vandaag: number | null; laatste?: string; fout?: string; ok?: string; laatsteFout?: string; storing?: boolean }> = {};
    c.bronstats = bronstats;
    const nowIso = new Date(now).toISOString();
    // uit de tier-cache: tijdstip van de laatste echte ophaalactie, niet "nu"
    const okVan = (ok: Res[]) => (ok.every((r) => r.cachedAt) ? new Date(Math.min(...ok.map((r) => r.cachedAt!))).toISOString() : nowIso);
    for (const f of srcFeeds) {
      const rs = f.urls.map((u) => R.get(u)).filter(Boolean) as Res[];
      const ok = rs.filter((r) => r.ok);
      const ob = onbereikbaar(rs, c.ytStoringUrls);
      if (!ok.length && ob.alleenYt) { bronstats[f.key] = { vandaag: null, fout: YT_STORING_TEKST, storing: true, ...(st.okAt![f.key] ? { ok: st.okAt![f.key] } : {}) }; continue; }
      if (!ok.length) { bronstats[f.key] = { vandaag: null, fout: rs.map((r) => r.err).filter(Boolean).join("; ").slice(0, 80) || "geen antwoord", ...(st.okAt![f.key] ? { ok: st.okAt![f.key] } : {}) }; continue; }
      const okTijd = okVan(ok);
      st.okAt![f.key] = okTijd;
      const seen = new Set<string>();
      let newest: number | null = null;
      for (const r of ok) {
        for (const e of r.entries || []) seen.add(normLink(e.l || e.t));
        if (r.newest && (newest == null || r.newest > newest)) newest = r.newest;
      }
      const o: any = { vandaag: seen.size, ok: okTijd };
      if (newest) o.laatste = new Date(newest).toISOString();
      if (ob.alleenYt) o.fout = YT_STORING_TEKST;
      else if (ob.fout) o.fout = `${ob.fout} van ${ob.totaal} feeds niet bereikbaar`;
      if (ob.storing) o.storing = true;
      const tf = rs.find((r) => r.terugvalFout && !c.ytStoringUrls.has(r.url)); if (tf) o.laatsteFout = tf.terugvalFout!.slice(0, 80);
      bronstats[f.key] = o;
    }

    // Filmpjes: per platform één regel in Bronnen (laatst gelukt / Ophalen mislukt)
    const vidStat = (key: string, js: Job[]) => {
      const rs = js.map((j) => R.get(j.url)).filter(Boolean) as Res[];
      if (!rs.length) return;
      const ok = rs.filter((r) => r.ok);
      const n = rs.reduce((a, r) => a + (r.videos?.length || 0), 0);
      const storing = js.some((j) => c.ytStoringUrls.has(j.url));
      if (storing && !ok.length) { bronstats[key] = { vandaag: null, fout: YT_STORING_TEKST, storing: true, ...(st.okAt![key] ? { ok: st.okAt![key] } : {}) }; return; }
      if (!ok.length) { bronstats[key] = { vandaag: null, fout: [...new Set(rs.map((r) => r.err).filter(Boolean))].join("; ").slice(0, 80) || "geen antwoord", ...(st.okAt![key] ? { ok: st.okAt![key] } : {}) }; return; }
      const okTijd = okVan(ok);
      st.okAt![key] = okTijd;
      const tf = rs.find((r) => r.terugvalFout && !c.ytStoringUrls.has(r.url));
      const ob = onbereikbaar(rs, c.ytStoringUrls);
      bronstats[key] = { vandaag: n, ok: okTijd, ...(ob.fout ? { fout: `${ob.fout} van ${ob.totaal} niet bereikbaar` } : storing ? { fout: YT_STORING_TEKST } : {}), ...(storing ? { storing: true } : {}), ...(tf ? { laatsteFout: tf.terugvalFout!.slice(0, 80) } : {}) };
    };
    vidStat("filmpjes|youtube", Object.values(YT_NIEUWS).map((cid) => ({ url: ytUrl(cid), kind: "feed" } as Job)));
    vidStat("filmpjes|instagram", insta);
    vidStat("filmpjes|x", xj);
}
