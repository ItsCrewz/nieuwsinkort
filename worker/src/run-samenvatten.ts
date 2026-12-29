import { openBron } from "../../src/open-bronnen";
import { openArtikelUrl, openNieuwswaardig, pasOpenToe } from "./open-regels";
import { haalOpenArtikelen, ontdubbelOpen, openBinnenDagmaximum, registreerOpenDag } from "./open-run";
import { alleenTekst, primairVan } from "../../src/primaire-bronnen";
import { aparteKaart } from "../../src/aparte-kaart";
import { maakControleTerugval } from "../../src/controle-terugval";
import { anonimiseer, heeftNieuwswaarde, pasRegelsToe, regelVoor, zonderSchuld } from "./primair-regels";
import { bronVanCluster, dagLijst, haalPrimaireArtikelen, namenVanCluster, registreerDag } from "./primair-run";
import { MODEL_KLEIN } from "../../src/modellen";
import type { RunCtx } from "./run-ctx";
import { jinaHostToegestaan } from "./jina-hosts";
import { magPubliceren, verwijderdeBron } from "../../src/publicatie";
import { isPromotie } from "./puzzel";
import { corrigeerRubriek } from "../../src/rubriekcorrectie";
import { llmTimeoutMs } from "../../src/llm-aanroep";
import { verzamelUrl } from "../../src/puntenrelevantie";
import { ams } from "../../src/tijd";
import { vanVandaag } from "../../src/vandaag";
import { summarizeMetVerificatie, telAanroepFout, type In, type Sum, type Usage } from "./ai";
import { bronTekstKern, isGeverifieerd, tekstHash, verificatieMerk, type BronBewijs, type BronVersie } from "./verificatie";
import { artikelTekstCache, verversArtikels } from "./artikel-verversen";
import { aiFout, quotaSleutel } from "./budget";
import { BATCH, bijwerkGezien, bundelBeslis } from "./bundel";
import { cluster, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { clusterHash, vindClusterId } from "./clusterhash";
import { kortBronTekstAf } from "./artikel";
import { INVOER_RUIM, vergelijkFeedBewijs, merkArt, nieuweTellers, opgeslagenArtVersie, telLeeg, tekstVoorDeel, trekArtVrijIn, wisUitleg, type BronDeel } from "./brontekst";
import { externeUrl } from "./url";
import { kiesVoorAI } from "./index";
import { kopieStand, somStand, type LlmState } from "./llm";
import { budgetTier, kiesModel, logLlmFout } from "./llmfout";
import { haalArtikelBatches, type Res } from "./ophalen";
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
            if (primairVan(e.l)?.id !== primairVan(u)!.id) continue;
            if (!heeftNieuwswaarde(e.t, [e.s, ...(e.volledig || [])].join(" "))) continue;
          }
          // Oude caches mogen de verwijderde bron niet opnieuw publiceren.
          if (verwijderdeBron(u) || verwijderdeBron(e.l)) continue;
          if (/buitenland/i.test(u)) buitenL.add(k);
          if (seenL.has(k)) continue;
          seenL.add(k);
          if (alleenTekst(e.l)) cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, ...(e.volledig ? { volledig: e.volledig } : {}), feed: u });
          else cands.push({ cat: f.g, site: f.s.naam, href: e.l, t: e.t, s: e.s, d: e.d!, img: e.img, ...(e.lang && !primairVan(u) ? { lang: e.lang } : {}) });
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
    const aanwezig = new Set(c.clusters.flatMap((k) => k.c.map((b) => normLink(b.href))));
    const voegBronnenToe = (k: Cluster, bronnen: Cand[]) => {
      const links = new Set(k.c.map((b) => normLink(b.href)));
      for (const b of bronnen) {
        const l = normLink(b.href);
        if (links.has(l) || aanwezig.has(l)) continue;
        links.add(l);
        k.c.push(b);
      }
    };
    const routineBronnen = (i: any): Cand[] => {
      const links = new Map((i.bronnen || []).slice(0, 4).map((b: any) => [normLink(typeof b?.href === "string" ? b.href : ""), b]));
      for (const b of routineSom(c, i)?.bronBewijs?.bronnen || []) {
        const l = normLink(b.href);
        if (!links.has(l)) links.set(l, { ...b, ft: b.t });
      }
      return [...links.values()].filter((b: any) => typeof b?.href === "string" && b.href && !verwijderdeBron(b.href))
        .map((b: any) => ({
          cat: i.cat, site: b.site || "", href: b.href,
          t: typeof b.ft === "string" ? b.ft : "", s: typeof b.fd === "string" ? b.fd : "",
          d: typeof i.t === "number" ? i.t : Date.parse(stat.gegenereerd), uitPublicatie: true,
        }));
    };
    for (const k of c.clusters) {
      if (!covered(k)) continue;
      const eigen = new Set(k.c.map((b) => normLink(b.href)));
      let matches = statItems.filter((i: any) => (i.bronnen || []).some((b: any) => eigen.has(normLink(b.href || ""))));
      if (!matches.length) {
        const n = statTok.findIndex((t: Set<string>) => { const x = sim(k.tok, t); return x.n >= 4 && x.j >= 0.25; });
        if (n >= 0) matches = [statItems[n]];
      }
      voegBronnenToe(k, matches.flatMap(routineBronnen));
      c.routineClusters.push({ k, items: matches });
    }
    // Ook routineartikelen die niet meer in de feeds staan, kunnen in de artikeltekst veranderen.
    const gekoppeld = new Set(c.routineClusters.flatMap((r) => r.items));
    for (const i of statItems) {
      if (gekoppeld.has(i)) continue;
      const cs = routineBronnen(i);
      if (!cs.length) continue;
      const k: Cluster = { key: normLink(cs[0].href), cat: i.cat, c: cs, tok: new Set(), tokS: new Set(), leden: [] };
      c.routineClusters.push({ k, items: [i] });
    }
    const routineKeys = new Set(c.routineClusters.map(({ k }) => k.key));
    c.clusters = c.clusters.filter((k) => !routineKeys.has(k.key));
    const st = c.st;
    if (!st) return;
    const cacheInFeed = new Map<string, Cluster>();
    for (const k of c.clusters) {
      const id = clusterSomId(c, k);
      if (id) cacheInFeed.set(id, k);
    }
    // Caches zonder bronbewijs kunnen hun links nog uit de vorige publicatie halen.
    const deelsWeg = new Set(Object.entries(st.links).filter(([l]) => !aanwezig.has(l) && !statLinks.has(l)).map(([, id]) => id));
    const teHerstellen = new Set(Object.entries(st.sums).filter(([id, s]) => {
      const href = `https://${id}`;
      return !openBron(href) && !alleenTekst(href) && !s.bronBewijs && s.bronVersie && vanVandaag(s.at, c.now) && isGeverifieerd(s)
        && (deelsWeg.has(id) || !cacheInFeed.has(id)) && !statLinks.has(id);
    }).map(([, s]) => s));
    if (teHerstellen.size && c.env?.NIEUWS) {
      const vorig = (await c.env.NIEUWS.get("uur", "json").catch(() => {
        console.error("routine: vorige uurpublicatie lezen mislukt");
        return null;
      })) as { items?: any[] } | null;
      for (const i of vorig?.items || []) {
        if (i.geverifieerd !== true || aparteKaart(i) || !magPubliceren(i) || !vanVandaag(i.t, c.now)) continue;
        const s = routineSom(c, i);
        if (!s?.bronVersie || s.bronBewijs || !teHerstellen.has(s)) continue;
        const bronnen = routineBronnen(i).map(({ href, site, t }) => ({ href, site, t }));
        const artikel = Object.keys(s.bronVersie.art);
        const ingetrokken = bronnen.some((b) => {
          const l = normLink(b.href);
          return st.artVrij?.[l] === -1 && artikel.includes(tekstHash(l));
        });
        s.bronBewijs = { cat: i.cat, d: i.t, artikel, bronnen, ...(ingetrokken ? { ingetrokken: true } : {}) };
      }
    }
    // Bewaar een gewone kaart van vandaag ook als alle links uit de feed zijn gerold.
    for (const [id, s] of Object.entries(st.sums)) {
      const bewijs = s.bronBewijs;
      if (!bewijs || !vanVandaag(bewijs.d, c.now) || !isGeverifieerd(s) || !magPubliceren({ ...s, bronnen: bewijs.bronnen })) continue;
      const cs: Cand[] = bewijs.bronnen.filter((b) => !verwijderdeBron(b.href)).map((b) => ({
        ...b, cat: bewijs.cat, d: bewijs.d, s: "", uitPublicatie: true,
      }));
      if (!cs.length) continue;
      const bestaand = cacheInFeed.get(id);
      if (bestaand) voegBronnenToe(bestaand, cs);
      else if (!cs.some((b) => aanwezig.has(normLink(b.href)) || statLinks.has(normLink(b.href))) && !statTok.some((t) => {
        const { n, j } = sim(toks(cs[0].t), t);
        return n >= 4 && j >= 0.25;
      })) {
        for (const b of cs) st.links[normLink(b.href)] = id;
        c.clusters.push({ key: id, cat: bewijs.cat, c: cs, tok: new Set(), tokS: new Set(), leden: [] });
      }
    }
}

function clusterSomId({ st, now }: RunCtx, k: Cluster) {
  for (const b of k.c) {
    const id = st.links[normLink(b.href)];
    if (id && st.sums[id]) return id;
  }
  return vindClusterId(st.hashes!, st.sums, k.c[0].t, k.cat, now);
}

function clusterSom(c: RunCtx, k: Cluster) {
  const id = clusterSomId(c, k);
  return id ? c.st.sums[id] : null;
}

function bronVersieVan(c: RunCtx, k: Cluster, oud?: BronVersie): BronVersie {
  const rss: Record<string, string> = {}, art: Record<string, string> = {}, lang: Record<string, string> = {};
  k.c.forEach((b, idx) => {
    const l = normLink(b.href), id = tekstHash(l);
    if (idx >= 4 && !oud?.rss[id] && !oud?.art[id]) return;
    // Gepubliceerde ft/fd zijn afgekort en vormen geen nieuwe feedversie.
    if (!b.uitPublicatie) {
      rss[id] = bronTekstKern(b.t + "\n" + (b.s || ""));
      if (b.lang) lang[id] = bronTekstKern(b.lang);
    }
    if (!verzamelUrl(b.href)) {
      const vooraf = c.artVooraf?.get(l);
      if (artikelTekstCache(c.st, l)) art[id] = opgeslagenArtVersie(c.st, l, b.href);
      else if (vooraf) art[id] = bronTekstKern(vooraf);
    }
  });
  return { rss, art, ...(Object.keys(lang).length ? { lang } : {}) };
}

function vergelijkBron(oud: BronVersie, nieuw: BronVersie): { rss: boolean; art: string[] } {
  return {
    rss: Object.entries(nieuw.rss).some(([id, h]) => id in oud.rss && oud.rss[id] !== h)
      || Object.entries(oud.lang || {}).some(([id, h]) => id in nieuw.rss && nieuw.lang?.[id] !== h),
    art: Object.entries(nieuw.art).filter(([id, h]) => id in oud.art && oud.art[id] !== h).map(([id]) => id),
  };
}

/** Nieuwe bronnen en voor het eerst opgehaalde artikelteksten worden het uitgangspunt; ontbrekende cache wist geen eerdere vingerafdruk. */
function vulBronAan(oud: BronVersie, nieuw: BronVersie): void {
  for (const [id, h] of Object.entries(nieuw.rss)) if (!(id in oud.rss)) oud.rss[id] = h;
  for (const [id, h] of Object.entries(nieuw.art)) if (!(id in oud.art)) oud.art[id] = h;
  if (nieuw.lang) for (const [id, h] of Object.entries(nieuw.lang)) (oud.lang ||= {})[id] ??= h;
}

function routineSleutel(c: RunCtx, i: any): string {
  return tekstHash(JSON.stringify([c.stat?.gegenereerd || c.A?.iso, i.kop, i.ai, i.samenvatting, (i.bronnen || []).map((b: any) => normLink(b?.href || ""))]));
}

function kloonVersie(v: BronVersie): BronVersie {
  return { rss: { ...v.rss }, art: { ...v.art }, ...(v.lang ? { lang: { ...v.lang } } : {}) };
}

function routineSom(c: RunCtx, i: any) {
  for (const b of i.bronnen || []) {
    const vorige = c.st?.sums?.[c.st.links?.[normLink(typeof b?.href === "string" ? b.href : "")]];
    if (vorige && isGeverifieerd(vorige) && vorige.kop === i.kop && vorige.ai === i.ai && vorige.samenvatting === i.samenvatting) return vorige;
  }
}

function bronIngetrokken(c: RunCtx, k: Cluster, versie: BronVersie, som?: Sum) {
  if (som?.bronBewijs) return !!som.bronBewijs.ingetrokken;
  return k.c.some((b) => {
    const l = normLink(b.href);
    return c.st.artVrij?.[l] === -1 && tekstHash(l) in versie.art;
  });
}

/** Voor nieuwe kaarten is alleen de gebruikte invoer bewijs. Oude kaarten behouden hun bestaande vergelijking. */
function bronWijziging(c: RunCtx, k: Cluster, versie: BronVersie, som?: Sum) {
  const bewijs = som?.bronBewijs;
  if (bewijs?.delen) {
    vergelijkFeedBewijs(bewijs, c.feedVoorBewijs || new Map(k.c.filter((b) => !b.uitPublicatie).map((b) => [tekstHash(normLink(b.href)), b])));
    if (bewijs.ingetrokken) wisUitleg(c, bewijs.bronnen);
    return { gewijzigd: !!bewijs.ingetrokken, art: bewijs.gewijzigdArt || [] };
  }
  const actueel = bronVersieVan(c, k, versie);
  const v = vergelijkBron(versie, actueel);
  const gewijzigd = v.rss || v.art.length > 0 || bronIngetrokken(c, k, versie, som);
  if (!gewijzigd) vulBronAan(versie, actueel);
  return { gewijzigd, art: v.art };
}

/** Ook een beperking die pas bij Lees verder opduikt, geldt voor deze publicatie. */
export function blokkeerIngetrokkenKaarten(c: RunCtx): Set<string> {
  const geraakt = new Set<string>();
  const vervang = (i: any) => maakControleTerugval({
    id: i.id, cat: i.cat, tijd: i.tijd, t: i.t, bronnen: i.bronnen, uur: true,
  }, i.bronnen?.[0]?.ft);
  for (const [idx, i] of c.items.entries()) {
    if (!routineSom(c, i)?.bronBewijs?.ingetrokken) continue;
    geraakt.add(normLink(i.bronnen?.[0]?.href || ""));
    c.items[idx] = vervang(i);
  }
  for (let idx = c.statItems.length - 1; idx >= 0; idx--) {
    const i = c.statItems[idx];
    if (!routineSom(c, i)?.bronBewijs?.ingetrokken) continue;
    geraakt.add(normLink(i.bronnen?.[0]?.href || ""));
    c.items.push(vervang(i));
    c.statItems.splice(idx, 1);
  }
  return geraakt;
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
        const vorige = routineSom(c, i);
        if (vorige?.bronVersie) vulBronAan(basis, vorige.bronVersie);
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
    const groep: NonNullable<RunCtx["routineClusters"]> = c.routineClusters.filter((rc) => rc.items.includes(i));
    if (!groep.length) continue;
    const vorige = routineSom(c, i);
    let gekozen: (typeof groep)[number] | undefined;
    for (const rc of groep) {
      if (bronWijziging(c, rc.k, r.bronVersie, vorige).gewijzigd) {
        if (!r.gewijzigd) {
          const k = rc.k;
          const oud: Sum & { at: number } = vorige || {
            kop: i.kop || "", ai: i.ai || "", samenvatting: i.samenvatting || "",
            punten: Array.isArray(i.punten) ? [...i.punten] : [],
            at: c.now,
          };
          const sleutel = vorige ? Object.keys(st.sums).find((id) => st.sums[id] === vorige) || k.key : k.key;
          oud.bronVersie = kloonVersie(r.bronVersie);
          oud.geverifieerd = verificatieMerk(oud);
          st.sums[sleutel] = oud;
          for (const b of k.c) st.links[normLink(b.href)] = sleutel;
          delete st.somAfgekeurd?.[k.key];
          delete st.somAfgekeurdBron?.[k.key];
          c.geweigerd?.delete(k.key);
          r.gewijzigd = true;
          r.cluster = sleutel;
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
    const huidig = bronVersieVan(c, rc.k);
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
      return st.artVrij?.[l] !== -1 && jinaHostToegestaan(url) && !st.artJ![l];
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
      if (st.artVrij?.[l] === -1) continue;
      (st.artAt ||= {})[l] = c.now;
      if (trekArtVrijIn(c, l, r, true)) continue;
      st.artJ![l] = 1;
      const al: string[] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
      if (r.ok && al.join(" ").length >= 300) { st.art![l] = al; merkArt(c, l, r, true); artVooraf.set(l, kortBronTekstAf(al, 1500)); }
    }
  } catch (e: any) { console.error("vooraf-artikels: Jina-fetch mislukt:", String(e?.message || e).slice(0, 80)); }
  finally { clearTimeout(timer); }
}

export async function samenvattingen(c: RunCtx) {
    const { U, env, st, tel } = c;
    c.artVooraf ||= new Map<string, string>();
    c.feedVoorBewijs = new Map((c.cands || c.clusters.flatMap((k) => k.c))
      .filter((b) => !b.uitPublicatie).map((b) => [tekstHash(normLink(b.href)), b]));
    bereidRoutineVoor(c);
    // ---- samenvattingen: eerst per link, daarna per titel en rubriek
    // Ook een gecachete som wordt gecontroleerd (#476): een slechte telt als afwezig (en wordt binnen de normale caps opnieuw gemaakt), slechte punten vallen weg.
    // Alles wat de AI als invoer kan krijgen (#1604), anders keurt hergebruik een goede som af en volgt elke run een nieuwe aanroep.
    const bronTekstVan = (k: Cluster) => k.c.slice(0, 4).flatMap((b) => {
      const l = normLink(b.href);
      return [b.t, b.s, b.lang, artikelTekstCache(st, l) || c.artVooraf.get(l)];
    }).filter(Boolean).join(" ");
    st.somAfgekeurd ||= {};
    st.somAfgekeurdBron ||= {};
    const opgegeven = (k: Cluster) => {
      if (!st.somAfgekeurd![k.key]) return false;
      const vorige = st.somAfgekeurdBron![k.key];
      if (vorige) {
        const v = vergelijkBron(vorige, bronVersieVan(c, k, vorige));
        if (v.rss || v.art.length) {
          delete st.somAfgekeurd![k.key];
          delete st.somAfgekeurdBron![k.key];
          return false;
        }
      }
      return true;
    };
    c.opgegeven = opgegeven;
    const ruweSumOf = (k: Cluster) => {
      const eerste = k.c[0];
      if (eerste && alleenTekst(eerste.href)) {
        const id = st.links[normLink(eerste.href)];
        const s = id ? st.sums[id] : undefined;
        if (!s) return null;
        if (!s.bronVersie) return null;
        return s;
      }
      return clusterSom(c, k);
    };
    c.controleUitval = new Set<string>();
    c.herzienClusters = new Set<string>();
    c.artikelGewijzigd = new Set<string>();
    const sumOf = (k: Cluster) => {
      const s = ruweSumOf(k);
      if (!s) return null;
      // Caches van vóór de verplichte AI-feitencontrole nooit publiceren.
      if (!isGeverifieerd(s) || !s.bronVersie) return null;
      const v = bronWijziging(c, k, s.bronVersie, s);
      if (v.gewijzigd) {
        wisUitleg(c, k.c);
        c.herzienClusters!.add(k.key);
        if (v.art.length) c.artikelGewijzigd!.add(k.key);
        return null;
      }
      // De broncontrole is al geslaagd op de oorspronkelijke invoer. Kortere of ontbrekende
      // cachetekst mag dat oordeel niet veranderen. Voor aparte kaarten gelden hun eigen regels.
      const apart = alleenTekst(k.c[0]?.href) || openBron(k.c[0]?.href);
      const schoon = zuiverSom(s, apart ? bronTekstVan(k) : undefined);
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
    const usage: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llmTimeoutMs: llmTimeoutMs(env.LLM_TIMEOUT_MS), llm: { sleutel: env.GROQ_API_KEY, mistralSleutel: env.MISTRAL_API_KEY, mistralMaandTokens: env.MISTRAL_MAAND_TOKENS, mistralTussenpoos: env.MISTRAL_TUSSENPOOS_MS, state: ketenStand } };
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
    const todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k));
    c.todo = todo;
    c.herberekenTodo = () => {
      c.todo = c.clusters.filter((k) => !sumOf(k) && !geweigerd.has(k.key) && k.cat !== "politiek" && !opgegeven(k));
    };
    if (c.routineClusters?.length) {
      neemGewijzigdeRoutineOver(c);
      vulRoutineBronAan(c);
      c.herberekenTodo();
    }
    c.wachtendeCache = (k: Cluster) => {
      const s = ruweSumOf(k);
      if (!s || isWeigering(s) || sumOf(k)) return false;
      return !isGeverifieerd(s) || !s.bronVersie || !!c.herzienClusters?.has(k.key);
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
      return art?.length ? { ...b, artikel: art } : vooraf ? { ...b, artikel: [vooraf] } : tier0 === 1 && b.lang ? { ...b, artikel: [b.lang] } : b;
    });
    const todoAI = openBinnenDagmaximum(c, todo.filter((k) => {
      if (openBron(k.c[0]?.href)) {
        const art = st.art?.[normLink(k.c[0].href)] || [];
        return art.length > 0 && bruikbareInvoer([{ t: k.c[0].t, s: "", artikel: art }]);
      }
      return bruikbareInvoer(invoerMetArt(k));
    }));
    const byCat: Record<string, Cluster[]> = {};
    for (const k of todoAI.sort((a, b) => b.c.length - a.c.length || Math.max(...b.c.map((c) => c.d)) - Math.max(...a.c.map((c) => c.d)))) (byCat[k.cat] ||= []).push(k);
    const capN = tier0 === 1 ? CAP : tier0 === 2 ? Math.min(CAP, 15) : tier0 === 3 ? 8 : 0;
    const pick = kiesVoorAI(byCat, tier0, capN);
    const ruweCache = (k: Cluster) => clusterSom(c, k);
    const oudeCache = (k: Cluster) => {
      const s = ruweCache(k);
      return s && !isWeigering(s) && (!isGeverifieerd(s) || !s.bronVersie) ? s : null;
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
    const tellers = (c.invoer ||= nieuweTellers());
    // Artikeltekst alleen van pagina's die vrij bleken.
    const vrijeTekst = (b: Cand) => {
      const l = normLink(b.href);
      return st.artVrij?.[l] === 1 && artikelTekstCache(st, l).length >= 300 ? st.art![l] : [];
    };
    const neemDeel = (delen: BronDeel[], b: Cand, soort: BronDeel["soort"], grens: number, al?: string[]) => {
      if (grens <= 0) return "";
      const tekst = tekstVoorDeel(soort, grens, b, al);
      if (tekst) delen.push({ id: tekstHash(normLink(b.href)), soort, grens, hash: bronTekstKern(tekst) });
      return tekst;
    };
    const rssInvoer = (cs: Cand[], delen: BronDeel[]) => {
      let tekst = "";
      for (const b of cs) {
        const sep = tekst ? " // " : "";
        const deel = neemDeel(delen, b, "rss", 900 - tekst.length - sep.length);
        if (deel) tekst += sep + deel;
      }
      return tekst;
    };
    const ruimeInvoer = (k: Cluster, cs: Cand[], basis: string, bestaand: string, delen: BronDeel[]): string => {
      const lengte = (al: string[]) => al.join(" ").length;
      const langste = (b: Cand) => {
        if (verzamelUrl(b.href) || openBron(b.href) || alleenTekst(b.href)) return { b, al: [], lengte: 0, feed: false };
        const al = vrijeTekst(b);
        const artLengte = lengte(al);
        const lang = b.lang?.length || 0;
        const max = Math.max(artLengte, lang);
        return { b, al, lengte: max > (b.s || "").length ? max : 0, feed: lang > artLengte };
      };
      const eerste = langste(cs[0]);
      const tweede = vrijeTekst(cs[0]).length ? undefined : cs.slice(1).map(langste).sort((a, b) => b.lengte - a.lengte)[0];
      if (!eerste.lengte && !tweede?.lengte) return bestaand;
      const ruimte = INVOER_RUIM - basis.length - 8;
      const extra: BronDeel[] = [];
      const neem = (bron: typeof eerste, max: number) => bron.lengte
        ? neemDeel(extra, bron.b, bron.feed ? "lang" : "artikelZinnen", max, bron.al) : "";
      const een = neem(eerste, tweede?.lengte && eerste.lengte ? Math.floor(ruimte * 2 / 3) : ruimte);
      const twee = tweede ? neem(tweede, ruimte - een.length) : "";
      const uit = [een, twee, basis].filter(Boolean).join(" // ");
      if (uit.length <= bestaand.length) return bestaand;
      // Vervang de korte artikelinvoer, behoud de RSS-delen die ook in de ruimere prompt staan.
      delen.splice(0, delen.length, ...delen.filter((d) => d.soort === "rss"), ...extra);
      if (extra.some((d) => d.soort === "lang")) tellers.feed.add(k.key);
      return uit;
    };
    const toIn = (k: Cluster, id: number, delen: BronDeel[]): In => {
      const open = openBron(k.c[0]?.href);
      if (open) {
        const b = k.c[0], artikel = st.art?.[normLink(b.href)] || [];
        const tekst = [...new Set([...(b.s && !artikel.includes(b.s) ? [b.s] : []), ...artikel])].join("\n");
        return { id, cat: k.cat, bronnen: [open.naam], titels: [b.t], tekst: tekst.slice(0, open.id === "cbg" ? 8000 : 3500), url: b.href, artikel };
      }
      const cs = k.c.slice(0, 4);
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
      const basis = rssInvoer(cs, delen);
      const hoofd = cs[0], l = normLink(hoofd.href);
      const artikel = basis.length < 150 && c.artVooraf.get(l)
        ? neemDeel(delen, hoofd, "artikelAlineas", 1500 - (basis ? basis.length + 4 : 0), st.art?.[l]) : "";
      let tekst = [artikel, basis].filter(Boolean).join(" // ");
      const vorige = ruweCache(k);
      const exact = vorige?.bronBewijs;
      if (c.artikelGewijzigd?.has(k.key) || (vorige && oudeCache(k))) {
        const ids = vorige?.bronVersie ? new Set(bronWijziging(c, k, vorige.bronVersie, vorige).art) : null;
        const artikelen = cs.filter((b, idx) => !verzamelUrl(b.href) && (ids ? ids.has(tekstHash(normLink(b.href))) : idx === 0))
          .filter((b) => artikelTekstCache(st, normLink(b.href)));
        if (artikelen.length) {
          const per = Math.floor(1500 / artikelen.length);
          const actueel: BronDeel[] = [];
          let ruimte = INVOER_RUIM - basis.length - 4;
          const regels = artikelen.flatMap((b) => {
            const id = tekstHash(normLink(b.href));
            const al = st.art?.[normLink(b.href)];
            const oud = tier() === 1 && !c.quotaOut
              ? exact?.delen?.filter((d) => d.id === id && d.soort.startsWith("artikel")) : undefined;
            if (!oud?.length) return [neemDeel(actueel, b, "artikelPlat", per, al)];
            return oud.map((d) => {
              const deel = neemDeel(actueel, b, d.soort, Math.min(d.grens, ruimte), al);
              if (deel) ruimte -= deel.length + 4;
              return deel;
            });
          }).filter(Boolean);
          if (regels.length) {
            delen.splice(0, delen.length, ...delen.filter((d) => d.soort === "rss"), ...actueel);
            tekst = [...regels, basis].filter(Boolean).join(" // ");
          }
        }
      }
      // Meer brontekst voor nieuwe samenvattingen, alleen in de ruimste neuronentrap (#1604).
      if (tier() === 1 && !c.quotaOut && !c.artikelGewijzigd?.has(k.key) && !oudeCache(k)) tekst = ruimeInvoer(k, cs, basis, tekst, delen);
      const titels = new Set<string>();
      for (const b of cs) {
        if (titels.size === 3) break;
        if (b.t && !titels.has(b.t)) titels.add(neemDeel(delen, b, "titel", b.t.length));
      }
      return { id, cat: k.cat, bronnen: [...new Set(cs.map((b) => b.site))], titels: [...titels], tekst };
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
        const delen: BronDeel[][] = g.map(() => []);
        const invoer = g.map((k, i) => toIn(k, i + 1, delen[i]));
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
            (st.somAfgekeurdBron ||= {})[k.key] = bronVersieVan(c, k);
            if (c.herzienClusters?.has(k.key) || oudeCache(k)) verwijderOude(k);
            return;
          }
          const s = res.get(i + 1);
          if (!s) return;
          if (isWeigering(s) || s.geenNieuws) geweigerd.add(k.key); // bewaren als blokkade, zodat volgende runs geen nieuwe AI-aanroep doen
          const id = k.key;
          const bt = `${invoer[i].titels.join(" ")} ${invoer[i].tekst}`;
          const herzien = !!c.herzienClusters?.has(k.key);
          const vorige = ruweCache(k);
          const versie = bronVersieVan(c, k, vorige?.bronVersie);
          if (herzien && vorige?.bronVersie) vulBronAan(versie, vorige.bronVersie);
          const bijgewerkt = herzien ? now : vorige && isGeverifieerd(vorige) ? vorige.bijgewerkt : undefined;
          if (vorige && (herzien || oudeCache(k))) verwijderOude(k);
          const geverifieerd = !s.geenNieuws && !isWeigering(s) ? verificatieMerk(s) : undefined;
          const artikel = [...new Set(delen[i].filter((d) => d.soort.startsWith("artikel")).map((d) => d.id))];
          const vrij = k.c.map((b) => normLink(b.href)).filter((l) => st.artVrij?.[l] === 1).map(tekstHash).filter((id) => artikel.includes(id));
          const bronBewijs: BronBewijs | undefined = geverifieerd && !openBron(k.c[0].href) && !alleenTekst(k.c[0].href) ? {
            cat: k.cat, d: Math.max(...k.c.map((b) => b.d)), artikel, delen: delen[i],
            ...(vrij.length ? { vrij } : {}),
            bronnen: k.c.slice(0, 4)
              .map(({ href, site, t }) => ({ href, site, t: t.slice(0, 200) })),
          } : undefined;
          st.sums[id] = { ...s, at: now, bronKern: bronTekstKern(bt), bronVersie: versie,
            ...(geverifieerd ? { geverifieerd } : {}), ...(bronBewijs ? { bronBewijs } : {}),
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
    const nieuw = pick.filter((k) => !oudeCache(k));
    for (const groep of groups) {
      if (groep[0] === nieuw[0] && tier() === 1 && !c.quotaOut && env.FETCHER) await haalVoorAI(c, nieuw);
      await doGroup(groep);
    }
    bijwerkGezien(st.aiGezien, todoAI.filter((k) => !sumOf(k)).map((k) => k.key), now);
}

const SOCIAAL = /instagram\.com|youtube\.com|youtu\.be|(^|\.)x\.com|twitter\.com|officielebekendmakingen|openraadsinformatie/;

/** Hoofdbron van gekozen nieuwe clusters vóór de AI ophalen (#1604): hooguit twee Fetcher-batches.
 *  Uitkomst in st.art, ook leeg, zodat leesVerder niet opnieuw ophaalt. */
async function haalVoorAI(c: RunCtx, pick: Cluster[]) {
  const { env, st, since, now } = c;
  st.art ||= {};
  const urls = new Map<string, string>();
  for (const k of pick) {
    const b = k.c[0], l = normLink(b.href);
    if (openBron(b.href) || primairVan(b.href) || alleenTekst(b.href) || verzamelUrl(b.href) || externeUrl(b.href) === null) continue;
    const u = new URL(b.href);
    // bij ruime feedtekst voegt ophalen weinig toe
    if (SOCIAAL.test(u.hostname + u.pathname) || l in st.art || (b.lang?.length || 0) >= 1500 || c.artikelGewijzigd?.has(k.key)) continue;
    urls.set(l, b.href);
  }
  // Een directe job heeft maximaal 11 verzoeken, inclusief redirects.
  const jobs = [...urls.values()].slice(0, 8).map((url) => ({ url, kind: "art" as const }));
  if (!jobs.length) return;
  const { uit } = await haalArtikelBatches(env, "vooraf", [jobs.slice(0, 4), jobs.slice(4)].filter((b) => b.length), since);
  const tellers = c.invoer!;
  tellers.vooraf += jobs.length;
  const antwoorden = new Map(uit.map((r) => [normLink(r.url), r]));
  for (const { url } of jobs) {
    const l = normLink(url);
    const r = antwoorden.get(l) || { url, ok: false, status: 0, ms: 0 };
    const al = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    st.art[l] = al;
    (st.artAt ||= {})[l] = now;
    if (!trekArtVrijIn(c, l, r)) {
      merkArt(c, l, r);
      if (al.join(" ").length >= 300) tellers.voorafTekst++;
    }
    telLeeg(tellers, r);
  }
}

export async function items(c: RunCtx) {
    const { geweigerd, sumOf } = c;
    // ---- items opbouwen: alleen kaarten met een geverifieerde samenvatting; nooit ruw:true / extractieve noodtekst (#2512).
    const firstSentence = (s: string) => (s.match(/^.{20,240}?[.!?](\s|$)/)?.[0] || s.slice(0, 200)).trim();
    c.firstSentence = firstSentence;
    const shown = c.clusters.filter((k) => !geweigerd.has(k.key) && (!!sumOf(k) || (k.cat !== "politiek" && (!!c.opgegeven?.(k) || !!c.controleUitval?.has(k.key) || !!c.wachtendeCache?.(k)))));
    // Een overgenomen routineartikel blijft zichtbaar als terugval, ook als de Worker geen nieuwe tekst heeft.
    for (const k of c.clusters) {
      if (!c.routineOvergenomen?.has(k.key) || shown.includes(k)) continue;
      shown.push(k);
    }
    c.shown = shown;
    // Opruimen van de oude cache. Het oordeel wordt nu bij de samenvatting bewaard.
    delete c.st?.feedLang;
}
