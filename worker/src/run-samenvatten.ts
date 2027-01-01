import { officieleUrl } from "../../src/aparte-kaart";
import { officieelDocument } from "../../src/officieel-document";
import { openBron } from "../../src/open-bronnen";
import { openArtikelUrl, openNieuwswaardig, pasOpenToe } from "./open-regels";
import { haalOpenArtikelen, ontdubbelOpen, openBinnenDagmaximum, registreerOpenDag } from "./open-run";
import { alleenTekst, primairVan } from "../../src/primaire-bronnen";
import { aparteKaart } from "../../src/aparte-kaart";
import { anonimiseer, heeftNieuwswaarde, pasRegelsToe, regelVoor, zonderSchuld } from "./primair-regels";
import { bronVanCluster, dagLijst, haalPrimaireArtikelen, namenVanCluster, registreerDag } from "./primair-run";
import { MODEL_KLEIN } from "../../src/modellen";
import type { RunCtx } from "./run-ctx";
import { jinaHostToegestaan } from "./jina-hosts";
import { magPubliceren, verwijderdeBron, verwijderdeBronNaam } from "../../src/publicatie";
import { isPromotie } from "./puzzel";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";
import { llmTimeoutMs } from "../../src/llm-aanroep";
import { invoerBijKop, verzamelUrl } from "../../src/puntenrelevantie";
import { ams } from "../../src/tijd";
import { summarizeMetVerificatie, telAanroepFout, type In, type Sum, type Usage } from "./ai";
import { bronTekstKern, isGeverifieerd, tekstHash, verificatieMerk, type BronVersie } from "./verificatie";
import { artikelTekstCache, verversArtikels } from "./artikel-verversen";
import { aiFout, quotaSleutel } from "./budget";
import { BATCH, bijwerkGezien, bundelBeslis } from "./bundel";
import { cluster, eenPerUitgever, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { clusterHash, vindClusterSum } from "./clusterhash";
import { kortBronTekstAf } from "./artikel";
import { uitgebreideInvoer } from "./samenvat-invoer";
import { schoneFeedTekst } from "./parse";
import { kiesVoorAI } from "./index";
import { kopieStand, MAX_EXTERNE_VERZOEKEN_PER_RUN, somStand, type LlmState } from "./llm";
import { OPENROUTER_TELLER, openRouterOpslag } from "./opslag";
import { budgetTier, kiesModel, logLlmFout } from "./llmfout";
import { type Res } from "./ophalen";
import { runPlafonds, runsOver } from "./runslot";
import { herindeelShow, nietAlsNieuws, showCat } from "./showcat";
import { zuiverSom } from "./somcheck";
import { herindeelSport, sportCatItem } from "./sportcat";
import { BEKENDMAKING_HINTS, NEWS_CATS, NIET_ALS_NIEUWS } from "./state";
import { AFKEUR_WACHT_MS, magHerkansen, wachtrijClusters, type WachtrijBericht } from "./samenvat-wachtrij";
import { externeUrl } from "./url";
import { bruikbareInvoer, isWeigering } from "./weigering";

export async function kandidaten(c: RunCtx) {
    const { R, srcFeeds } = c;
    // ---- nieuws-kandidaten
    const cands: Cand[] = [];
    c.cands = cands;
    const officieel: Cand[] = [];
    const seenL = new Set<string>();
    const buitenL = new Set<string>();
    c.buitenL = buitenL; // links uit buitenlandfeeds, ook als een algemene feed ze eerder bracht
    for (const f of srcFeeds) {
      // Politiek: ook Instagram/YouTube-posts van partijen zijn 'nieuws' (eigen rubriek); andere social-bronnen niet.
      if (!NEWS_CATS.includes(f.g) || NIET_ALS_NIEUWS.has(f.s.id)) continue;
      for (const u of f.urls) {
        if (nietAlsNieuws(f.g, f.s.info || "", u)) continue; // per feed-URL: RTL Boulevard-site telt, de YouTube-feed niet
        if (/known_exploited|\.json($|\?)/.test(u)) continue;
        const feedBron = primairVan(u);
        for (const e of [...(R.get(u)?.entries || [])].sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, f.s.feeds.find((feed: any) => feed.url === u)?.max)) {
          if (!e.t || !e.l) continue;
          if (isPromotie(e.t, e.l, e.s)) continue; // ook gecachete of via andere ophaalpaden binnengekomen promotie
          if (f.s.id === "officielebekendmakingen" && !BEKENDMAKING_HINTS.test(e.t + " " + e.s)) continue;
          if (officieleUrl(u) || officieleUrl(e.l)) {
            const p = primairVan(e.l), document = officieelDocument(e.l);
            if (!officieleUrl(u) || !p || p.id !== feedBron?.id || !document || seenL.has(document)) continue;
            const kamerData = u.startsWith("https://gegevensmagazijn.tweedekamer.nl/OData/v4/");
            if (!!p.partij !== kamerData || !heeftNieuwswaarde(e.t, e.s)) continue;
            seenL.add(document);
            officieel.push({ cat: "nl", site: p.naam, href: e.l, t: e.t, s: e.s, d: e.d! });
            continue;
          }
          const k = normLink(e.l);
          if (openBron(u)) {
            const l = openArtikelUrl(u, e.l);
            if (!l || !openNieuwswaardig(e.t, e.s, l) || seenL.has(k)) continue;
            seenL.add(k);
            cands.push({ cat: f.g, site: f.s.naam, href: l, t: e.t, s: e.s, d: e.d! });
            continue;
          }
          if (primairVan(u)) {
            // Alleen artikelen op het eigen domein van de goedgekeurde bron.
            if (primairVan(e.l)?.id !== primairVan(u)!.id) continue;
            if (!heeftNieuwswaarde(e.t, [e.s, ...(e.volledig || [])].join(" "))) continue;
          }
          // Oude caches mogen de verwijderde bron niet opnieuw publiceren.
          if (verwijderdeBron(u) || verwijderdeBron(e.l)) continue;
          if (/buitenland/i.test(u)) buitenL.add(k);
          if (seenL.has(k)) continue;
          seenL.add(k);
          if (alleenTekst(e.l)) cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, ...(e.volledig ? { volledig: e.volledig } : {}), feed: u });
          else cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, img: e.img, ...(e.feedTekst ? { feedTekst: e.feedTekst } : {}) });
        }
      }
    }
    // Actuele RSS-invoer gaat voor. Verdwenen bronnen doen mee aan dezelfde clustering en bronregels.
    const bewaard = new Map<string, WachtrijBericht>();
    const voegBewaardToe = (bericht: WachtrijBericht) => {
      for (const b of bericht.bronnen) {
        if (!externeUrl(b.href) || verwijderdeBronNaam(b.site, b.href) || isPromotie(b.t, b.href, b.s)) continue;
        const l = normLink(b.href);
        bewaard.set(l, bericht);
        if (seenL.has(l)) continue;
        if (b.buitenFeed) buitenL.add(l);
        seenL.add(l);
        cands.push(b);
      }
    };
    for (const bericht of Object.values(c.st?.samenvatWachtrij || {})) voegBewaardToe(bericht);
    if (c.linkkaarten?.kaarten.length) {
      for (const k of wachtrijClusters(c.linkkaarten, c.st).keys()) voegBewaardToe({ sleutel: k.key, bronnen: k.c, wachtend: true });
    }
    c.officieleClusters = cluster(officieel);
    c.clusters = cluster(cands);
    ontdubbelOpen(c);
    c.bewaardeBerichten = new Map();
    // Een politieke post over hetzelfde verhaal hoort bij dat nieuwsbericht (rubriek van het nieuws, partij als extra bron)
    for (const k of c.clusters) {
      const vorig = bewaard.get(k.key) || k.c.map((b) => bewaard.get(normLink(b.href))).find(Boolean);
      if (vorig) {
        c.bewaardeBerichten.set(k, vorig);
        if (k.c.some((b) => normLink(b.href) === vorig.sleutel)) k.key = vorig.sleutel;
      }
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
    }) && magPubliceren(i) && i.geverifieerd === true && !i.alleenLink) : [];
    // Oude statische kaarten van deze bronnen niet gebruiken: de Worker past de actuele bronregels toe.
    for (let i = statItems.length - 1; i >= 0; i--) if (aparteKaart(statItems[i])) statItems.splice(i, 1);
    c.statItems = statItems;
    for (const i of statItems) {
      i.cat = sportCatItem(i) || i.cat;
      i.cat = corrigeerRubriek(i).cat;
      i.cat = showCat({ cat: i.cat, items: (i.bronnen || []).map((b: any) => ({ href: b.href || "" })), kop: `${i.kop || ""} ${i.ai || ""}` }) || i.cat;
    }
    const statLinks = new Set(statItems.flatMap((i: any) => (i.bronnen || []).map((b: any) => normLink(b.href || ""))));
    const statTok = statItems.map((i: any) => toks(`${i.kop} ${i.ai}`));
    const covered = (k: Cluster) => !alleenTekst(k.c[0]?.href) && (k.c.some((c) => statLinks.has(normLink(c.href))) || statTok.some((t) => { const { n, j } = sim(k.tok, t); return n >= 4 && j >= 0.25; }));
    const nCovered = c.clusters.filter(covered).length;
    c.nCovered = nCovered;
    // Routineartikelen blijven onder toezicht: bronwijzigingen moeten opnieuw worden samengevat.
    c.routineClusters = [];
    for (const k of c.clusters) {
      if (!covered(k)) continue;
      const eigen = new Set(k.c.map((b) => normLink(b.href)));
      let matches = statItems.filter((i: any) => (i.bronnen || []).some((b: any) => eigen.has(normLink(b.href || ""))));
      if (!matches.length) {
        const n = statTok.findIndex((t: Set<string>) => { const x = sim(k.tok, t); return x.n >= 4 && x.j >= 0.25; });
        if (n >= 0) matches = [statItems[n]];
      }
      c.routineClusters.push({ k, items: matches });
    }
    // Ook routineartikelen die niet meer in de feeds staan, kunnen in de artikeltekst veranderen.
    const gekoppeld = new Set(c.routineClusters.flatMap((r) => r.items));
    for (const i of statItems) {
      if (gekoppeld.has(i)) continue;
      const bronnen = (i.bronnen || []).filter((b: any) => b && typeof b.href === "string" && b.href);
      if (!bronnen.length) continue;
      const d = typeof i.t === "number" ? i.t : Date.parse(stat.gegenereerd);
      const cs: Cand[] = bronnen.slice(0, 4).map((b: any) => ({
        cat: i.cat, site: b.site || "", href: b.href,
        t: typeof b.ft === "string" ? b.ft : "", s: typeof b.fd === "string" ? b.fd : "", d,
      }));
      const k: Cluster = { key: normLink(cs[0].href), cat: i.cat, c: cs, tok: new Set(), tokS: new Set(), leden: [] };
      c.routineClusters.push({ k, items: [i], zonderFeed: true });
    }
    c.clusters = c.clusters.filter((k) => !covered(k));
}

const rssKern = (b: Cand) => bronTekstKern(b.t + "\n" + (b.s || ""));
// Volg zowel de bestaande AI-bronnen als de zes bronnen die op de kaart kunnen staan.
export const rssBronnen = (k: Cluster) => [...new Set([...k.c.slice(0, 4), ...eenPerUitgever(k.c).slice(0, 6)])];

function rssGewijzigd(b: Cand, vorige?: BronVersie["rss"]): boolean {
  const oud = vorige?.[tekstHash(normLink(b.href))];
  return oud !== undefined && oud !== rssKern(b);
}

/** Jina-artikeltekst vooraf ophalen voor todo-clusters zonder RSS-tekst (#2512).
 *  Resultaat in c.artVooraf (href → tekst) en gedeeld via st.art met de leesVerder-fase.
 *  Max 20 per run (Jina gratis: 20/min); alleen hosts in worker/src/jina-hosts.ts; niet herhalen (st.artJ).
 */
function bronVersieVan(c: RunCtx, k: Cluster): BronVersie {
  const rss: BronVersie["rss"] = {}, art: Record<string, string> = {};
  rssBronnen(k).forEach((b, idx) => {
    const l = normLink(b.href), id = tekstHash(l);
    rss[id] = rssKern(b);
    if (idx < 3 && !verzamelUrl(b.href)) {
      const a = artikelTekstCache(c.st, l) || c.artVooraf?.get(l) || "";
      if (a) art[id] = bronTekstKern(a);
    }
  });
  return { rss, art };
}

function vergelijkBron(oud: BronVersie, nieuw: BronVersie): { rss: boolean; art: string[] } {
  return {
    rss: Object.entries(nieuw.rss).some(([id, h]) => id in oud.rss && oud.rss[id] !== h),
    art: Object.entries(nieuw.art).filter(([id, h]) => id in oud.art && oud.art[id] !== h).map(([id]) => id),
  };
}

/** Nieuwe bronnen en voor het eerst opgehaalde artikelteksten worden het uitgangspunt; ontbrekende cache wist geen eerdere vingerafdruk. */
function vulBronAan(oud: BronVersie, nieuw: BronVersie): void {
  for (const [id, h] of Object.entries(nieuw.rss)) if (!(id in oud.rss)) oud.rss[id] = h;
  for (const [id, h] of Object.entries(nieuw.art)) if (!(id in oud.art)) oud.art[id] = h;
}

function routineSleutel(c: RunCtx, i: any): string {
  return tekstHash(JSON.stringify([c.stat?.gegenereerd || c.A?.iso, i.kop, i.ai, i.samenvatting, (i.bronnen || []).map((b: any) => normLink(b?.href || ""))]));
}

function routineVersie(c: RunCtx, r: NonNullable<RunCtx["routineClusters"]>[number]): BronVersie {
  const v = bronVersieVan(c, r.k);
  if (r.zonderFeed) v.rss = {};
  return v;
}

function kloonVersie(v: BronVersie): BronVersie {
  return { rss: { ...v.rss }, art: { ...v.art } };
}

/** Leg de eerste bekende bronversie van elk routineartikel vast. */
function bereidRoutineVoor(c: RunCtx) {
  const st = c.st;
  if (!st || !c.routineClusters?.length) return;
  st.routineBron ||= {};
  for (const [id, r] of Object.entries(st.routineBron)) if (r.dag !== c.A.iso) delete st.routineBron[id];
  for (const rc of c.routineClusters) {
    for (const i of rc.items) {
      const id = routineSleutel(c, i);
      let r = st.routineBron[id];
      if (!r) {
        const basis: BronVersie = { rss: {}, art: {} };
        // Een eerdere Worker-versie van dezelfde samenvatting kent de bron van vóór deze run.
        for (const b of i.bronnen || []) {
          const sid = st.links?.[normLink(b?.href || "")];
          const vorige = sid ? st.sums?.[sid] : null;
          if (vorige && isGeverifieerd(vorige) && vorige.bronVersie && vorige.kop === i.kop && vorige.ai === i.ai) {
            vulBronAan(basis, kloonVersie(vorige.bronVersie));
            break;
          }
        }
        for (const b of i.bronnen || []) {
          if (!b || typeof b.href !== "string") continue;
          const bid = tekstHash(normLink(b.href));
          if (!(bid in basis.rss) && typeof b.ft === "string" && b.ft && b.ft.length < 200 && typeof b.fd === "string" && b.fd.length < 300) {
            basis.rss[bid] = bronTekstKern(b.ft + "\n" + b.fd);
          }
        }
        r = st.routineBron[id] = { dag: c.A.iso, bronVersie: basis };
      }
    }
  }
}

/** Gewijzigde routineartikelen gaan door dezelfde samenvattings-, controle- en terugvalroute als andere artikelen. */
function neemGewijzigdeRoutineOver(c: RunCtx) {
  const st = c.st;
  if (!st || !c.routineClusters?.length) return;
  st.routineBron ||= {};
  c.routineOvergenomen ||= new Map();
  for (const i of [...(c.statItems || [])]) {
    const id = routineSleutel(c, i);
    const r = st.routineBron[id];
    if (!r) continue;
    const groep = c.routineClusters.filter((rc) => rc.items.includes(i));
    if (!groep.length) continue;
    let gekozen: (typeof groep)[number] | undefined;
    for (const rc of groep) {
      const v = vergelijkBron(r.bronVersie, routineVersie(c, rc));
      if (v.rss || v.art.length) {
        if (!r.gewijzigd) {
          const k = rc.k;
          const oud: Sum & { at: number } = {
            kop: i.kop || "", ai: i.ai || "", samenvatting: i.samenvatting || "",
            punten: Array.isArray(i.punten) ? [...i.punten] : [],
            at: c.now, bronVersie: kloonVersie(r.bronVersie),
          };
          oud.geverifieerd = verificatieMerk(oud);
          st.sums[k.key] = oud;
          for (const b of k.c) st.links[normLink(b.href)] = k.key;
          delete st.somAfgekeurd?.[k.key];
          delete st.somAfgekeurdBron?.[k.key];
          c.geweigerd?.delete(k.key);
          r.gewijzigd = true;
          r.cluster = k.key;
          if (st.diep) for (const b of [...(i.bronnen || []), ...k.c]) if (b?.href) delete st.diep[normLink(b.href)];
        }
        if (!gekozen) gekozen = rc;
      }
    }
    if (!r.gewijzigd) continue;
    gekozen = groep.find((rc) => rc.k.key === r.cluster) || gekozen || groep[0];
    const k = gekozen.k;
    if (!c.clusters.includes(k)) {
      c.clusters.push(k);
      c.nCovered = Math.max(0, (c.nCovered || 0) - 1);
    }
    const lijst = c.routineOvergenomen.get(k.key) || [];
    if (!lijst.includes(i)) lijst.push(i);
    c.routineOvergenomen.set(k.key, lijst);
    // De oude routineversie niet meer gebruiken in dag- en taboverzichten.
    c.statItems.splice(c.statItems.indexOf(i), 1);
    if (c.artVooraf) {
      const l = normLink(k.c[0].href), a = artikelTekstCache(st, l);
      if (a.length >= 300) c.artVooraf.set(l, kortBronTekstAf([a], 1500));
    }
    // Zorg dat de Worker-cache van dit cluster gevonden wordt, ook als het cluster anders is samengesteld.
    if (r.cluster && r.cluster !== k.key && st.sums[r.cluster] && !k.c.some((b) => st.links[normLink(b.href)] && st.sums[st.links[normLink(b.href)]])) {
      for (const b of k.c) st.links[normLink(b.href)] = r.cluster;
    }
  }
}

/** Nieuwe bronnen en voor het eerst opgehaalde artikelteksten worden het uitgangspunt voor ongewijzigde routineartikelen. */
export function vulRoutineBronAan(c: RunCtx) {
  const st = c.st;
  if (!st?.routineBron || !c.routineClusters) return;
  for (const rc of c.routineClusters) {
    const huidig = routineVersie(c, rc);
    for (const i of rc.items) {
      const r = st.routineBron[routineSleutel(c, i)];
      if (r && !r.gewijzigd) vulBronAan(r.bronVersie, huidig);
    }
  }
}

export async function voorafArtikels(c: RunCtx) {
  await nieuweArtikels(c);
  await verversArtikels(c);
  neemGewijzigdeRoutineOver(c);
  vulRoutineBronAan(c);
  if (c.herberekenTodo) c.herberekenTodo();
  if (c.herberekenTodo) for (const k of c.todo) {
    const l = normLink(k.c[0].href);
    const a = c.st.art?.[l];
    if (Array.isArray(a)) {
      const schoon = a.filter((x) => typeof x === "string" && x.trim().length > 0);
      if (schoon.join(" ").length >= 300) c.artVooraf.set(l, kortBronTekstAf(schoon, 1500));
    }
  }
}

async function nieuweArtikels(c: RunCtx) {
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
  await haalOpenArtikelen(c);
  await haalPrimaireArtikelen(c);
  // Clusters die Jina-tekst nodig hebben: korte of lege RSS-tekst, Jina-host, nog niet geprobeerd
  const teHalen = c.todo
    .filter((k) => {
      const url = k.c[0].href, s = k.c[0].s || "";
      if ((openBron(url) || alleenTekst(url))) return false;
      if (s.length >= 150) return false;
      const l = normLink(url);
      if (l in st.art! && st.art![l].join(" ").length >= 300) return false;
      return jinaHostToegestaan(url) && !st.artJ![l];
    })
    .slice(0, 20);
  // Vul artVooraf vanuit bestaande cache (vorige runs)
  for (const k of c.todo) {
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
      (st.artAt ||= {})[l] = c.now;
      const al: string[] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
      if (al.join(" ").length >= 300) { st.art![l] = al; artVooraf.set(l, kortBronTekstAf(al, 1500)); }
    }
  } catch (e: any) { console.error("vooraf-artikels: Jina-fetch mislukt:", String(e?.message || e).slice(0, 80)); }
  finally { clearTimeout(timer); }
}

export async function samenvattingen(c: RunCtx) {
    const { U, env, now, st, tel } = c;
    c.artVooraf ||= new Map<string, string>();
    bereidRoutineVoor(c);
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
    st.somAfgekeurdBron ||= {};
    if (st.herzien) {
      // De oudste bron bepaalt de clustersleutel. Volg een gedeelde bron als die sleutel verschuift.
      const perBron = new Map<string, Cluster>();
      const perSleutel = new Map(c.clusters.map((k) => [k.key, k]));
      for (const k of c.clusters) for (const b of k.c) perBron.set(tekstHash(normLink(b.href)), k);
      for (const [oud, wacht] of Object.entries(st.herzien)) {
        if (perSleutel.has(oud)) continue;
        const k = perBron.get(tekstHash(oud)) || Object.keys(wacht.bronVersie.rss).map((id) => perBron.get(id)).find(Boolean);
        if (!k) continue;
        const bestaand = st.herzien[k.key];
        if (bestaand) {
          bestaand.sinds = Math.min(bestaand.sinds, wacht.sinds);
          vulBronAan(bestaand.bronVersie, wacht.bronVersie);
        } else st.herzien[k.key] = wacht;
        delete st.herzien[oud];
        if ((st.somAfgekeurd[oud] || 0) > (st.somAfgekeurd[k.key] || 0)) {
          st.somAfgekeurd[k.key] = st.somAfgekeurd[oud];
          const afgekeurdeVersie = st.somAfgekeurdBron[oud];
          if (afgekeurdeVersie) st.somAfgekeurdBron[k.key] = afgekeurdeVersie;
          else delete st.somAfgekeurdBron[k.key];
        }
        if (st.somHerkansd?.[oud]) st.somHerkansd[k.key] = true;
        delete st.somHerkansd?.[oud];
        delete st.somAfgekeurd[oud];
        delete st.somAfgekeurdBron[oud];
      }
    }
    const opgegeven = (k: Cluster) => {
      const at = st.somAfgekeurd![k.key];
      if (!at) return false;
      if (now - at >= AFKEUR_WACHT_MS) {
        delete st.somAfgekeurd![k.key];
        delete st.somAfgekeurdBron![k.key];
        delete st.somHerkansd?.[k.key];
        return false;
      }
      const vorige = st.somAfgekeurdBron![k.key];
      if (vorige && !c.nacht) {
        const v = vergelijkBron(vorige, bronVersieVan(c, k));
        if (v.rss || v.art.length) {
          delete st.somAfgekeurd![k.key];
          delete st.somAfgekeurdBron![k.key];
          return false;
        }
      }
      return true;
    };
    c.opgegeven = opgegeven;
    c.magHerkansen = (k) => magHerkansen(st, k.key, stondInWachtrij(c, k), now);
    const ruweSumOf = (k: Cluster) => {
      const eerste = k.c[0];
      if (eerste && alleenTekst(eerste.href)) {
        const id = st.links[normLink(eerste.href)];
        const s = id ? st.sums[id] : undefined;
        if (!s) return null;
        if (!s.bronVersie) return null;
        return s;
      }
      for (const c of k.c) { const id = st.links[normLink(c.href)]; if (id && st.sums[id]) return st.sums[id]; }
      return vindClusterSum(st.hashes!, st.sums, k.c[0].t, k.cat, now);
    };
    c.controleUitval = new Set<string>();
    c.herzienClusters = new Set<string>();
    c.artikelGewijzigd = new Set<string>();
    const sumOf = (k: Cluster) => {
      const s = ruweSumOf(k);
      // Caches van vóór de verplichte AI-feitencontrole nooit publiceren.
      const geldig = s && isGeverifieerd(s) && s.bronVersie;
      const wacht = st.herzien?.[k.key];
      const basis = wacht?.bronVersie || geldig;
      if (!basis) return null;
      const versie = bronVersieVan(c, k);
      const v = vergelijkBron(basis, versie);
      if (wacht || !geldig || v.rss || v.art.length) {
        (st.herzien ||= {})[k.key] ||= { sinds: st.aiGezien?.[k.key] ?? now, bronVersie: basis };
        c.herzienClusters!.add(k.key);
        if (v.art.length) c.artikelGewijzigd!.add(k.key);
        return null;
      }
      if (!s) return null;
      vulBronAan(geldig, versie);
      const bt = bronTekstVan(k);
      // Nieuwe samenvattingen met extra invoer blijven controleerbaar als het feeditem verdwijnt.
      const schoon = zuiver(s, bt) || (s.extraInvoer ? zuiver(s, bt + " " + s.extraInvoer) : null);
      if (k.c[0] && alleenTekst(k.c[0].href)) {
        const eerste = k.c[0], p = primairVan(eerste.href);
        if (!schoon || s.geenNieuws || !p) return null;
        const artikel = st.art?.[normLink(eerste.href)] || [];
        const vast = pasRegelsToe(schoon, eerste.href, bronVanCluster(c, k), artikel, eerste.t);
        // De tekst mag na verificatie niet meer veranderen.
        if (!vast || !isGeverifieerd(vast)) return null;
        const lijst = dagLijst(c, p.id), l = normLink(eerste.href);
        if (!lijst.includes(l)) {
          if (lijst.length >= p.dagMax) return null;
          lijst.push(l);
        }
        return vast;
      }
      if (!openBron(k.c[0]?.href)) return schoon;
      const eerste = k.c[0], l = normLink(eerste.href);
      if (!schoon || s.geenNieuws || s.feiten?.length !== 1 || s.feiten[0] !== l) return null;
      const vast = pasOpenToe(schoon, eerste.href, st.art?.[l] || [], eerste.t);
      // De tekst mag na verificatie niet meer veranderen.
      if (!vast || !isGeverifieerd(vast) || !registreerOpenDag(c, k)) return null;
      return vast;
    };
    c.sumOf = sumOf;
    // Afgekeurde gecachete som die deze run niet opnieuw gemaakt wordt: niet verdwijnen maar extractief tonen
    const slechtGecachet = (k: Cluster) => !openBron(k.c[0]?.href) && !alleenTekst(k.c[0]?.href) && !sumOf(k) && !!ruweSumOf(k);
    c.slechtGecachet = slechtGecachet;
    // Keten-stand = Worker-stand + wat /samenvatting vandaag al via Groq gebruikte (KV groq-chat:<UTC-dag>), zodat de dagslimiet per model over beide telt.
    const groqChatKey = `groq-chat:${U}`;
    c.groqChatKey = groqChatKey;
    const groqChat = ((await env.NIEUWS.get(groqChatKey, "json").catch(() => { console.error("samenvatten: KV Groq-teller lezen mislukt"); return null; })) as LlmState | null) || {};
    const ketenStand = somStand(st.llm!, groqChat, U), ketenVoor = kopieStand(ketenStand);
    c.ketenStand = ketenStand;
    c.ketenVoor = ketenVoor;
    const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llmTimeoutMs: llmTimeoutMs(env.LLM_TIMEOUT_MS), llm: { sleutel: env.GROQ_API_KEY, openrouterSleutel: env.OPENROUTER_API_KEY, zaiSleutel: env.ZAI_API_KEY, mistralSleutel: env.MISTRAL_API_KEY, mistralMaandTokens: env.MISTRAL_MAAND_TOKENS, mistralTussenpoos: env.MISTRAL_TUSSENPOOS_MS, state: ketenStand,
      openrouterOpslag: env.OPENROUTER_API_KEY ? openRouterOpslag(c.opslag, st.llm![OPENROUTER_TELLER]) : undefined,
      wacht: env.OPENROUTER_API_KEY || env.ZAI_API_KEY ? { totaal: 0, verzoekenOver: MAX_EXTERNE_VERZOEKEN_PER_RUN } : undefined } };
    c.usage = usage;
    c.llmKlaar = null;
    c.runner.llmBewaar = async () => { await c.runner.bewaarLlmDo(tel, ketenVoor, ketenStand, c.llmKlaar); };
    // Alleen-politiek (losse partijposts) nooit door de AI: die tonen we zoals de partij ze schrijft.
    const geweigerd = new Set(c.clusters.filter((k) => {
      if (openBron(k.c[0]?.href) || alleenTekst(k.c[0]?.href)) {
        const id = st.links[normLink(k.c[0].href)], s = id ? st.sums[id] : undefined;
        return !!s && (!!s.geenNieuws || isWeigering(s));
      }
      const s = ruweSumOf(k); return s && isWeigering(s);
    }).map((k) => k.key));
    c.geweigerd = geweigerd;
    // bruikbareInvoer-check verschoven naar budget() zodat lege-RSS-clusters eerst Jina-tekst kunnen ophalen (#2512)
    const todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && (!opgegeven(k) || c.magHerkansen?.(k)));
    c.todo = todo;
    c.herberekenTodo = () => {
      c.todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && (!opgegeven(k) || c.magHerkansen?.(k)));
    };
    if (c.routineClusters?.length) {
      neemGewijzigdeRoutineOver(c);
      vulRoutineBronAan(c);
      c.herberekenTodo();
    }
    c.wachtendeCache = (k: Cluster) => {
      const s = ruweSumOf(k);
      if (st.herzien?.[k.key]) return true;
      return !!s && !isWeigering(s) && (!isGeverifieerd(s) || !s.bronVersie) && !sumOf(k);
    };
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
    const rssInvoer = (k: Cluster) => {
      if (c.nacht) return k.c;
      const vorige = st.herzien?.[k.key]?.bronVersie.rss;
      return vorige ? rssBronnen(k).filter((b, idx) => idx < 4 || rssGewijzigd(b, vorige)) : k.c.slice(0, 4);
    };
    const rssLeidend = (k: Cluster, bronnen: Cand[]) => c.herzienClusters?.has(k.key) && (
      bruikbareInvoer(bronnen) || bronnen.some((b) =>
        b.s?.trim() && rssGewijzigd(b, st.herzien?.[k.key]?.bronVersie.rss))
    );
    const invoerMetArt = (k: Cluster) => {
      const bronnen = rssInvoer(k);
      const [b, ...rest] = bronnen;
      if (rssLeidend(k, bronnen) && !c.artikelGewijzigd?.has(k.key) && !alleenTekst(b.href)) return bronnen;
      const l = normLink(b.href);
      const art = st.art?.[l];
      const vooraf = c.artVooraf.get(l);
      return art?.length ? [{ ...b, artikel: art }, ...rest] : vooraf ? [{ ...b, artikel: [vooraf] }, ...rest] : bronnen;
    };
    const todoAI = openBinnenDagmaximum(c, todo.filter((k) => {
      if ((c.bewaardeBerichten?.get(k)?.storing?.overgeslagenTot ?? -1) >= st.runs) return false;
      if (openBron(k.c[0]?.href)) {
        const art = st.art?.[normLink(k.c[0].href)] || [];
        return art.length > 0 && bruikbareInvoer([{ t: k.c[0].t, s: "", artikel: art }]);
      }
      return bruikbareInvoer(invoerMetArt(k));
    }));
    const capN = tier0 === 1 ? CAP : tier0 === 2 ? Math.min(CAP, 15) : tier0 === 3 ? Math.min(CAP, 8) : 0;
    // Een kaart waarvan de bron wijzigde staat zonder tekst tot er een nieuwe som is. Die gaat voor, langst wachtend eerst,
    // anders blijft zo'n kaart met één bron uren achter nieuwere berichten hangen (#1683). Gewijzigde kaarten komen alleen
    // hier aan bod: hooguit de helft, met één plek bij CAP=1. F1/Voetbal/Auto houden één kaart per run.
    const herzienCap = capN === 1 ? 1 : Math.floor(capN / 2);
    const eenPerRun = new Set<string>();
    const herzien = todoAI.filter((k) => c.herzienClusters?.has(k.key) && (tier0 < 3 || ["nl", "haarlem"].includes(k.cat)))
      .sort((a, b) => (st.herzien?.[a.key]?.sinds ?? now) - (st.herzien?.[b.key]?.sinds ?? now))
      .filter((k) => {
        if (!["f1", "voetbal", "auto"].includes(k.cat)) return true;
        if (eenPerRun.has(k.cat)) return false;
        eenPerRun.add(k.cat);
        return true;
      })
      .slice(0, herzienCap);
    const bezet = new Set(herzien.map((k) => k.cat).filter((cat) => eenPerRun.has(cat)));
    const byCat: Record<string, Cluster[]> = {};
    const wachtend = new Set(todoAI.filter((k) => stondInWachtrij(c, k)));
    const nieuwste = (k: Cluster) => Math.max(...k.c.map((b) => b.d));
    const opVolgorde = todoAI.filter((k) => !c.herzienClusters?.has(k.key) && !bezet.has(k.cat)).sort((a, b) =>
      Number(wachtend.has(b)) - Number(wachtend.has(a))
      || (wachtend.has(a) ? nieuwste(a) - nieuwste(b) : b.c.length - a.c.length || nieuwste(b) - nieuwste(a)));
    for (const k of opVolgorde) (byCat[k.cat] ||= []).push(k);
    const pick = [...herzien, ...kiesVoorAI(byCat, tier0, capN - herzien.length)];
    const ruweCache = (k: Cluster): (Sum & { at: number }) | null => {
      for (const b of k.c) { const id = st.links[normLink(b.href)]; if (id && st.sums[id]) return st.sums[id]; }
      return vindClusterSum(st.hashes!, st.sums, k.c[0].t, k.cat, now);
    };
    const oudeCache = (k: Cluster) => {
      const s = ruweCache(k);
      return s && !isWeigering(s) && (!isGeverifieerd(s) || !s.bronVersie) ? s : null;
    };
    // Alle artikelen samen, ook oude caches, vallen onder hetzelfde maximum per run.
    const maximum = Math.max(0, capN);
    if (pick.length > maximum) pick.splice(maximum);
    const gekozen = new Set(pick.map((k) => k.key));
    const ruimte = maximum - pick.length;
    const extraOud = ruimte > 0 ? todoAI.filter((k) => !gekozen.has(k.key) && !c.herzienClusters?.has(k.key) && !bezet.has(k.cat) && !!oudeCache(k) && (tier0 < 3 || ["nl", "haarlem"].includes(k.cat))).slice(0, ruimte) : [];
    pick.push(...extraOud);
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
      const open = openBron(k.c[0]?.href);
      if (open) {
        const b = k.c[0], artikel = st.art?.[normLink(b.href)] || [];
        const tekst = [...new Set([...(b.s && !artikel.includes(b.s) ? [b.s] : []), ...artikel])].join("\n");
        return { id, cat: k.cat, bronnen: [open.naam], titels: [b.t], tekst: tekst.slice(0, open.id === "cbg" ? 8000 : 3500), url: b.href, artikel };
      }
      const cs = rssInvoer(k);
      if (alleenTekst(cs[0].href)) {
        const b = cs[0];
        const artikel = st.art?.[normLink(b.href)] || [];
        const namen = namenVanCluster(c, k);
        const r = regelVoor(b.href);
        const straf = r !== undefined && r.id === "om";
        const fix = (t: string) => straf ? zonderSchuld(anonimiseer(t, namen)) : t;
        const volledig = [...new Set([...(b.s && !artikel.includes(b.s) ? [b.s] : []), ...artikel])].join("\n");
        const max = r && (r.id === "nvwa" || r.id === "igj") ? 8000 : 3500;
        return { id, cat: k.cat, bronnen: [b.site], titels: [fix(b.t)], tekst: fix(volledig.slice(0, max)), url: b.href, artikel, origineel: bronVanCluster(c, k) };
      }
      const vorigeRss = st.herzien?.[k.key]?.bronVersie.rss;
      const rss = cs.map((b) => ({
        kop: b.t, tekst: invoerBijKop(b.s, b.href), gewijzigd: rssGewijzigd(b, vorigeRss),
      }));
      // Zet gewijzigde RSS vooraan zodat de tekenlimiet eerst de achtergrondtekst afkapt.
      if (vorigeRss) rss.sort((a, b) => Number(b.gewijzigd) - Number(a.gewijzigd));
      const basis = rss.map((b) => b.tekst).join(" // ");
      // Behoud gewijzigde koppen en teksten ook voorbij de gewone invoerlimiet (#1683).
      const gewijzigdeKoppen = rss.filter((b) => b.gewijzigd).map((b) => b.kop);
      const rssMax = c.nacht ? basis.length : Math.max(900, rss.filter((b) => b.gewijzigd).map((b) => b.tekst).join(" // ").length);
      // Ook een korte RSS-correctie kan de ongewijzigde artikelcache tegenspreken (#1683).
      const link = normLink(cs[0].href);
      const jinaT = c.artVooraf.get(link) || "";
      const herzien = c.herzienClusters?.has(k.key);
      const rssEerst = herzien || c.nacht;
      const aanvulling = herzien
        ? !rssLeidend(k, cs) && (jinaT || artikelTekstCache(st, link))
        : basis.trim().length < 150 && jinaT;
      let tekst = aanvulling
        ? (rssEerst ? [basis.trim(), aanvulling] : [aanvulling, basis.trim()]).filter(Boolean).join(" // ").slice(0, c.nacht ? Math.max(1500, basis.length) : 1500)
        : basis.slice(0, rssMax);
      const vorige = ruweCache(k);
      const oorspronkelijkeTekst = tekst;
      // Alleen volledig nieuwe samenvattingen onder 70% van het AI-budget; correcties en caches blijven zoals ze waren.
      if (!vorige && !c.artikelGewijzigd?.has(k.key) && !c.herzienClusters?.has(k.key) && tier() === 1 && !cs.some((b) => verzamelUrl(b.href))) {
        const hoofd = cs[0];
        const l = normLink(hoofd.href);
        // Tekst uit de feed zelf gaat voor; anders de al opgeslagen artikeltekst van de hoofdbron.
        const feed = hoofd.feedTekst || "";
        if (feed) tekst = uitgebreideInvoer(tekst, [feed]);
        if (tekst === oorspronkelijkeTekst && artikelTekstCache(st, l).length >= 300) {
          const al = st.art?.[l]?.filter((x) => typeof x === "string" && x.trim()).join("\n") || "";
          tekst = uitgebreideInvoer(tekst, [schoneFeedTekst(al)]);
        }
      }
      const extraGebruikt = tekst !== oorspronkelijkeTekst || (c.nacht && cs.length > 4);
      if (c.artikelGewijzigd?.has(k.key) || (vorige && oudeCache(k))) {
        // De actuele artikeltekst moet mee naar zowel de samenvatting als de feitencontrole.
        const bronVersie = st.herzien?.[k.key]?.bronVersie || vorige?.bronVersie;
        const gewijzigd = bronVersie ? new Set(vergelijkBron(bronVersie, bronVersieVan(c, k)).art) : null;
        const artikelen = cs.slice(0, 3).filter((b, idx) => !verzamelUrl(b.href) && (gewijzigd ? gewijzigd.has(tekstHash(normLink(b.href))) : idx === 0))
          .map((b) => artikelTekstCache(st, normLink(b.href)) || c.artVooraf.get(normLink(b.href)) || "").filter(Boolean);
        if (artikelen.length) {
          const per = Math.floor(1500 / artikelen.length);
          const actueel = artikelen.map((a) => kortBronTekstAf([a], per)).join(" // ");
          tekst = actueel + (basis.trim() ? " // " + basis.trim().slice(0, rssMax) : "");
        }
      }
      const titels = [...new Set(cs.map((b) => b.t))].slice(0, c.nacht ? cs.length : 3);
      return { id, cat: k.cat, bronnen: [...new Set(cs.map((b) => b.site))], titels: [...new Set([...titels, ...gewijzigdeKoppen])], tekst, ...(extraGebruikt ? { extraInvoer: tekst } : {}) };
    };
    // bundelen (#453): nieuwe clusters wachten op een volle batch of op de 10-minutengrens; force en interval 60 gaan direct
    st.aiGezien ||= {};
    bijwerkGezien(st.aiGezien, todoAI.map((k) => k.key), now);
    const bundel = bundelBeslis(st.aiGezien, pick.map((k) => k.key), now, interval, force || !!c.nacht);
    c.bundel = bundel;
    const groups: Cluster[][] = [];
    if (!bundel.uitgesteld) for (const lijst of [pick.filter((k) => !!oudeCache(k)), pick.filter((k) => !oudeCache(k))]) {
      for (let i = 0; i < lijst.length; i += BATCH) groups.push(lijst.slice(i, i + BATCH));
    }
    const reserve = !!(env.GROQ_API_KEY || env.ZAI_API_KEY || env.OPENROUTER_API_KEY || env.MISTRAL_API_KEY);
    const doGroup = async (g: Cluster[]) => {
      if (c.tijdelijk) return;
      // Cloudflare op of eigen budget bereikt: met Groq of OpenRouter gaat de externe keten door (kost geen neuronen).
      if (c.quotaOut || used() >= BUDGET) { c.quotaOut = true; c.quotaReden ||= "budget"; usage.llm!.cloudflare = false; if (!reserve) return; }
      if (usage.neurons >= runBudget) { c.runCapped = true; usage.llm!.cloudflare = false; if (!reserve) return; }
      try {
        const afgekeurd = new Set<number>();
        const controleUitval = new Set<number>();
        const invoer = g.map((k, i) => toIn(k, i + 1));
        const bestaand = new Map<number, Sum>();
        g.forEach((k, i) => { const s = oudeCache(k); if (s) bestaand.set(i + 1, s); });
        const zonderHerpoging = new Set<number>();
        g.forEach((k, i) => { if (c.magHerkansen?.(k)) zonderHerpoging.add(i + 1); });
        const res = await summarizeMetVerificatie(env.AI, modelNu(), invoer, usage, { afgekeurd, controleUitval, zonderHerpoging, ...(bestaand.size ? { bestaand } : {}) });
        const verwijderOude = (k: Cluster) => {
          const oud = ruweCache(k);
          if (oud) for (const [id, s] of Object.entries(st.sums)) if (s === oud) delete st.sums[id];
        };
        g.forEach((k, i) => {
          const s = res.get(i + 1);
          if (controleUitval.has(i + 1) || (!s && !afgekeurd.has(i + 1))) {
            (c.mislukteSamenvattingen ||= new Set()).add(k);
          }
          if (controleUitval.has(i + 1)) {
            c.controleUitval ||= new Set<string>();
            c.controleUitval.add(k.key);
            // Oude ongecontroleerde cache blijft verborgen en kan de volgende run opnieuw worden gecontroleerd.
            if (c.herzienClusters?.has(k.key)) verwijderOude(k);
            return;
          }
          if (afgekeurd.has(i + 1)) {
            if (zonderHerpoging.has(i + 1)) (st.somHerkansd ||= {})[k.key] = true;
            st.somAfgekeurd![k.key] = now; // geen som bewaren; valt terug op oorspronkelijke kop ("Lees bij <uitgever>")
            if (!c.nacht || !st.somAfgekeurdBron?.[k.key]) (st.somAfgekeurdBron ||= {})[k.key] = bronVersieVan(c, k);
            if (c.herzienClusters?.has(k.key) || oudeCache(k)) verwijderOude(k);
            return;
          }
          if (!s) return;
          delete st.somAfgekeurd?.[k.key];
          delete st.somAfgekeurdBron?.[k.key];
          delete st.somHerkansd?.[k.key];
          if (isWeigering(s) || s.geenNieuws) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          const bt = c.bronTekstVan ? c.bronTekstVan(k) : `${invoer[i].titels.join(" ")} ${invoer[i].tekst}`;
          const herzien = !!c.herzienClusters?.has(k.key);
          const vorige = ruweCache(k);
          const versie = bronVersieVan(c, k);
          const vorigeVersie = st.herzien?.[k.key]?.bronVersie;
          if (herzien && vorigeVersie) vulBronAan(versie, vorigeVersie);
          const bijgewerkt = herzien ? now : vorige && isGeverifieerd(vorige) ? vorige.bijgewerkt : undefined;
          if (vorige && (herzien || oudeCache(k))) verwijderOude(k);
          st.sums[id] = { ...s, at: now, bronKern: bronTekstKern(bt), bronVersie: versie,
            ...(invoer[i].extraInvoer ? { extraInvoer: invoer[i].extraInvoer } : {}),
            ...(!s.geenNieuws && !isWeigering(s) ? { geverifieerd: verificatieMerk(s) } : {}),
            ...(bijgewerkt ? { bijgewerkt } : {}) };
          if (st.herzien) delete st.herzien[k.key];
          if (openBron(k.c[0]?.href)) {
            st.sums[id].feiten = [normLink(k.c[0].href)];
            st.links[normLink(k.c[0].href)] = id;
            if (!s.geenNieuws && !isWeigering(s)) registreerOpenDag(c, k);
            return;
          }
          if (alleenTekst(k.c[0]?.href)) {
            for (const b of k.c) st.links[normLink(b.href)] = id;
            if (!s.geenNieuws && !isWeigering(s)) registreerDag(c, k);
            return;
          }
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
    if (st.herzien && !c.nacht) {
      const wachtend = new Set(c.clusters.filter((k) => st.herzien![k.key] && !sumOf(k)).map((k) => k.key));
      for (const sleutel of Object.keys(st.herzien)) if (!wachtend.has(sleutel)) delete st.herzien[sleutel];
      if (!wachtend.size) delete st.herzien;
    }
}

export async function items(c: RunCtx) {
    const { geweigerd, sumOf } = c;
    // Linkkaarten blijven in uurdata als wachtrij-invoer en houden verouderde routineversies tegen.
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    c.firstSentence = firstSentence;
    c.shown = c.clusters.filter((k) => (!geweigerd.has(k.key) && !!sumOf(k)) || wachtOpSamenvatting(c, k));
}

export function wachtOpSamenvatting(c: RunCtx, k: Cluster): boolean {
  if (c.routineOvergenomen?.has(k.key)) return true;
  return !c.geweigerd.has(k.key) && k.cat !== "politiek" && !!(
    c.controleUitval?.has(k.key) || c.mislukteSamenvattingen?.has(k) || c.wachtendeCache?.(k) || c.opgegeven?.(k) || stondInWachtrij(c, k)
  );
}

function stondInWachtrij(c: RunCtx, k: Cluster): boolean {
  return !!(c.bewaardeBerichten?.get(k)?.wachtend || c.linkkaarten?.heeft(k));
}
