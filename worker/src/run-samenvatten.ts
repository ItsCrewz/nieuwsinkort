import { MODEL_KLEIN } from "../../src/modellen";
import type { RunCtx } from "./run-ctx";
import { alleBronnen, bronGeblokkeerd, controleMislukt, feitenBronnen, geldigeHerkomst, heeftBlokkade, markeerGeblokkeerd, migreerBronnen, tekstVan, toegestaneBronnen, zoekAlternatieven } from "./bronterugval";
import { beveiligItem, isPrimair } from "../../src/brontoegang";
import { magPubliceren } from "../../src/publicatie";
import { llmTimeoutMs } from "../../src/llm-aanroep";
import { invoerBijKop } from "../../src/puntenrelevantie";
import { ams } from "../../src/tijd";
import { summarize, telAanroepFout, type In, type Sum, type Usage } from "./ai";
import { aiFout, quotaSleutel } from "./budget";
import { BATCH, bijwerkGezien, bundelBeslis } from "./bundel";
import { cluster, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { clusterHash, vindClusterSum } from "./clusterhash";
import { kortBronTekstAf } from "./artikel";
import { kiesVoorAI } from "./index";
import { kopieStand, somStand, type LlmState } from "./llm";
import { budgetTier, kiesModel, logLlmFout } from "./llmfout";
import { haalArtikelBatches, type Job } from "./ophalen";
import { externeUrl } from "./url";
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
    for (let n = 0; n < statItems.length; n++) statItems[n] = beveiligItem(statItems[n]);
    c.statItems = statItems;
    for (const i of statItems) {
      i.cat = sportCatItem(i) || i.cat;
      i.cat = showCat({ cat: i.cat, items: (i.bronnen || []).map((b: any) => ({ href: b.href || "" })), kop: `${i.kop || ""} ${i.ai || ""}` }) || i.cat;
    }
    const dekkend = statItems.filter((i: any) => !i.alleenLink);
    const statLinks = new Set(dekkend.flatMap((i: any) => (i.bronnen || []).map((b: any) => normLink(b.href || ""))));
    const statTok = dekkend.map((i: any) => toks(`${i.kop} ${i.ai}`));
    const covered = (k: Cluster) => k.c.some((c) => statLinks.has(normLink(c.href))) || statTok.some((t) => { const { n, j } = sim(k.tok, t); return n >= 4 && j >= 0.25; });
    const nCovered = c.clusters.filter(covered).length;
    c.nCovered = nCovered;
    c.routineClusters = c.clusters.filter(covered);
    c.clusters = c.clusters.filter((k) => !covered(k));
}

const SOCIAAL_VOORAF = /(^|\.)(instagram\.com|youtube\.com|youtu\.be|x\.com|twitter\.com)$/i;
const controleerbaar = (b: Cand) => {
  const u = externeUrl(b.href);
  if (!u) return false;
  return !SOCIAAL_VOORAF.test(new URL(u).hostname);
};

/** Directe artikeltekst vooraf ophalen van toegestane bronnen; nooit via een leesdienst.
 *  Controleert vóór de AI ook gewone bronnen op robots.txt, betaalmuren en blokkades.
 */
export async function voorafArtikels(c: RunCtx) {
  const { env, since, st, todo } = c;
  st.art ||= {}; st.artJ ||= {};
  migreerBronnen(st);
  const artVooraf = new Map<string, string>();
  c.artVooraf = artVooraf;
  c.jinaGebruikt = 0;
  for (const k of todo) {
    for (const b of alleBronnen(k)) {
      const l = normLink(b.href), al = st.art[l];
      if (l in st.art) st.art[l] = Array.isArray(al) ? al.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    }
  }

  const haalRonde = async (clusters: Cluster[], max: number, alleenNieuw?: Set<Cluster>) => {
    const urls = new Map<string, string>();
    const voeg = (b: Cand) => {
      const l = normLink(b.href);
      if (urls.size < max && !urls.has(l) && !(l in st.art!) && !c.bronControleMislukt?.includes(l) && !bronGeblokkeerd(st, b.href) && controleerbaar(b)) urls.set(l, b.href);
    };
    for (const primair of [true, false]) for (const k of clusters) {
      if (alleenNieuw && !alleenNieuw.has(k)) continue;
      if (heeftBlokkade(st, k)) {
        const bronnen = toegestaneBronnen(st, k).filter((b) => isPrimair(b.href) === primair);
        if (!primair && feitenBronnen(st, k).some((b) => isPrimair(b.href) && normLink(b.href) in st.art!)) continue;
        for (const b of bronnen.slice(0, 3)) voeg(b);
      } else if (!primair) {
        for (const b of k.c.slice(0, 4)) voeg(b);
      }
    }
    let nieuwGeblokkeerd = false;
    if (urls.size && env.FETCHER) {
      // Artikelen van dezelfde host samen, zodat één robots.txt-verzoek volstaat.
      const lijst = [...urls.values()].sort((a, b) => new URL(a).host.localeCompare(new URL(b).host));
      const batches: Job[][] = [];
      for (let i = 0; i < lijst.length; i += 20) batches.push(lijst.slice(i, i + 20).map((url) => ({ url, kind: "art" as const })));
      try {
        const { uit } = await haalArtikelBatches(env, "art", batches, since);
        for (const r of uit) {
          if (!r || typeof r.url !== "string" || !urls.has(normLink(r.url)) || r.uitgesteld) continue;
          const l = normLink(r.url);
          if (r.geblokkeerd) { markeerGeblokkeerd(st, r.url, r.err || "geblokkeerd"); nieuwGeblokkeerd = true; continue; }
          if (controleMislukt(r)) { (c.bronControleMislukt ||= []).push(l); continue; }
          (st.art ||= {})[l] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
        }
      } catch (e: any) { console.error("vooraf-artikels: direct ophalen mislukt:", String(e?.message || e).slice(0, 80)); }
    }
    return nieuwGeblokkeerd;
  };

  // Ook gecachete samenvattingen en routinekaarten moeten op vandaag gecontroleerde bronnen berusten.
  const eerderGecachet = (c.clusters || []).filter((k) => !todo.includes(k) && !!c.sumOf?.(k));
  const cacheBlok = new Set(eerderGecachet.filter((k) => heeftBlokkade(st, k)));
  if (env.FETCHER) {
    const cacheUrls = new Map<string, string>();
    const voegCache = (href: string) => {
      if (typeof href !== "string" || !href) return;
      const l = normLink(href);
      if (cacheUrls.size < 120 && !cacheUrls.has(l) && !(l in st.art!) && !bronGeblokkeerd(st, href) && controleerbaar({ href } as Cand)) cacheUrls.set(l, href);
    };
    for (const k of eerderGecachet) {
      const s = c.sumOf(k);
      const bronnen = Array.isArray(s?.feiten) ? s.feiten : k.c.slice(0, 4).map((b) => normLink(b.href));
      for (const l of bronnen) {
        const b = alleBronnen(k).find((x) => normLink(x.href) === l);
        voegCache(b ? b.href : "https://" + l);
      }
    }
    for (const i of c.statItems || []) {
      if (!i || i.alleenLink || !Array.isArray(i.bronnen)) continue;
      for (const b of i.bronnen) {
        if (!b || b.alleenLink || typeof b.href !== "string") continue;
        if (Array.isArray(i.feiten) && !i.feiten.includes(normLink(b.href))) continue;
        voegCache(b.href);
      }
    }
    const lijst = [...cacheUrls.values()].sort((a, b) => new URL(a).host.localeCompare(new URL(b).host));
    const batches: Job[][] = [];
    for (let i = 0; i < lijst.length; i += 20) batches.push(lijst.slice(i, i + 20).map((url) => ({ url, kind: "art" as const })));
    if (batches.length) {
      try {
        const { uit } = await haalArtikelBatches(env, "art", batches, since);
        for (const r of uit) {
          if (!r || typeof r.url !== "string" || !cacheUrls.has(normLink(r.url)) || r.uitgesteld) continue;
          const l = normLink(r.url);
          if (r.geblokkeerd) markeerGeblokkeerd(st, r.url, r.err || "geblokkeerd");
          else if (controleMislukt(r)) (c.bronControleMislukt ||= []).push(l);
          else (st.art ||= {})[l] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
        }
      } catch (e: any) { console.error("vooraf-artikels: controle van cache mislukt:", String(e?.message || e).slice(0, 80)); }
    }
    const vervallen = eerderGecachet.filter((k) => !c.sumOf(k));
    if (vervallen.length) {
      zoekAlternatieven(st, c.clusters || [], c.cands || []);
      for (const k of vervallen) if (k.cat !== "politiek" && !c.geweigerd?.has(k.key) && !c.opgegeven?.(k) && !todo.includes(k)) todo.push(k);
    }
  }

  // Een routinekaart waarvan de feitenbron is geblokkeerd, krijgt alsnog een toegestane vervanger.
  const herstelRoutine = () => {
    const bewaard = c.routineClusters || [];
    if (!bewaard.length) return;
    const ingetrokken = (c.statItems || []).filter((i: any) => {
      if (!i || !Array.isArray(i.bronnen)) return false;
      if (i.alleenLink) return true;
      return i.bronnen.some((b: any) => {
        if (!b || typeof b.href !== "string" || !bronGeblokkeerd(st, b.href)) return false;
        return !Array.isArray(i.feiten) || i.feiten.includes(normLink(b.href));
      });
    });
    if (!ingetrokken.length) return;
    const links = new Set<string>(ingetrokken.flatMap((i: any) => i.bronnen.map((b: any) => normLink(b?.href || ""))));
    const tokens = ingetrokken.filter((i: any) => !i.alleenLink).map((i: any) => toks(i.kop + " " + i.ai));
    const terug = bewaard.filter((k) => k.c.some((b) => links.has(normLink(b.href))) || tokens.some((t: Set<string>) => { const { n, j } = sim(k.tok, t); return n >= 4 && j >= 0.25; }));
    if (!terug.length) return;
    c.routineClusters = bewaard.filter((k) => !terug.includes(k));
    for (const k of terug) if (!c.clusters.includes(k)) c.clusters.push(k);
    c.nCovered = c.routineClusters.length;
    zoekAlternatieven(st, c.clusters, c.cands || []);
    for (const k of terug) {
      if (!c.sumOf?.(k) && k.cat !== "politiek" && !c.geweigerd?.has(k.key) && !c.opgegeven?.(k) && !todo.includes(k)) todo.push(k);
    }
  };
  herstelRoutine();

  // Verdeel de controles over rubrieken, net als de AI-selectie.
  const perCat: Record<string, Cluster[]> = {};
  for (const k of [...todo].sort((a, b) => b.c.length - a.c.length || Math.max(...b.c.map((x) => x.d)) - Math.max(...a.c.map((x) => x.d)))) (perCat[k.cat] ||= []).push(k);
  const gekozen = kiesVoorAI(perCat, 1, Math.max(1, c.CAP || 40));
  const volgorde = [...new Set([...gekozen, ...todo])];
  const herzien = new Set(eerderGecachet.filter((k) => heeftBlokkade(st, k) && !cacheBlok.has(k)));
  const eerder = new Set(todo.filter((k) => heeftBlokkade(st, k) && !herzien.has(k)));
  // Eerst de geselecteerde clusters; geblokkeerde clusters daarbuiten krijgen alleen resterende ruimte.
  const clusters = [...new Set([...gekozen, ...(c.clusters || []).filter((k) => heeftBlokkade(st, k)), ...volgorde])];
  const nieuwGeblokkeerd = await haalRonde(clusters, 120);
  {
    if (nieuwGeblokkeerd) zoekAlternatieven(st, c.clusters || [], c.cands || []);
    const voorHerstel = new Set(c.clusters || []);
    herstelRoutine();
    for (const k of c.clusters || []) if (!voorHerstel.has(k)) { clusters.push(k); herzien.add(k); }
    const nieuw = new Set(clusters.filter((k) => heeftBlokkade(st, k) && !eerder.has(k) && (nieuwGeblokkeerd || herzien.has(k))));
    if (nieuw.size) await haalRonde(clusters, 40, nieuw);
  }
  c.broncontroleVooraf = !!env.FETCHER;

  for (const k of todo) {
    const l = normLink(k.c[0].href);
    if (!bronGeblokkeerd(st, k.c[0].href) && l in st.art && st.art[l].join(" ").length >= 300) artVooraf.set(l, kortBronTekstAf(st.art[l], 1500));
  }
}

export async function samenvattingen(c: RunCtx) {
    const { U, env, now, st, tel } = c;
    c.artVooraf ||= new Map<string, string>();
    migreerBronnen(st);
    zoekAlternatieven(st, c.clusters, c.cands || []);
    // ---- samenvattingen: eerst per link, daarna per titel en rubriek
    // Ook een gecachete som wordt gecontroleerd (#476): een slechte telt als afwezig (en wordt binnen de normale caps opnieuw gemaakt), slechte punten vallen weg.
    const bronTekstVan = (k: Cluster) => {
      if (heeftBlokkade(st, k)) return feitenBronnen(st, k).map((b) => (b.t || "") + " " + tekstVan(st, b)).join(" ");
      const l = normLink(k.c[0].href);
      const art = st.art?.[l]?.join(" ") || c.artVooraf.get(l) || "";
      return [k.c.slice(0, 4).map((b) => (b.t || "") + " " + (b.s || "")).join(" "), art].filter(Boolean).join(" ");
    };
    const zuiver = (som: (Sum & { at: number }) | null | undefined, bron?: string) => som && !isWeigering(som) ? zuiverSom(som, bron) : null;
    st.somAfgekeurd ||= {};
    const opgegeven = (k: Cluster) => !!st.somAfgekeurd![k.key];
    c.opgegeven = opgegeven;
    const ruweSumOf = (k: Cluster) => {
      let eerste: (Sum & { at: number }) | null = null;
      const kandidaten: (Sum & { at: number })[] = [];
      for (const b of alleBronnen(k)) { const id = st.links[normLink(b.href)]; if (id && st.sums[id]) kandidaten.push(st.sums[id]); }
      const viaHash = vindClusterSum(st.hashes!, st.sums, k.c[0].t, k.cat, now);
      if (viaHash) kandidaten.push(viaHash);
      for (const s of kandidaten) {
        eerste ||= s;
        if (geldigeHerkomst(st, k, s)) return s;
      }
      // Oude, niet-gecontroleerde samenvatting: niet hergebruiken.
      return heeftBlokkade(st, k) ? null : eerste;
    };
    const sumOf = (k: Cluster) => {
      const s = ruweSumOf(k);
      return s && geldigeHerkomst(st, k, s) ? zuiver(s, bronTekstVan(k)) : null;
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
    // Na het ophalen: alleen toegestane invoer beoordelen.
    // Na de voorcontrole gaat geen ongecontroleerde bron naar de AI.
    const gecontroleerd = (b: Cand) => !c.broncontroleVooraf || !controleerbaar(b) || normLink(b.href) in (st.art || {});
    const invoerMetArt = (k: Cluster) => k.c.slice(0, 4).filter((b) => !bronGeblokkeerd(st, b.href) && gecontroleerd(b)).map((b) => {
      const l = normLink(b.href);
      const art = st.art?.[l];
      const vooraf = c.artVooraf.get(l);
      return art?.length ? { ...b, artikel: art } : vooraf ? { ...b, artikel: [vooraf] } : b;
    });
    const gecontroleerdeFeiten = (k: Cluster) => {
      const fs = feitenBronnen(st, k);
      const ok = fs.filter(gecontroleerd);
      if (ok.length || !fs.length) return ok;
      return toegestaneBronnen(st, k).filter((b) => gecontroleerd(b) && bruikbareInvoer([{ t: b.t, s: tekstVan(st, b) }])).slice(0, 3);
    };
    const todoAI = todo.filter((k) => heeftBlokkade(st, k) ? gecontroleerdeFeiten(k).length > 0 : bruikbareInvoer(invoerMetArt(k)));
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
    const gebruikteBronnen = new Map<string, string[]>();
    const toIn = (k: Cluster, id: number): In => {
      if (heeftBlokkade(st, k)) {
        const cs = gecontroleerdeFeiten(k);
        gebruikteBronnen.set(k.key, cs.map((b) => normLink(b.href)));
        const per = Math.floor(1500 / Math.max(1, cs.length));
        return { id, cat: k.cat, bronnen: [...new Set(cs.map((b) => b.site))], titels: [...new Set(cs.map((b) => b.t))].slice(0, 3), tekst: cs.map((b) => invoerBijKop(tekstVan(st, b), b.href).slice(0, per)).join(" // ") };
      }
      const cs = k.c.slice(0, 4).filter(gecontroleerd);
      gebruikteBronnen.set(k.key, cs.map((b) => normLink(b.href)));
      const basis = cs.map((c) => invoerBijKop(c.s, c.href)).join(" // ");
      const eerste = k.c[0];
      const artikel = eerste && gecontroleerd(eerste) && /(?:^|\.)(androidplanet|iculture)\.nl$/i.test(normLink(eerste.href).split("/")[0])
        ? c.artVooraf.get(normLink(eerste.href)) || "" : "";
      const tekst = basis.trim().length < 150 && artikel
        ? (artikel + (basis.trim() ? " // " + basis.trim() : "")).slice(0, 1500)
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
        const res = await summarize(env.AI, modelNu(), g.map((k, i) => toIn(k, i + 1)), usage, afgekeurd);
        g.forEach((k, i) => {
          if (afgekeurd.has(i + 1)) { st.somAfgekeurd![k.key] = now; return; } // geen som bewaren; volgende runs niet opnieuw proberen
          const s = res.get(i + 1);
          if (!s) return;
          if (isWeigering(s)) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          st.sums[id] = { ...s, at: now, feiten: gebruikteBronnen.get(k.key) || [] };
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
    const { geweigerd, sumOf, st } = c;
    // ---- items opbouwen: gecontroleerde samenvattingen of een neutrale verwijzing naar de uitgever.
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    c.firstSentence = firstSentence;
    const shown = c.clusters.filter((k) => {
      const s = !geweigerd.has(k.key) ? sumOf(k) : null;
      if (s && c.broncontroleVooraf) {
        const bronnen: { href: string }[] = Array.isArray(s.feiten)
          ? s.feiten.map((l) => alleBronnen(k).find((b) => normLink(b.href) === l) || { href: "https://" + l })
          : k.c.slice(0, 4);
        // Nog niet gecontroleerd: wacht op een volgende run, publiceer geen ongecontroleerde samenvatting.
        if (bronnen.some((b) => !bronGeblokkeerd(st, b.href) && controleerbaar(b as Cand) && !(normLink(b.href) in (st.art || {})))) return false;
      }
      return !!s || heeftBlokkade(st, k);
    });
    c.shown = shown;
}
