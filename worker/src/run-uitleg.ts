import type { RunCtx } from "./run-ctx";
import { alleBronnen, bronGeblokkeerd, controleMislukt, markeerGeblokkeerd, migreerBronnen } from "./bronterugval";
import { bekendeBlokkade, beveiligItem, isPrimair, maakAlleenLink } from "../../src/brontoegang";
import { dedupVideos } from "../../src/dedup";
import { verzamelUrl } from "../../src/puntenrelevantie";
import { herindeel } from "../../src/regio";
import { zonderUitleg } from "../../src/uitgebreid";
import { publicatieTijd, vanVandaag } from "../../src/vandaag";
import { inHetKort, isPromptEcho, simpelWeer, telAanroepFout, verdiep } from "./ai";
import { hhmm } from "./basis";
import { kortToegestaan } from "./bundel";
import { normLink } from "./cluster";
import { deelIn, groepSleutel, groepeerFilmpjes, leesOpslag, type FilmIn } from "./filmgroep";
import { Job, haalArtikelBatches } from "./ophalen";
import type { MC } from "./run-ctx";
import { runPlafonds } from "./runslot";
import { hash } from "./state";
import { herstelTekst } from "../../src/afkap";
import { maakTabSam, tabAiRoute, tabTekst } from "./tabsam";
import { externeUrl } from "./url";
import { videoToegestaan } from "./videomoment";
import { selecteerFilmpjes, soortVan, type Video, ytBlokkades, ytVideoId } from "./videos";
import { BR_URL, KNMI_VERW, OM_URL, buildWeer } from "./weer";

export async function leesVerder(c: RunCtx) {
    const { A, BUDGET, aiFoutAf, cfStand, env, interval, items, leesVid, model, modelsUsed, now, runsLeft, since, st, statItems, tier, usage, used, verwerkYt, voegYtToe } = c;
    // ---- "Lees verder": artikeltekst ophalen (zonder AI) en, zolang het dagbudget het toelaat, een langere uitleg
    // + kernpunten per bron (Workers AI). Ook voor de berichten van de routine (08:00). Resultaat in KV "meer"
    // (1 schrijfactie per run); de site haalt het per bericht op via /meer?k=<sleutel>.
    const SOCIAAL = /instagram\.com|youtube\.com|youtu\.be|(^|\.)x\.com|twitter\.com|officielebekendmakingen|openraadsinformatie/;
    st.art ||= {}; st.diep ||= {};
    migreerBronnen(st);

    const mc: MC[] = [];
    c.mc = mc;
    const mGezien = new Set<string>();
    const pushM = (m: MC) => { if (m.key && !mGezien.has(m.key)) { mGezien.add(m.key); mc.push(m); } };
    for (const i of items) if (!i.alleenLink) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: Date.parse(`${A.iso}T${i.tijd || "00:00"}:00`) || 0, item: i });
    for (const i of statItems) if (!i.alleenLink) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: 0, routineItem: i });
    const hp = (h: string) => { try { const x = new URL(h); return /^https?:$/.test(x.protocol) ? x.hostname + x.pathname : ""; } catch { return ""; /* ongeldige URL */ } };
    const artLinks = (m: MC) => m.bronnen.filter((b: any) => { const x = hp(b.href || ""); return externeUrl(b.href) !== null && x && !SOCIAAL.test(x) && !b.alleenLink && !bronGeblokkeerd(st, b.href); })
      .map((b, i) => ({ b, i })).sort((a, b) => Number(isPrimair(b.b.href)) - Number(isPrimair(a.b.href)) || a.i - b.i).map((x) => x.b).slice(0, 3);
    // nieuwste/meeste bronnen eerst; max 120 nieuwe artikelen per run (Fetcher-DO's met robotscontrole)
    const mOrde = [...mc].sort((a, b) => b.bronnen.length - a.bronnen.length || b.t - a.t);
    const nodig = [...new Set(mOrde.flatMap((m) => artLinks(m).map((b) => b.href)).filter((h) => !(normLink(h) in st.art!) && !c.bronControleMislukt?.includes(normLink(h))))].slice(0, 120);
    c.nodig = nodig;
    const artB: Job[][] = [];
    const artLijst = [...nodig].sort((a, b) => hp(a).split("/")[0].localeCompare(hp(b).split("/")[0]));
    for (let i = 0; i < artLijst.length; i += 20) artB.push(artLijst.slice(i, i + 20).map((url) => ({ url, kind: "art" as const })));
    if (!c.ytControles) voegYtToe(artB);
    c.artOk = 0;
    c.artFout = 0;
    c.artJina = 0;
    const artErr: Record<string, string> = {};
    c.artErr = artErr;
    try {
      const { uit: rs, mislukt } = await haalArtikelBatches(env, "art", artB, since);
      for (const i of mislukt) {
        const aantal = artB[i].filter((j) => j.kind === "art").length;
        c.artFout += aantal;
        artErr[`batch${i}`] = `fetcher-batch mislukt (${aantal} artikelen)`;
      }
      verwerkYt(rs);
      const artRs = rs.filter((r) => !r.url.startsWith("https://www.youtube-nocookie.com/embed/") && !r.url.startsWith("https://www.youtube.com/oembed?"));
      const mis: string[] = [];
      for (const r of artRs) {
        if (!r) continue;
        const al: string[] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
        if (r.uitgesteld) continue;
        if (r.geblokkeerd) markeerGeblokkeerd(st, r.url, r.err || "geblokkeerd");
        else if (controleMislukt(r)) (c.bronControleMislukt ||= []).push(normLink(r.url));
        else st.art[normLink(r.url)] = al;
        if (al.join(" ").length >= 300) c.artOk++;
        else { mis.push(r.url); const h = hp(r.url).split("/")[0].replace(/^www\./, ""); artErr[h] = r.ok ? "geen tekst (betaalmuur?)" : r.err || `HTTP ${r.status}`; }
      }
      c.artFout += artRs.length - c.artOk;
    } catch (e: any) { artErr._run = String(e?.message || e).slice(0, 80); }
    st.artJ ||= {};
    c.jLinks = [];
    // Een later ontdekte blokkade werkt meteen door in de gepubliceerde kaart, ook voor routinekaarten.
    const vervangen = new Map<any, any>();
    const oorspronkelijk = new Map<MC, any>();
    for (const m of mc) if (m.item) oorspronkelijk.set(m, m.item);
    for (const lijst of [items, statItems]) for (let n = 0; n < lijst.length; n++) {
      const i = lijst === statItems ? beveiligItem(lijst[n]) : lijst[n];
      lijst[n] = i;
      if (i.alleenLink) continue;
      const bronnen: any[] = i.bronnen || [];
      const nieuwBlok = bronnen.filter((b) => !b.alleenLink && bronGeblokkeerd(st, b.href));
      if (!nieuwBlok.length) continue;
      // Zonder vastgelegde herkomst weten we niet of de geblokkeerde bron is gebruikt.
      const cluster = (c.clusters || []).find((k) => k.c.some((b) => bronnen.some((x) => normLink(x.href) === normLink(b.href))));
      const som = cluster ? c.sumOf?.(cluster) : null;
      let feiten: string[] | undefined = Array.isArray(i.feiten) ? i.feiten : som?.feiten;
      if (!feiten) {
        for (const b of bronnen) {
          const id = st.links?.[normLink(b.href)];
          const oud = id ? st.sums?.[id] : undefined;
          if (oud && oud.kop === i.kop && oud.ai === i.ai) { feiten = oud.feiten; break; }
        }
      }
      const links = new Set(nieuwBlok.map((b) => normLink(b.href)));
      const geraakt = feiten ? feiten.some((l) => links.has(l)) : true;
      if (geraakt) {
        lijst[n] = maakAlleenLink({ ...i, bronnen: bronnen.map((b) => links.has(normLink(b.href)) ? { site: b.site, href: b.href, alleenLink: true } : b) });
        c.bronIngetrokken = true;
      } else {
        lijst[n] = { ...i, broncontrole: 1, bronnen: bronnen.map((b) => links.has(normLink(b.href)) ? { site: b.site, href: b.href, alleenLink: true } : b) };
      }
      vervangen.set(i, lijst[n]);
    }
    // Routinekaarten waarvan de bron nog niet is gecontroleerd, blijven verborgen tot de volgende controle.
    const wachtend = new Set<any>();
    const wachtLinks = new Set<string>();
    if (c.broncontroleVooraf) {
      for (let n = statItems.length - 1; n >= 0; n--) {
        const i = statItems[n];
        if (!i || i.alleenLink || !Array.isArray(i.bronnen)) continue;
        const open = i.bronnen.filter((b: any) => {
          if (!b || b.alleenLink || typeof b.href !== "string") return false;
          const l = normLink(b.href);
          if (Array.isArray(i.feiten) && !i.feiten.includes(l)) return false;
          const u = externeUrl(b.href);
          if (!u || /(^|\.)(instagram\.com|youtube\.com|youtu\.be|x\.com|twitter\.com)$/i.test(new URL(u).hostname)) return false;
          return !bronGeblokkeerd(st, b.href) && !(l in st.art!);
        });
        if (!open.length) continue;
        for (const b of open) wachtLinks.add(normLink(b.href));
        wachtend.add(i);
        statItems.splice(n, 1);
      }
    }
    c.bronnenOngecontroleerd = [...wachtLinks];

    // De verdieping gebruikt dezelfde, bijgewerkte kaarten.
    for (let n = mc.length - 1; n >= 0; n--) {
      const m = mc[n];
      const oud = oorspronkelijk.get(m);
      const bronItem = oud || m.routineItem;
      const huidig = bronItem ? vervangen.get(bronItem) || bronItem : undefined;
      if (huidig && wachtend.has(huidig)) {
        mc.splice(n, 1);
        continue;
      }
      if (huidig?.alleenLink) {
        delete st.diep[m.key];
        mc.splice(n, 1);
        continue;
      }
      if (huidig) {
        m.kop = huidig.kop;
        m.kort = [huidig.ai, huidig.samenvatting].filter(Boolean).join(" ");
        m.bronnen = huidig.bronnen || [];
        if (oud) m.item = huidig;
      } else if (m.bronnen.some((b: any) => !b.alleenLink && bronGeblokkeerd(st, b.href))) {
        delete st.diep[m.key];
        mc.splice(n, 1);
      }
    }
    const behouden = new Set(mc);
    for (let n = mOrde.length - 1; n >= 0; n--) if (!behouden.has(mOrde[n])) mOrde.splice(n, 1);
    if (c.bronIngetrokken) {
      // Eerdere dag- en rubriekoverzichten kunnen de ingetrokken feiten bevatten.
      delete st.kort;
      delete st.kortHash;
      delete st.kortAt;
    }
    const artVan = (m: MC) => artLinks(m).filter((b) => !verzamelUrl(b.href)).map((b) => ({ ...b, al: st.art![normLink(b.href)] || [] })).filter((b) => b.al.join(" ").length >= 300);
    // AI-uitleg: alleen in trap 1 en onder 65% van het dagbudget (nieuws en video-samenvattingen gaan voor),
    // per run een eerlijk deel van wat er tot die grens over is (min 120, max 700 neuronen).
    c.vidN = await leesVid(); // video-samenvattingen lopen door tijdens deze run; niet met de waarde van het begin rekenen
    const diepGrens = 0.65 * BUDGET;
    const diepRun = runPlafonds(0, runsLeft, interval).diepRun(diepGrens - used());
    c.diepRun = diepRun;
    const diepStart = usage.neurons;
    c.diepNieuw = 0;
    c.diepStop = "";
    const diepVeilig = (m: MC) => {
      const d = st.diep![m.key];
      if (!d) return false;
      if (d.broncontrole === 1) return (d.feiten || []).every((l) => !st.bronGeblokkeerd?.[l] && !bekendeBlokkade("https://" + l));
      // Oude uitleg zonder herkomstcontrole niet opnieuw gebruiken.
      return false;
    };
    for (const m of mc) if (st.diep![m.key] && !diepVeilig(m)) delete st.diep![m.key];
    const diepTodo = zonderUitleg(mOrde.filter((m) => !m.item?.alleenLink), st.diep!).filter((m) => artVan(m).length);
    const dGroepen: MC[][] = [];
    for (let i = 0; i < diepTodo.length; i += 2) dGroepen.push(diepTodo.slice(i, i + 2));
    const doDiep = async (g: MC[]) => {
      // Met Groq-sleutel gaat de uitleg via Groq (geen neuronen), ook als Cloudflare op is.
      if (c.tijdelijk || !env.GROQ_API_KEY && (!env.AI || c.quotaOut || tier() !== 1 || used() >= diepGrens)) { c.diepStop ||= "dagbudget"; return; }
      if (!env.GROQ_API_KEY && usage.neurons - diepStart >= diepRun) { c.diepStop ||= "run-budget"; return; }
      try {
        usage.llm!.groqEerst = true;
        const res = await verdiep(env.AI, model, g.map((m, i) => {
          const bs = artVan(m);
          const per = Math.floor(3600 / bs.length);
          return { id: i + 1, kop: m.kop, kort: m.kort.slice(0, 500), bronnen: bs.map((b) => ({ site: b.site, tekst: b.al.join(" ").slice(0, Math.min(2000, per)) })) };
        }), usage);
        modelsUsed.add(model);
        g.forEach((m, i) => { const d = res.get(i + 1); if (d) { st.diep![m.key] = { ...d, at: now, broncontrole: 1, feiten: artVan(m).map((b) => normLink(b.href)) }; c.diepNieuw++; } });
      } catch (e: any) {
        telAanroepFout(usage, e);
        await aiFoutAf(e);
      }
      await cfStand();
    };
    for (const groep of dGroepen) await doDiep(groep);
    usage.llm!.groqEerst = false;
    const diepN = usage.neurons - diepStart;
    c.diepN = diepN;
    // "meer" per bericht: alleen AI-uitleg + kernpunten per bron. Zonder AI-uitleg geen entry: nooit letterlijke uitgeverstekst bewaren of serveren.
    const meer: Record<string, any> = {};
    c.meer = meer;
    for (const m of mc) {
      const d = m.bronnen.some((b) => verzamelUrl(b.href)) ? undefined : st.diep[m.key];
      const href = (site: string) => m.bronnen.find((b) => b.site === site)?.href || "";
      if (d && !m.item?.alleenLink && diepVeilig(m)) meer[m.key] = { uitleg: d.uitleg, perBron: d.perBron.map((b) => ({ ...b, href: href(b.site) })), broncontrole: 1 };
      if (meer[m.key] && m.item) m.item.meer = m.key;
    }
    const meerKeys = Object.keys(meer);
    c.meerKeys = meerKeys;
    // artikeltekst niet langer bewaren dan nodig (state blijft klein): alleen voor berichten die nu getoond worden
    const nuLinks = new Set([...mc.flatMap((m) => m.bronnen.map((b) => normLink(b.href))), ...(c.clusters || []).flatMap((k) => alleBronnen(k).map((b) => normLink(b.href))), ...[...wachtend].flatMap((i: any) => (i.bronnen || []).map((b: any) => normLink(b?.href || "")))]);
    for (const l of Object.keys(st.art)) if (!nuLinks.has(l)) { delete st.art[l]; delete st.artJ[l]; }
    for (const k of Object.keys(st.diep)) if (!mGezien.has(k) && now - st.diep[k].at > 6 * 3600e3) delete st.diep[k];
}

export async function kort(c: RunCtx) {
    const { aiFoutAf, cfStand, env, force, items, modelNu, now, runBudget, st, statItems, tier, usage } = c;
    // ---- In het kort (één keer per run, alleen als de berichten veranderd zijn)
    const lijst = [...items.filter((i) => !i.ruw), ...statItems].filter((i) => !i.alleenLink).slice(0, 70);
    const order = ["nl", "buitenland", "voetbal", "f1", "auto", "sport", "tech", "haarlem", "showbizz"];
    const lines = order.flatMap((c) => lijst.filter((i) => i.cat === c).slice(0, c === "nl" ? 22 : 10)).map((i) => `${i.cat}: ${i.kop} — ${i.ai}`);
    const kh = await hash(lines.join("\n"));
    if (st.overzichtIngetrokken) {
      c.bronIngetrokken = true;
      delete st.kort;
      delete st.kortHash;
      delete st.kortAt;
      delete st.overzichtIngetrokken;
    }
    c.kort = herstelTekst(st.kort || "");
    if (c.bronIngetrokken) c.kort = lijst.slice(0, 3).map((i) => i.ai).filter(Boolean).join(" "); // al opgeslagen, afgebroken tekst nooit hergebruiken (#2612)
    // trap 1: elke keer als het nieuws verandert; trap 2: klein model, hooguit elke 3 uur; trap 3+: niet meer
    const kortMag = kortToegestaan(st.kortAt, now, force) && (tier() === 1 || (tier() === 2 && now - (st.kortAt || 0) > 3 * 3600e3));
    if ((kh !== st.kortHash || force) && lines.length && !c.quotaOut && kortMag) {
      try { const k = await inHetKort(env.AI, modelNu(), lines, usage); if (k.length > 40) st.kortAt = now; if (k.length > 40) { c.kort = k; st.kort = k; st.kortHash = kh; } } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); }
      await cfStand();
    }

    // Taboverzichten volgen de berichtsamenvattingen en gebruiken alleen resterend budget.
    const tabItems = [...items, ...statItems.map(herindeel)].filter((i) => !i.alleenLink);
    const tabSam: Record<string, any> = {};
    c.tabSam = tabSam;
    const tabs = [...new Set(tabItems.map((i) => i.cat as string))];
    for (const tab of tabs) {
      const berichten = tabItems.filter((i) => i.cat === tab);
      if (!berichten.length) continue;
      const route = tabAiRoute(tier(), c.quotaOut || c.runCapped || usage.neurons >= runBudget, !!c.tijdelijk, !!env.AI, !!(env.GROQ_API_KEY || env.MISTRAL_API_KEY));
      if (route === "extern") usage.llm!.cloudflare = false;
      const maak = route !== "geen" ? async () => {
        const voor = Object.fromEntries(Object.entries(usage.aanbieders || {}).map(([k, v]) => [k, v.inTok + v.outTok]));
        try {
          const tekst = await tabTekst(env.AI, modelNu(), berichten, usage);
          const bron = Object.keys(usage.aanbieders || {}).find((k) => (usage.aanbieders![k].inTok + usage.aanbieders![k].outTok) > (voor[k] || 0)) || "ai";
          return { tekst, bron };
        } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); throw e; }
        finally { await cfStand(); }
      } : undefined;
      const resultaat = await maakTabSam(env.NIEUWS, tab, berichten, now, maak, !!c.bronIngetrokken, st.overzichtRevisie);
      tabSam[tab] = resultaat.sam;
    }
}

/** Opgeslagen AI-weertekst alleen hele zinnen; onherstelbaar (herstelTekst = "") dan blijft de KNMI-verwachting staan (#2612). */
export const opgeslagenWeer = (bewaard: string | undefined, knmi: string): string => (bewaard && herstelTekst(bewaard)) || knmi;

export async function weer(c: RunCtx) {
    const { A, R, aiFoutAf, cfStand, dOut, env, fv, modelNu, now, opslag, polHref, runBudget, st, tier, usage, ytIds, ytKanaalBlokkades } = c;
    // ---- weer
    const W = buildWeer(R.get(BR_URL)?.json, R.get(OM_URL)?.json, R.get(KNMI_VERW)?.text || null, A.iso, A.hhmm);
    c.W = W;
    if (W.knmiTekst) {
      const wh = await hash("nl:" + W.knmiTekst); // "nl:" = landelijke prompt; ververst een oude Haarlem-tekst eenmalig
      if (wh !== st.weerHash && !c.quotaOut && tier() <= 2) {
        try { const t = await simpelWeer(env.AI, modelNu(), W.knmiTekst, usage); if (t.length > 30 && !isPromptEcho(t)) { st.weerTxt = t; st.weerHash = wh; } } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); }
        await cfStand();
      }
      if (st.weerTxt && isPromptEcho(st.weerTxt)) { st.weerTxt = undefined; st.weerHash = undefined; } // eerder bewaarde prompt-echo (#378) niet hergebruiken
      if (st.weerHash === wh && st.weerTxt) W.weer.verwachting = opgeslagenWeer(st.weerTxt, W.weer.verwachting); // idem: ook uit de opslag alleen hele zinnen, nooit lege tekst over de KNMI-verwachting
    }

    const ytGeblokkeerd = ytBlokkades(ytIds, ytKanaalBlokkades, st.ytEmbed!);
    c.ytGeblokkeerd = ytGeblokkeerd;
    const ytGeblokkeerdSet = new Set(ytGeblokkeerd);
    const ytToegestaan = (v: Video) => videoToegestaan(ytVideoId(v), ytGeblokkeerdSet, st.ytEmbed!);
    c.ytToegestaan = ytToegestaan;
    const ytWeggelaten = dOut.filter((v) => !ytToegestaan(v)).length + fv.filter((v) => !ytToegestaan(v)).length;
    c.ytWeggelaten = ytWeggelaten;
    dOut.splice(0, dOut.length, ...dOut.filter(ytToegestaan));
    fv.splice(0, fv.length, ...fv.filter(ytToegestaan));
    // Shorts en Journaals apart, elk met een eigen plafond (anders drukken de Shorts de journaals weg)
    // Geen dubbele filmpjes: zelfde video-id/clip op meerdere platforms, tracking-parameters, bijna-gelijke titels.
    // Beste kopie blijft (in de site afspeelbaar, beste kwaliteit, populairst); wat al bij Dumpert staat valt hier weg.
    const dD = dedupVideos(dOut as any[]);
    c.dD = dD;
    dOut.splice(0, dOut.length, ...(dD.list as any[]));
    const dF = dedupVideos(fv.filter((v) => vanVandaag(v._pub, now)).map((v) => ({ ...v, _pub: publicatieTijd(v._pub, now)! })).sort((a, b) => (b._score || 0) - (a._score || 0)).map((v) => ({ ...v, soort: soortVan(v) })), dOut);
    c.dF = dF;
    const uniek = dF.list;
    const fKeuze = selecteerFilmpjes(uniek);
    // Onderwerpgroep per filmpje (#459): alleen nieuwe filmpjes naar de AI, één call per run, bewaard in DO-opslag (geen KV); zonder budget geldt de kanaalregel (niet bewaard)
    const fgRoute = tabAiRoute(tier(), c.quotaOut || c.runCapped || usage.neurons >= runBudget, !!c.tijdelijk, !!env.AI, !!(env.GROQ_API_KEY || env.MISTRAL_API_KEY));
    const fg = await groepeerFilmpjes(fKeuze as FilmIn[], leesOpslag(await opslag.get("filmgroep").catch(() => { console.error("filmgroep lezen mislukt"); return undefined; })), now, fgRoute !== "geen", async (nieuw) => {
      if (fgRoute === "extern") usage.llm!.cloudflare = false;
      try { return await deelIn(env.AI, modelNu(), nieuw, usage); } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); throw e; } finally { await cfStand(); }
    }, (v) => (polHref.has(v.href) ? "Politiek" : undefined));
    c.fg = fg;
    if (fg.gewijzigd) await opslag.put("filmgroep", fg.opslag).catch(() => console.error("filmgroep schrijven mislukt"));
    const fOut = fKeuze
      .map(({ _score, _pub, ...v }: any) => { const groep = fg.groepen.get(groepSleutel(v.href)); delete v._k; return { ...v, groep, t: _pub, tijd: hhmm(_pub) }; });
    c.fOut = fOut;
}
