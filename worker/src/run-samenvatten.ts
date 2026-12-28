import { MODEL_KLEIN } from "../../src/modellen";
import type { RunCtx } from "./run-ctx";
import { jinaHostToegestaan } from "./jina-hosts";
import { magPubliceren } from "../../src/publicatie";
import { llmTimeoutMs } from "../../src/llm-aanroep";
import { invoerBijKop } from "../../src/puntenrelevantie";
import { ams } from "../../src/tijd";
import { summarizeMetVerificatie, telAanroepFout, type In, type Sum, type Usage } from "./ai";
import { bronTekstKern, isInhoudelijkGewijzigd } from "./verificatie";
import { aiFout, quotaSleutel } from "./budget";
import { BATCH, bijwerkGezien, bundelBeslis } from "./bundel";
import { cluster, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { clusterHash, vindClusterSum } from "./clusterhash";
import { kortBronTekstAf } from "./artikel";
import { kiesVoorAI } from "./index";
import { kopieStand, somStand, type LlmState } from "./llm";
import { budgetTier, kiesModel, logLlmFout } from "./llmfout";
import { type Res } from "./ophalen";
import { runPlafonds, runsOver } from "./runslot";
import { herindeelShow, nietAlsNieuws, showCat } from "./showcat";
import { zuiverSom } from "./somcheck";
import { herindeelSport, sportCatItem } from "./sportcat";
import { BEKENDMAKING_HINTS, NEWS_CATS, NIET_ALS_NIEUWS } from "./state";
import { bruikbareInvoer, isWeigering } from "./weigering";

export async function kandidaten(c: RunCtx) {
    const { R, srcFeeds } = c;
    // ---- nieuws-kandidaten
    const cands: Cand[] = [];
    c.cands = cands;
    const seenL = new Set<string>();
    const buitenL = new Set<string>();
    c.buitenL = buitenL; // links uit buitenlandfeeds, ook als een algemene feed ze eerder bracht
    for (const f of srcFeeds) {
      // Politiek: ook Instagram/YouTube-posts van partijen zijn 'nieuws' (eigen rubriek); andere social-bronnen niet.
      if (!NEWS_CATS.includes(f.g) || NIET_ALS_NIEUWS.has(f.s.id)) continue;
      for (const u of f.urls) {
        if (nietAlsNieuws(f.g, f.s.info || "", u)) continue; // per feed-URL: RTL Boulevard-site telt, de YouTube-feed niet
        if (/known_exploited|\.json($|\?)/.test(u)) continue;
        for (const e of [...(R.get(u)?.entries || [])].sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, f.s.feeds.find((feed: any) => feed.url === u)?.max)) {
          if (!e.t || !e.l) continue;
          if (f.s.id === "officielebekendmakingen" && !BEKENDMAKING_HINTS.test(e.t + " " + e.s)) continue;
          const k = normLink(e.l);
          if (/buitenland/i.test(u)) buitenL.add(k);
          if (seenL.has(k)) continue;
          seenL.add(k);
          cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, img: e.img });
        }
      }
    }
    c.clusters = cluster(cands);
    // Een politieke post over hetzelfde verhaal hoort bij dat nieuwsbericht (rubriek van het nieuws, partij als extra bron)
    for (const k of c.clusters) {
      if (!k.c.some((c) => ["f1", "voetbal", "auto", "sport"].includes(c.cat))) k.cat = k.c.find((c) => c.cat !== "politiek")?.cat || "politiek";
      herindeelSport(k);
      herindeelShow(k);
    }
}

export async function routine(c: RunCtx) {
    const { A, stat } = c;
    // ---- wat de routine (08:00) al heeft: niet opnieuw samenvatten
    const statToday = stat && typeof stat.gegenereerd === "string" && ams(Date.parse(stat.gegenereerd)).iso === A.iso;
    const statItems: any[] = statToday ? (stat.items || []).filter((i: any) => !(i.bronnen || []).some((b: any) => {
      try {
        const host = new URL(b.href).hostname.toLowerCase();
        return ["cmVkZGl0LmNvbQ==", "cmVkZC5pdA=="].some((d) => { const domein = atob(d); return host === domein || host.endsWith(`.${domein}`); });
      } catch { return false; } // bron zonder geldige href: niet uitsluiten
    }) && magPubliceren(i)) : [];
    c.statItems = statItems;
    for (const i of statItems) {
      i.cat = sportCatItem(i) || i.cat;
      i.cat = showCat({ cat: i.cat, items: (i.bronnen || []).map((b: any) => ({ href: b.href || "" })), kop: `${i.kop || ""} ${i.ai || ""}` }) || i.cat;
    }
    const statLinks = new Set(statItems.flatMap((i: any) => (i.bronnen || []).map((b: any) => normLink(b.href || ""))));
    const statTok = statItems.map((i: any) => toks(`${i.kop} ${i.ai}`));
    const covered = (k: Cluster) => k.c.some((c) => statLinks.has(normLink(c.href))) || statTok.some((t) => { const { n, j } = sim(k.tok, t); return n >= 4 && j >= 0.25; });
    const nCovered = c.clusters.filter(covered).length;
    c.nCovered = nCovered;
    c.clusters = c.clusters.filter((k) => !covered(k));
}

/** Jina-artikeltekst vooraf ophalen voor todo-clusters zonder RSS-tekst (#2512).
 *  Resultaat in c.artVooraf (href → tekst) en gedeeld via st.art met de leesVerder-fase.
 *  Max 20 per run (Jina gratis: 20/min); alleen hosts in worker/src/jina-hosts.ts; niet herhalen (st.artJ).
 */
export async function voorafArtikels(c: RunCtx) {
  const { env, since, st, todo } = c;
  st.art ||= {}; st.artJ ||= {};
  const artVooraf = new Map<string, string>();
  c.artVooraf = artVooraf;
  c.jinaGebruikt = 0;
  // Oude cache kan nog ongeldige alinea's bevatten; zuiver vóór alle cache-leespaden.
  for (const k of todo) {
    const l = normLink(k.c[0].href), al = st.art[l];
    if (l in st.art) st.art[l] = Array.isArray(al) ? al.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
  }
  // Clusters die Jina-tekst nodig hebben: korte of lege RSS-tekst, Jina-host, nog niet geprobeerd
  const teHalen = todo
    .filter((k) => {
      const url = k.c[0].href, s = k.c[0].s || "";
      if (s.length >= 150) return false;
      const l = normLink(url);
      if (l in st.art! && st.art![l].join(" ").length >= 300) return false;
      return jinaHostToegestaan(url) && !st.artJ![l];
    })
    .slice(0, 20);
  // Vul artVooraf vanuit bestaande cache (vorige runs)
  for (const k of todo) {
    const l = normLink(k.c[0].href);
    if (l in st.art! && st.art![l].join(" ").length >= 300) artVooraf.set(l, kortBronTekstAf(st.art![l], 1500));
  }
  if (!teHalen.length) return;
  const urls = [...new Set(teHalen.map((k) => k.c[0].href))];
  c.jinaGebruikt = urls.length;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 130_000);
  try {
    const resp = await env.FETCHER.get(env.FETCHER.idFromName("jvooraf"))
      .fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: urls.map((url) => ({ url, kind: "artj" })), since }), signal: ac.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const rj = (await resp.json()) as Res[];
    if (!Array.isArray(rj)) throw new Error("ongeldige Jina-respons");
    for (const r of rj) {
      if (!r || typeof r !== "object" || typeof r.url !== "string" || (r.json != null && !Array.isArray(r.json))) continue;
      const l = normLink(r.url);
      st.artJ![l] = 1;
      const al: string[] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
      if (al.join(" ").length >= 300) { st.art![l] = al; artVooraf.set(l, kortBronTekstAf(al, 1500)); }
    }
  } catch (e: any) { console.error("vooraf-artikels: Jina-fetch mislukt:", String(e?.message || e).slice(0, 80)); }
  finally { clearTimeout(timer); }
}

export async function samenvattingen(c: RunCtx) {
    const { U, env, now, st, tel } = c;
    c.artVooraf ||= new Map<string, string>();
    // ---- samenvattingen: eerst per link, daarna per titel en rubriek
    // Ook een gecachete som wordt gecontroleerd (#476): een slechte telt als afwezig (en wordt binnen de normale caps opnieuw gemaakt), slechte punten vallen weg.
    const bronTekstVan = (k: Cluster) => {
      const l = normLink(k.c[0].href);
      const art = st.art?.[l]?.join(" ") || c.artVooraf.get(l) || "";
      return [k.c.slice(0, 4).map((b) => `${b.t || ""} ${b.s || ""}`).join(" "), art].filter(Boolean).join(" ");
    };
    c.bronTekstVan = bronTekstVan;
    const zuiver = (som: (Sum & { at: number }) | null | undefined, bron?: string) => som && !isWeigering(som) ? zuiverSom(som, bron) : null;
    st.somAfgekeurd ||= {};
    const opgegeven = (k: Cluster) => !!st.somAfgekeurd![k.key];
    c.opgegeven = opgegeven;
    const ruweSumOf = (k: Cluster) => {
      for (const c of k.c) { const id = st.links[normLink(c.href)]; if (id && st.sums[id]) return st.sums[id]; }
      return vindClusterSum(st.hashes!, st.sums, k.c[0].t, k.cat, now);
    };
    c.controleUitval = new Set<string>();
    c.herzienClusters = new Set<string>();
    const sumOf = (k: Cluster) => {
      const s = ruweSumOf(k);
      if (!s) return null;
      const bt = bronTekstVan(k);
      if (s.bronKern && isInhoudelijkGewijzigd(s.bronKern, bt)) {
        c.herzienClusters!.add(k.key);
        return null;
      }
      return zuiver(s, bt);
    };
    c.sumOf = sumOf;
    // Afgekeurde gecachete som die deze run niet opnieuw gemaakt wordt: niet verdwijnen maar extractief tonen
    const slechtGecachet = (k: Cluster) => !sumOf(k) && !!ruweSumOf(k);
    c.slechtGecachet = slechtGecachet;
    // Keten-stand = Worker-stand + wat /samenvatting vandaag al via Groq gebruikte (KV groq-chat:<UTC-dag>), zodat de dagslimiet per model over beide telt.
    const groqChatKey = `groq-chat:${U}`;
    c.groqChatKey = groqChatKey;
    const groqChat = ((await env.NIEUWS.get(groqChatKey, "json").catch(() => { console.error("samenvatten: KV Groq-teller lezen mislukt"); return null; })) as LlmState | null) || {};
    const ketenStand = somStand(st.llm!, groqChat, U), ketenVoor = kopieStand(ketenStand);
    c.ketenStand = ketenStand;
    c.ketenVoor = ketenVoor;
    const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llmTimeoutMs: llmTimeoutMs(env.LLM_TIMEOUT_MS), llm: { sleutel: env.GROQ_API_KEY, mistralSleutel: env.MISTRAL_API_KEY, mistralMaandTokens: env.MISTRAL_MAAND_TOKENS, mistralTussenpoos: env.MISTRAL_TUSSENPOOS_MS, state: ketenStand } };
    c.usage = usage;
    c.llmKlaar = null;
    c.runner.llmBewaar = async () => { await c.runner.bewaarLlmDo(tel, ketenVoor, ketenStand, c.llmKlaar); };
    // Alleen-politiek (losse partijposts) nooit door de AI: die tonen we zoals de partij ze schrijft.
    const geweigerd = new Set(c.clusters.filter((k) => { const s = ruweSumOf(k); return s && isWeigering(s); }).map((k) => k.key));
    c.geweigerd = geweigerd;
    // bruikbareInvoer-check verschoven naar budget() zodat lege-RSS-clusters eerst Jina-tekst kunnen ophalen (#2512)
    const todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k));
    c.todo = todo;
}

export async function budget(c: RunCtx) {
    const { BUDGET, CAP, U, env, force, geweigerd, interval, model, now, st, sumOf, todo, usage } = c;
    // ---- AI-budget in trappen (gratis = 10.000 neuronen/dag, BUDGET = eigen plafond daaronder)
    //  <70%: hoofdmodel voor alles · 70–90%: klein model, minder berichten · 90–100%: klein model, alleen NL/Haarlem · daarna: geen AI.
    // Per run hooguit 2x het eerlijke deel van wat er nog over is, zodat ook de late uren samenvattingen krijgen.
    const SMALL = env.SMALL_MODEL || MODEL_KLEIN;
    // video-samenvattingen op verzoek (functions/samenvatting.ts) tellen mee in hetzelfde dagbudget
    const leesVid = async () => +((await env.NIEUWS.get(`vid-neurons:${U}`).catch(() => { console.error("samenvatten: KV video-neuronen lezen mislukt"); return null; })) || 0) || 0;
    c.leesVid = leesVid;
    c.vidN = await leesVid();
    const used = () => st.neurons + c.vidN + usage.neurons;
    c.used = used;
    const tier = () => budgetTier(used(), BUDGET);
    c.tier = tier;
    // aandeel van deze run uit de tijd (interval tussen runs en minuten tot 24:00), niet uit een uuraanname
    const runsLeft = runsOver(now, interval);
    c.runsLeft = runsLeft;
    const runBudget = runPlafonds(BUDGET - st.neurons - c.vidN, runsLeft, interval).runBudget;
    c.runBudget = runBudget;
    const tier0 = tier();
    usage.kleinModel = SMALL;
    usage.magKlein = () => tier() < 4 && usage.neurons < runBudget && usage.llm?.cloudflare !== false;
    usage.magRetry = () => tier() === 1 && usage.neurons < runBudget; // retry na timeout alleen in de ruimste tier en binnen het runplafond (#873)
    c.runCapped = false;
    const modelsUsed = new Set<string>();
    c.modelsUsed = modelsUsed;
    // prioriteit: meer bronnen eerst, dan nieuwste; eerlijk verdeeld over rubrieken
    // Na Jina-verrijking: kandidaten beoordelen op de verrijkte invoer (RSS + Jina/cache) (#2512)
    const invoerMetArt = (k: Cluster) => k.c.slice(0, 4).map((b, idx) => {
      if (idx !== 0) return b;
      const l = normLink(b.href);
      const art = st.art?.[l];
      const vooraf = c.artVooraf.get(l);
      return art?.length ? { ...b, artikel: art } : vooraf ? { ...b, artikel: [vooraf] } : b;
    });
    const todoAI = todo.filter((k) => bruikbareInvoer(invoerMetArt(k)));
    const byCat: Record<string, Cluster[]> = {};
    for (const k of todoAI.sort((a, b) => b.c.length - a.c.length || Math.max(...b.c.map((c) => c.d)) - Math.max(...a.c.map((c) => c.d)))) (byCat[k.cat] ||= []).push(k);
    const capN = tier0 === 1 ? CAP : tier0 === 2 ? Math.min(CAP, 15) : tier0 === 3 ? 8 : 0;
    const pick = kiesVoorAI(byCat, tier0, capN);
    // budget op (>=100%): geen AI-aanroep, wel één eenduidige logregel per run (alleen als er werk lag)
    if (tier0 === 4 && todo.length) logLlmFout("LLM_BUDGET", "budget", "-", 0);
    // quotaOut = alleen echt op: eigen budget bereikt of een echte dagquota-fout (KV-vlag ai-quota:<UTC-dag>). Een tijdelijke fout (429/rate-limit) stopt alleen de rest van deze run.
    const quotaBekend = !!(await env.NIEUWS.get(quotaSleutel(U)).catch(() => { console.error("samenvatten: KV quotamarkering lezen mislukt"); return null; }));
    c.quotaOut = quotaBekend || st.neurons + c.vidN >= BUDGET;
    c.quotaReden = quotaBekend ? "dagquota" : c.quotaOut ? "budget" : "";
    c.tijdelijk = 0;
    let quotaKvWrites = 0;
    const aiFoutAf = async (e: any) => {
      const soort = aiFout(e);
      if (soort === "dagquota") {
        c.quotaOut = true; c.quotaReden = "dagquota";
        if (!quotaBekend && !quotaKvWrites) { quotaKvWrites++; await env.NIEUWS.put(quotaSleutel(U), "1", { expirationTtl: 2 * 86400 }).catch((x) => console.error("KV-schrijffout ai-quota", x)); }
      } else if (soort === "tijdelijk") c.tijdelijk++;
    };
    c.aiFoutAf = aiFoutAf;
    // Echte Cloudflare-dagquota die Groq opving: toch quotaOut + KV-vlag, en Cloudflare wordt overgeslagen.
    const cfStand = async () => { if (usage.llm!.cloudflareFout) await aiFoutAf(usage.llm!.cloudflareFout); };
    c.cfStand = cfStand;
    if (c.quotaOut) usage.llm!.cloudflare = false;
    const modelNu = () => { const m = kiesModel(tier(), model, SMALL); modelsUsed.add(m); return m; };
    c.modelNu = modelNu;
    const toIn = (k: Cluster, id: number): In => {
      const cs = k.c.slice(0, 4);
      const basis = cs.map((c) => invoerBijKop(c.s, c.href)).join(" // ");
      // Verrijking met artikeltekst (Jina) als de RSS-beschrijving te kort is (#2512)
      const jinaT = c.artVooraf.get(normLink(k.c[0].href)) || "";
      const tekst = basis.trim().length < 150 && jinaT
        ? (jinaT + (basis.trim() ? " // " + basis.trim() : "")).slice(0, 1500)
        : basis.slice(0, 900);
      return { id, cat: k.cat, bronnen: [...new Set(cs.map((c) => c.site))], titels: [...new Set(cs.map((c) => c.t))].slice(0, 3), tekst };
    };
    // bundelen (#453): nieuwe clusters wachten op een volle batch of op de 10-minutengrens; force en interval 60 gaan direct
    st.aiGezien ||= {};
    bijwerkGezien(st.aiGezien, todoAI.map((k) => k.key), now);
    const bundel = bundelBeslis(st.aiGezien, pick.map((k) => k.key), now, interval, force);
    c.bundel = bundel;
    const groups: Cluster[][] = [];
    if (!bundel.uitgesteld) for (let i = 0; i < pick.length; i += BATCH) groups.push(pick.slice(i, i + BATCH));
    const doGroup = async (g: Cluster[]) => {
      if (c.tijdelijk) return;
      // Cloudflare op of eigen budget bereikt: met Groq-sleutel gaan de samenvattingen via Groq door (kost geen neuronen).
      if (c.quotaOut || used() >= BUDGET) { c.quotaOut = true; c.quotaReden ||= "budget"; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      if (usage.neurons >= runBudget) { c.runCapped = true; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      try {
        const afgekeurd = new Set<number>();
        const controleUitval = new Set<number>();
        const invoer = g.map((k, i) => toIn(k, i + 1));
        const res = await summarizeMetVerificatie(env.AI, modelNu(), invoer, usage, { afgekeurd, controleUitval });
        g.forEach((k, i) => {
          if (controleUitval.has(i + 1)) {
            c.controleUitval ||= new Set<string>();
            c.controleUitval.add(k.key);
            if (c.herzienClusters?.has(k.key)) delete st.sums[k.key];
            return;
          }
          if (afgekeurd.has(i + 1)) {
            st.somAfgekeurd![k.key] = now; // geen som bewaren; valt terug op neutrale link ("Lees bij <uitgever>")
            if (c.herzienClusters?.has(k.key)) delete st.sums[k.key];
            return;
          }
          const s = res.get(i + 1);
          if (!s) return;
          if (isWeigering(s)) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          const bt = c.bronTekstVan ? c.bronTekstVan(k) : `${invoer[i].titels.join(" ")} ${invoer[i].tekst}`;
          const herzien = !!c.herzienClusters?.has(k.key);
          st.sums[id] = { ...s, at: now, bronKern: bronTekstKern(bt), ...(herzien ? { bijgewerkt: now } : {}) };
          for (const c of k.c) st.links[normLink(c.href)] = id;
          const hash = clusterHash(k.c[0].t, k.cat);
          if (hash) st.hashes![hash] = id;
        });
      } catch (e: any) {
        telAanroepFout(usage, e);
        await aiFoutAf(e);
      }
      await cfStand();
    };
    for (const groep of groups) await doGroup(groep);
    bijwerkGezien(st.aiGezien, todoAI.filter((k) => !sumOf(k)).map((k) => k.key), now);
}

export async function items(c: RunCtx) {
    const { geweigerd, sumOf } = c;
    // ---- items opbouwen: alleen kaarten met een geverifieerde samenvatting; nooit ruw:true / extractieve noodtekst (#2512).
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    c.firstSentence = firstSentence;
    const shown = c.clusters.filter((k) => !geweigerd.has(k.key) && (!!sumOf(k) || (k.cat !== "politiek" && (!!c.opgegeven?.(k) || !!c.controleUitval?.has(k.key)))));
    c.shown = shown;
}
