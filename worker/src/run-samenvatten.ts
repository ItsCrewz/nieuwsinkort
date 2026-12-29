import { openBron } from "../../src/open-bronnen";
import { openArtikelUrl, openNieuwswaardig, pasOpenToe } from "./open-regels";
import { haalOpenArtikelen, ontdubbelOpen, openBinnenDagmaximum, registreerOpenDag } from "./open-run";
import { alleenTekst, dagSleutel, gedeeldeUrl, primairVan } from "../../src/primaire-bronnen";
import { aparteKaart } from "../../src/aparte-kaart";
import { anonimiseer, heeftNieuwswaarde, pasRegelsToe, regelVoor, verdachtenNamen, zonderSchuld } from "./primair-regels";
import { binnenDagmaximum, bronVanCluster, bruikbaarOfficieel, dagLijst, gemengdeBron, haalPrimaireArtikelen, officieelLid, namenVanCluster, registreerDag, verwijderOnbruikbaarOfficieel } from "./primair-run";
import { MODEL_KLEIN } from "../../src/modellen";
import type { RunCtx } from "./run-ctx";
import { jinaHostToegestaan } from "./jina-hosts";
import { magPubliceren, verwijderdeBron } from "../../src/publicatie";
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
          if (isPromotie(e.t, e.l, e.s)) continue; // ook gecachete of via andere ophaalpaden binnengekomen promotie
          if (f.s.id === "officielebekendmakingen" && !BEKENDMAKING_HINTS.test(e.t + " " + e.s)) continue;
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
            const eigen = primairVan(e.l);
            if (eigen?.id !== primairVan(u)!.id) continue;
            // Kamerstukken niet op woorden filteren: elke fractie gelijk.
            if (!eigen.partij && !heeftNieuwswaarde(e.t, [e.s, ...(e.volledig || [])].join(" "))) continue;
          }
          // Oude caches mogen de verwijderde bron niet opnieuw publiceren.
          if (verwijderdeBron(u) || verwijderdeBron(e.l)) continue;
          if (/buitenland/i.test(u)) buitenL.add(k);
          if (seenL.has(k)) continue;
          seenL.add(k);
          const partij = primairVan(e.l)?.partij;
          if (alleenTekst(e.l)) cands.push({ cat: f.g, site: partij ? "Standpunt van " + primairVan(e.l)!.volgens : f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, ...(e.volledig ? { volledig: e.volledig } : {}), feed: u });
          else cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, img: e.img });
        }
      }
    }
    c.clusters = cluster(cands);
    ontdubbelOpen(c);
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

/** Jina-artikeltekst vooraf ophalen voor todo-clusters zonder RSS-tekst (#2512).
 *  Resultaat in c.artVooraf (href → tekst) en gedeeld via st.art met de leesVerder-fase.
 *  Max 20 per run (Jina gratis: 20/min); alleen hosts in worker/src/jina-hosts.ts; niet herhalen (st.artJ).
 */
function bronVersieVan(c: RunCtx, k: Cluster, off?: Cand): BronVersie {
  const rss: Record<string, string> = {}, art: Record<string, string> = {};
  const leden = k.c.filter((b, idx) => !idx || !gedeeldeUrl(b.href)).slice(0, 4);
  if (off) leden.push(off);
  leden.forEach((b, idx) => {
    const l = normLink(b.href), id = tekstHash(l);
    rss[id] = bronTekstKern(b.t + "\n" + (b.s || ""));
    if (gedeeldeUrl(b.href)) {
      const artikel = c.st.art?.[l];
      if (artikel?.length) art[id] = bronTekstKern(artikel.join("\n"));
    } else if (idx < 3 && !verzamelUrl(b.href)) {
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

function cacheGeverifieerd(k: Cluster, s: Sum): boolean {
  const url = k.c[0]?.href;
  return isGeverifieerd(s) && !!s.bronVersie && (!gedeeldeUrl(url) || s.officieelGeverifieerd === normLink(url));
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
          for (const b of k.c) if (!gedeeldeUrl(b.href)) st.links[normLink(b.href)] = k.key;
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
      for (const b of k.c) if (!gedeeldeUrl(b.href)) st.links[normLink(b.href)] = r.cluster;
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
  if (c.clusters) verwijderOnbruikbaarOfficieel(c);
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
    const bronTekstVan = (k: Cluster, off?: Cand) => {
      const l = normLink(k.c[0].href);
      const art = st.art?.[l]?.join(" ") || c.artVooraf.get(l) || "";
      const leden = k.c.filter((b, idx) => !idx || !gedeeldeUrl(b.href)).slice(0, 4);
      if (off) leden.push(off);
      return [...leden.map((b) => `${b.t || ""} ${b.s || ""}`), art, ...(off ? st.art?.[normLink(off.href)] || [] : [])].filter(Boolean).join(" ");
    };
    c.bronTekstVan = bronTekstVan;
    const zuiver = (som: (Sum & { at: number }) | null | undefined, bron?: string) => som && !isWeigering(som) ? zuiverSom(som, bron) : null;
    st.somAfgekeurd ||= {};
    st.somAfgekeurdBron ||= {};
    const opgegeven = (k: Cluster) => {
      if (!st.somAfgekeurd![k.key]) return false;
      const vorige = st.somAfgekeurdBron![k.key];
      if (vorige) {
        const off = officieelLid(k);
        const v = vergelijkBron(vorige, bronVersieVan(c, k, off && bruikbaarOfficieel(c, off) ? off : undefined));
        const oudOfficieel = Object.keys(vorige.rss).some((id) => gedeeldeVingerafdrukken.has(id));
        if (v.rss || v.art.length || (gemengd.has(k) && !off && oudOfficieel)) {
          delete st.somAfgekeurd![k.key];
          delete st.somAfgekeurdBron![k.key];
          return false;
        }
      }
      return true;
    };
    c.opgegeven = opgegeven;
    // Oude versies hielden ook bronlinks bij die later aan een cachekaart zijn toegevoegd.
    const gedeeldeLinks = new Set([...Object.keys(st.links), ...Object.keys(st.art || {})]
      .filter((l) => gedeeldeUrl("https://" + l)));
    const clusters = [...c.clusters, ...(c.routineClusters || []).map((r) => r.k)];
    const gemengd = new Set(clusters.filter((k) => !alleenTekst(k.c[0]?.href) && k.c.some((b) => gedeeldeUrl(b.href))));
    const metOfficieelNieuws = new Set(clusters.filter((k) => !!officieelLid(k)));
    for (const k of clusters) for (const b of k.c) if (gedeeldeUrl(b.href)) gedeeldeLinks.add(normLink(b.href));
    const gedeeldeVingerafdrukken = new Set([...gedeeldeLinks].map(tekstHash));
    const gedeeldeCacheIds = new Set([...gedeeldeLinks].map((l) => st.links[l]).filter(Boolean));
    function* cacheKandidaten(k: Cluster) {
      const eerste = k.c[0];
      if (!eerste) return;
      if (alleenTekst(eerste.href)) {
        const id = st.links[normLink(eerste.href)];
        if (gedeeldeUrl(eerste.href) && id !== k.key) return;
        const s = id ? st.sums[id] : undefined;
        if (s?.bronVersie) yield s;
        return;
      }
      const off = officieelLid(k);
      const wasGemengd = gemengd.has(k);
      const nieuws = k.c.filter((b) => !gedeeldeUrl(b.href));
      const nieuwsIds = new Set(wasGemengd ? nieuws.map((b) => tekstHash(normLink(b.href))) : []);
      const ids = new Set(nieuws.flatMap((b) => {
        const link = normLink(b.href);
        return wasGemengd ? [st.links[link], link] : [st.links[link]];
      }).filter(Boolean));
      for (const id of ids) {
        const s = st.sums[id];
        if (!s) continue;
        if (s.officieelGeverifieerd) {
          if (id === k.key && off && s.officieelGeverifieerd === normLink(off.href) && bruikbaarOfficieel(c, off)) yield s;
          continue;
        }
        const rss = Object.keys(s.bronVersie?.rss || {});
        const bronIds = [...rss, ...Object.keys(s.bronVersie?.art || {})];
        if (bronIds.some((id) => gedeeldeVingerafdrukken.has(id)) || (s.officieelGeverifieerd !== "" && gedeeldeCacheIds.has(id))) continue;
        // De cache mag op een andere nieuwsbron rusten, zolang alle tekstdragende bronnen overblijven.
        if (wasGemengd && (!rss.length || !bronIds.every((id) => nieuwsIds.has(id)))) continue;
        yield s;
      }
      if (wasGemengd) return;
      const hash = clusterHash(eerste.t, k.cat);
      const s = vindClusterSum(st.hashes!, st.sums, eerste.t, k.cat, now);
      if (s && !s.officieelGeverifieerd && !gedeeldeCacheIds.has(st.hashes![hash]) &&
        ![...Object.keys(s.bronVersie?.rss || {}), ...Object.keys(s.bronVersie?.art || {})].some((id) => gedeeldeVingerafdrukken.has(id))) yield s;
    }
    const ruweSumOf = (k: Cluster) => cacheKandidaten(k).next().value ?? null;
    c.ruweSumOf = ruweSumOf;
    c.controleUitval = new Set<string>();
    c.herzienClusters = new Set<string>();
    c.artikelGewijzigd = new Set<string>();
    const toetsCache = (k: Cluster, s: Sum & { at: number }) => {
      // Caches van vóór de verplichte AI-feitencontrole nooit publiceren.
      if (!s?.bronVersie || !cacheGeverifieerd(k, s)) return null;
      const off = s.officieelGeverifieerd ? officieelLid(k) : undefined;
      const onafhankelijk = gemengd.has(k) && !off;
      const steun = onafhankelijk ? { ...k, c: k.c.filter((b) => {
        const id = tekstHash(normLink(b.href));
        return id in s.bronVersie!.rss || id in s.bronVersie!.art;
      }) } : k;
      const bt = bronTekstVan(steun, off);
      const versie = bronVersieVan(c, steun, off);
      const v = vergelijkBron(s.bronVersie, versie);
      if (v.rss || v.art.length) {
        c.herzienClusters!.add(k.key);
        if (v.art.length) c.artikelGewijzigd!.add(k.key);
        return null;
      }
      if (!onafhankelijk) vulBronAan(s.bronVersie, versie);
      const schoon = zuiver(s, bt);
      if (k.c[0] && alleenTekst(k.c[0].href)) {
        const eerste = k.c[0], p = primairVan(eerste.href);
        if (!schoon || s.geenNieuws || !p || (p.gedeeld && !p.partij && !bruikbaarOfficieel(c, eerste))) return null;
        const artikel = st.art?.[normLink(eerste.href)] || [];
        const vast = pasRegelsToe(schoon, eerste.href, bronVanCluster(c, k), artikel, eerste.t);
        // De tekst mag na verificatie niet meer veranderen.
        if (!vast || !isGeverifieerd(vast)) return null;
        const lijst = dagLijst(c, dagSleutel(p)), l = normLink(eerste.href);
        if (!lijst.includes(l)) {
          if (lijst.length >= p.dagMax) return null;
          lijst.push(l);
        }
        return vast;
      }
      if (!openBron(k.c[0]?.href)) {
        if (!off) return schoon && (!gemengd.has(k) || isGeverifieerd(schoon)) ? schoon : null;
        if (!schoon) return null;
        const vast = pasRegelsToe(schoon, off.href, gemengdeBron(c, k, off), st.art?.[normLink(off.href)] || [], off.t, true);
        return vast && isGeverifieerd(vast) ? vast : null;
      }
      const eerste = k.c[0], l = normLink(eerste.href);
      if (!schoon || s.geenNieuws || s.feiten?.length !== 1 || s.feiten[0] !== l) return null;
      const vast = pasOpenToe(schoon, eerste.href, st.art?.[l] || [], eerste.t);
      // De tekst mag na verificatie niet meer veranderen.
      if (!vast || !isGeverifieerd(vast) || !registreerOpenDag(c, k)) return null;
      return vast;
    };
    const sumOf = (k: Cluster) => {
      for (const s of cacheKandidaten(k)) {
        const som = toetsCache(k, s);
        if (som) {
          c.herzienClusters!.delete(k.key);
          c.artikelGewijzigd!.delete(k.key);
          return som;
        }
        if (!gemengd.has(k)) break;
      }
      return null;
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
    const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llmTimeoutMs: llmTimeoutMs(env.LLM_TIMEOUT_MS), llm: { sleutel: env.GROQ_API_KEY, mistralSleutel: env.MISTRAL_API_KEY, mistralMaandTokens: env.MISTRAL_MAAND_TOKENS, mistralTussenpoos: env.MISTRAL_TUSSENPOOS_MS, state: ketenStand } };
    c.usage = usage;
    c.llmKlaar = null;
    c.runner.llmBewaar = async () => { await c.runner.bewaarLlmDo(tel, ketenVoor, ketenStand, c.llmKlaar); };
    // Alleen-politiek (losse partijposts) nooit door de AI: die tonen we zoals de partij ze schrijft.
    const geweigerd = new Set(c.clusters.filter((k) => {
      if (gedeeldeUrl(k.c[0]?.href)) {
        const s = ruweSumOf(k);
        return !!s && (!!s.geenNieuws || isWeigering(s));
      }
      if (openBron(k.c[0]?.href) || alleenTekst(k.c[0]?.href)) {
        const id = st.links[normLink(k.c[0].href)], s = id ? st.sums[id] : undefined;
        return !!s && (!!s.geenNieuws || isWeigering(s));
      }
      const s = ruweSumOf(k); return s && isWeigering(s) && (!gemengd.has(k) || !sumOf(k));
    }).map((k) => k.key));
    c.geweigerd = geweigerd;
    // bruikbareInvoer-check verschoven naar budget() zodat lege-RSS-clusters eerst Jina-tekst kunnen ophalen (#2512)
    const todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k));
    c.todo = todo;
    c.herberekenTodo = () => {
      for (const k of c.clusters) {
        if (geweigerd.has(k.key) && metOfficieelNieuws.has(k) && !officieelLid(k) && (!ruweSumOf(k) || sumOf(k))) geweigerd.delete(k.key);
      }
      c.todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k));
    };
    if (c.routineClusters?.length) {
      neemGewijzigdeRoutineOver(c);
      vulRoutineBronAan(c);
      c.herberekenTodo();
    }
    c.wachtendeCache = (k: Cluster) => {
      const s = ruweSumOf(k);
      if (!s && gemengd.has(k)) {
        if (metOfficieelNieuws.has(k) && !officieelLid(k)) return true;
        const id = st.links[normLink(k.c[0].href)] || k.key;
        return !!st.sums[id] && !isWeigering(st.sums[id]);
      }
      if (!s || isWeigering(s) || sumOf(k)) return false;
      return !cacheGeverifieerd(k, s) || !!c.herzienClusters?.has(k.key);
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
    const invoerMetArt = (k: Cluster) => k.c.slice(0, 4).map((b, idx) => {
      if (idx !== 0) return b;
      const l = normLink(b.href);
      const art = st.art?.[l];
      const vooraf = c.artVooraf.get(l);
      return art?.length ? { ...b, artikel: art } : vooraf ? { ...b, artikel: [vooraf] } : b;
    });
    const todoAI = openBinnenDagmaximum(c, binnenDagmaximum(c, todo.filter((k) => {
      if (gedeeldeUrl(k.c[0]?.href)) return bruikbaarOfficieel(c, k.c[0]) && bruikbareInvoer([{ t: k.c[0].t, s: "", artikel: st.art![normLink(k.c[0].href)] }]);
      if (openBron(k.c[0]?.href)) {
        const art = st.art?.[normLink(k.c[0].href)] || [];
        return art.length > 0 && bruikbareInvoer([{ t: k.c[0].t, s: "", artikel: art }]);
      }
      return bruikbareInvoer(invoerMetArt(k));
    })));
    const byCat: Record<string, Cluster[]> = {};
    // Standpunten verdringen geen nieuws: ze komen achteraan in de rij.
    const standpunt = (k: Cluster) => Number(!!primairVan(k.c[0]?.href)?.partij);
    for (const k of todoAI.sort((a, b) => standpunt(a) - standpunt(b) || b.c.length - a.c.length || Math.max(...b.c.map((c) => c.d)) - Math.max(...a.c.map((c) => c.d)))) (byCat[k.cat] ||= []).push(k);
    const capN = tier0 === 1 ? CAP : tier0 === 2 ? Math.min(CAP, 15) : tier0 === 3 ? 8 : 0;
    const pick = kiesVoorAI(byCat, tier0, capN);
    const ruweCache = c.ruweSumOf;
    const oudeCache = (k: Cluster) => {
      const s = ruweCache(k);
      return s && !isWeigering(s) && !cacheGeverifieerd(k, s) ? s : null;
    };
    // Alle artikelen samen, ook oude caches, vallen onder hetzelfde maximum per run.
    const maximum = Math.max(0, capN);
    if (pick.length > maximum) pick.splice(maximum);
    const gekozen = new Set(pick.map((k) => k.key));
    const ruimte = maximum - pick.length;
    const extraOud = ruimte > 0 ? todoAI.filter((k) => !gekozen.has(k.key) && !!oudeCache(k) && (tier0 < 3 || ["nl", "haarlem"].includes(k.cat))).slice(0, ruimte) : [];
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
      // De officiële tekst krijgt een eigen plek in de invoer. Standpunten leveren alleen hun link.
      const cs = k.c.filter((b, i) => !i || !gedeeldeUrl(b.href)).slice(0, 4);
      if (alleenTekst(cs[0].href)) {
        const b = cs[0];
        const artikel = st.art?.[normLink(b.href)] || [];
        const namen = namenVanCluster(c, k);
        const r = regelVoor(b.href);
        const straf = !!r?.straf;
        const fix = (t: string) => straf ? zonderSchuld(anonimiseer(t, namen)) : t;
        const volledig = [...new Set([...(!r?.gedeeld && b.s && !artikel.includes(b.s) ? [b.s] : []), ...artikel])].join("\n");
        const max = r && (r.id === "nvwa" || r.id === "igj") ? 8000 : 3500;
        return { id, cat: k.cat, bronnen: [b.site], titels: [fix(b.t)], tekst: fix(r?.gedeeld ? volledig : volledig.slice(0, max)), url: b.href, artikel, origineel: bronVanCluster(c, k) };
      }
      const basis = cs.map((c) => invoerBijKop(c.s, c.href)).join(" // ");
      // Verrijking met artikeltekst (Jina) als de RSS-beschrijving te kort is (#2512)
      const jinaT = c.artVooraf.get(normLink(k.c[0].href)) || "";
      let tekst = basis.trim().length < 150 && jinaT
        ? (jinaT + (basis.trim() ? " // " + basis.trim() : "")).slice(0, 1500)
        : basis.slice(0, 900);
      const vorige = ruweCache(k);
      if (c.artikelGewijzigd?.has(k.key) || (vorige && oudeCache(k))) {
        // De actuele artikeltekst moet mee naar zowel de samenvatting als de feitencontrole.
        const gewijzigd = vorige?.bronVersie ? new Set(vergelijkBron(vorige.bronVersie, bronVersieVan(c, k)).art) : null;
        const artikelen = cs.slice(0, 3).filter((b, idx) => !verzamelUrl(b.href) && (gewijzigd ? gewijzigd.has(tekstHash(normLink(b.href))) : idx === 0))
          .map((b) => artikelTekstCache(st, normLink(b.href)) || c.artVooraf.get(normLink(b.href)) || "").filter(Boolean);
        if (artikelen.length) {
          const per = Math.floor(1500 / artikelen.length);
          const actueel = artikelen.map((a) => kortBronTekstAf([a], per)).join(" // ");
          tekst = actueel + (basis.trim() ? " // " + basis.trim().slice(0, 900) : "");
        }
      }
      const off = officieelLid(k);
      const regels = off && bruikbaarOfficieel(c, off) ? { url: off.href, artikel: st.art![normLink(off.href)], origineel: gemengdeBron(c, k, off), gemengd: off.t } : {};
      if (regels.artikel && off) {
        const officieel = [off.t, ...regels.artikel].join("\n");
        tekst += "\n" + (regelVoor(off.href)?.straf ? zonderSchuld(anonimiseer(officieel, verdachtenNamen(regels.origineel))) : officieel);
        cs.push(off);
      }
      return { id, cat: k.cat, bronnen: [...new Set(cs.map((c) => c.site))], titels: [...new Set(cs.map((c) => c.t))].slice(0, 3), tekst, ...regels };
    };
    // bundelen (#453): nieuwe clusters wachten op een volle batch of op de 10-minutengrens; force en interval 60 gaan direct
    st.aiGezien ||= {};
    bijwerkGezien(st.aiGezien, todoAI.map((k) => k.key), now);
    const bundel = bundelBeslis(st.aiGezien, pick.map((k) => k.key), now, interval, force);
    c.bundel = bundel;
    const groups: Cluster[][] = [];
    if (!bundel.uitgesteld) for (const lijst of [pick.filter((k) => !!oudeCache(k)), pick.filter((k) => !oudeCache(k))]) {
      for (let i = 0; i < lijst.length; i += BATCH) groups.push(lijst.slice(i, i + BATCH));
    }
    const doGroup = async (g: Cluster[]) => {
      if (c.tijdelijk) return;
      // Cloudflare op of eigen budget bereikt: met Groq-sleutel gaan de samenvattingen via Groq door (kost geen neuronen).
      if (c.quotaOut || used() >= BUDGET) { c.quotaOut = true; c.quotaReden ||= "budget"; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      if (usage.neurons >= runBudget) { c.runCapped = true; usage.llm!.cloudflare = false; if (!env.GROQ_API_KEY) return; }
      try {
        const afgekeurd = new Set<number>();
        const controleUitval = new Set<number>();
        const invoer = g.map((k, i) => toIn(k, i + 1));
        if (invoer.some((i) => gedeeldeUrl(i.url))) usage.officieleRuimte = () => Math.min(runBudget - usage.neurons, BUDGET - used());
        const bestaand = new Map<number, Sum>();
        g.forEach((k, i) => { const s = oudeCache(k); if (s) bestaand.set(i + 1, s); });
        const res = await summarizeMetVerificatie(env.AI, modelNu(), invoer, usage, { afgekeurd, controleUitval, ...(bestaand.size ? { bestaand } : {}) });
        const verwijderOude = (k: Cluster) => {
          const oud = ruweCache(k);
          if (oud) for (const [id, s] of Object.entries(st.sums)) if (s === oud) delete st.sums[id];
        };
        g.forEach((k, i) => {
          if (controleUitval.has(i + 1)) {
            c.controleUitval ||= new Set<string>();
            c.controleUitval.add(k.key);
            // Oude ongecontroleerde cache blijft verborgen en kan de volgende run opnieuw worden gecontroleerd.
            if (c.herzienClusters?.has(k.key)) verwijderOude(k);
            return;
          }
          if (afgekeurd.has(i + 1)) {
            st.somAfgekeurd![k.key] = now; // geen som bewaren; valt terug op oorspronkelijke kop ("Lees bij <uitgever>")
            (st.somAfgekeurdBron ||= {})[k.key] = bronVersieVan(c, k, invoer[i].gemengd !== undefined ? officieelLid(k) : undefined);
            if (c.herzienClusters?.has(k.key) || oudeCache(k)) verwijderOude(k);
            return;
          }
          const s = res.get(i + 1);
          if (!s) return;
          if (isWeigering(s) || s.geenNieuws) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          const bt = c.bronTekstVan ? c.bronTekstVan(k) : `${invoer[i].titels.join(" ")} ${invoer[i].tekst}`;
          const herzien = !!c.herzienClusters?.has(k.key);
          const vorige = ruweCache(k);
          const verifUrl = invoer[i].url;
          const officieelGeverifieerd = gedeeldeUrl(verifUrl) ? normLink(verifUrl) : "";
          const off = invoer[i].gemengd !== undefined ? officieelLid(k) : undefined;
          const versie = bronVersieVan(c, k, off);
          if (herzien && vorige?.bronVersie) vulBronAan(versie, vorige.bronVersie);
          const bijgewerkt = herzien ? now : vorige && isGeverifieerd(vorige) ? vorige.bijgewerkt : undefined;
          if (vorige && (herzien || oudeCache(k))) verwijderOude(k);
          st.sums[id] = { ...s, at: now, bronKern: bronTekstKern(bt), bronVersie: versie,
            ...(officieelGeverifieerd || k.c.some((b) => gedeeldeUrl(b.href)) ? { officieelGeverifieerd } : {}),
            ...(!s.geenNieuws && !isWeigering(s) ? { geverifieerd: verificatieMerk(s) } : {}),
            ...(bijgewerkt ? { bijgewerkt } : {}) };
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
          st.links[normLink(k.c[0].href)] = id;
          if (off) return; // Een gemengde tekst hoort bij deze nieuwsbron en dit officiële stuk.
          for (const b of k.c) if (!gedeeldeUrl(b.href)) st.links[normLink(b.href)] = id;
          const hash = clusterHash(k.c[0].t, k.cat);
          if (hash) st.hashes![hash] = id;
        });
      } catch (e: any) {
        telAanroepFout(usage, e);
        await aiFoutAf(e);
      } finally {
        delete usage.officieleRuimte;
      }
      await cfStand();
    };
    for (const groep of groups) await doGroup(groep);
    bijwerkGezien(st.aiGezien, todoAI.filter((k) => !sumOf(k)).map((k) => k.key), now);
}

export async function items(c: RunCtx) {
    const { geweigerd, sumOf } = c;
    verwijderOnbruikbaarOfficieel(c);
    // ---- items opbouwen: alleen kaarten met een geverifieerde samenvatting; nooit ruw:true / extractieve noodtekst (#2512).
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    c.firstSentence = firstSentence;
    // Een standpunt verschijnt alleen met een gecontroleerde samenvatting, zonder terugval.
    const shown = c.clusters.filter((k) => !geweigerd.has(k.key) && (!!sumOf(k) || (k.cat !== "politiek" && !primairVan(k.c[0]?.href)?.partij && (!!c.opgegeven?.(k) || !!c.controleUitval?.has(k.key) || !!c.wachtendeCache?.(k)))));
    // Een overgenomen routineartikel blijft zichtbaar als terugval, ook als de Worker geen nieuwe tekst heeft.
    for (const k of c.clusters) {
      if (!c.routineOvergenomen?.has(k.key) || shown.includes(k)) continue;
      shown.push(k);
    }
    c.shown = shown;
}
