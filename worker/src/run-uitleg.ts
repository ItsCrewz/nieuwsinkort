import { controleerOverzicht, overzichtTerugval } from "./overzicht-verificatie";
import { overzichtGecontroleerd, overzichtMerk } from "../../src/overzicht-merk";
import { vulRoutineBronAan } from "./run-samenvatten";
import type { RunCtx } from "./run-ctx";
import { openKaart } from "../../src/open-kaart";
import { jinaHostToegestaan } from "./jina-hosts";
import { dedupVideos } from "../../src/dedup";
import { verzamelUrl } from "../../src/puntenrelevantie";
import { herindeel } from "../../src/regio";
import { zonderUitleg } from "../../src/uitgebreid";
import { publicatieTijd, vanVandaag } from "../../src/vandaag";
import { inHetKort, isPromptEcho, simpelWeer, telAanroepFout, verdiep } from "./ai";
import { hhmm } from "./basis";
import { kortToegestaan } from "./bundel";
import { normLink } from "./cluster";
import { bronSleutel } from "../../src/uitgever";
import { deelIn, groepSleutel, groepeerFilmpjes, leesOpslag, type FilmIn } from "./filmgroep";
import { Job, Res, haalArtikelBatches } from "./ophalen";
import type { MC } from "./run-ctx";
import { runPlafonds } from "./runslot";
import { hash } from "./state";
import { bronTekstKern, tekstHash } from "./verificatie";
import { artikelTekstCache, verversArtikels } from "./artikel-verversen";
import { vindClusterSum } from "./clusterhash";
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

    const mc: MC[] = [];
    c.mc = mc;
    const mGezien = new Set<string>();
    const pushM = (m: MC) => { if (m.key && !mGezien.has(m.key)) { mGezien.add(m.key); mc.push(m); } };
    for (const i of items) if (!i.alleenLink) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: Date.parse(`${A.iso}T${i.tijd || "00:00"}:00`) || 0, item: i });
    for (const i of statItems) if (!i.alleenLink) pushM({ key: normLink(i.bronnen?.[0]?.href || ""), kop: i.kop, kort: [i.ai, i.samenvatting].filter(Boolean).join(" "), bronnen: i.bronnen || [], t: 0 });
    const hp = (h: string) => { try { const x = new URL(h); return /^https?:$/.test(x.protocol) ? x.hostname + x.pathname : ""; } catch { return ""; /* ongeldige URL */ } };
    // Verschillende uitgevers gaan voor een tweede artikel van dezelfde uitgever; NOS en Nieuwsuur delen een domein, maar zijn aparte bronnen.
    const artKandidaten = (m: MC) => {
      const links = new Set<string>();
      const uniek = m.bronnen.filter((b) => {
        const x = hp(b.href || "");
        if (!(externeUrl(b.href) !== null && x && !SOCIAAL.test(x) && !openKaart({ bronnen: [b] }))) return false;
        const l = normLink(b.href);
        if (links.has(l)) return false;
        links.add(l);
        return true;
      });
      const uitgevers = new Set<string>();
      const eerst: typeof uniek = [], later: typeof uniek = [];
      for (const b of uniek) {
        const u = bronSleutel(b.site || "");
        if (uitgevers.has(u)) later.push(b);
        else { uitgevers.add(u); eerst.push(b); }
      }
      return [...eerst, ...later];
    };
    const artLinks = (m: MC) => artKandidaten(m).slice(0, 3);
    // nieuwste/meeste bronnen eerst; max 120 nieuwe artikelen per run (4 Fetcher-DO's x 30)
    const mOrde = [...mc].sort((a, b) => b.bronnen.length - a.bronnen.length || b.t - a.t);
    const nodig = [...new Set(mOrde.flatMap((m) => artLinks(m).map((b) => b.href)).filter((h) => !(normLink(h) in st.art!)))].slice(0, 120);
    c.nodig = nodig;
    const artB: Job[][] = [];
    for (let i = 0; i < nodig.length; i += 30) artB.push(nodig.slice(i, i + 30).map((url) => ({ url, kind: "art" as const })));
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
        st.art[normLink(r.url)] = al;
        (st.artAt ||= {})[normLink(r.url)] = now;
        if (al.join(" ").length >= 300) c.artOk++;
        else { mis.push(r.url); const h = hp(r.url).split("/")[0].replace(/^www\./, ""); artErr[h] = r.ok ? "geen tekst (betaalmuur?)" : r.err || `HTTP ${r.status}`; }
      }
      c.artFout += artRs.length - c.artOk;
    } catch (e: any) { artErr._run = String(e?.message || e).slice(0, 80); }
    // tweede poging via r.jina.ai voor links zonder tekst (geweigerd/betaalmuur), elk maar één keer;
    // max 15 per run (gratis limiet 20/min), nieuwste/meeste bronnen eerst
    st.artJ ||= {};
    const jinaRest = Math.max(0, Math.min(15, 20 - (c.jinaGebruikt || 0)));
    const jLinks = jinaRest > 0 ? [...new Set(mOrde.flatMap((m) => artLinks(m).map((b) => b.href)).filter((h) => { const l = normLink(h); return jinaHostToegestaan(h) && l in st.art! && st.art![l].join(" ").length < 300 && !st.artJ![l]; }))].slice(0, jinaRest) : [];
    c.jLinks = jLinks;
    if (jLinks.length) {
      c.jinaGebruikt = (c.jinaGebruikt || 0) + jLinks.length;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 130_000);
      try {
        const resp = await env.FETCHER.get(env.FETCHER.idFromName("artj")).fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: jLinks.map((url) => ({ url, kind: "artj" })), since }), signal: ac.signal });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const rj = (await resp.json()) as Res[];
        if (!Array.isArray(rj)) throw new Error("ongeldige Jina-respons");
        for (const r of rj) {
          if (!r || typeof r !== "object" || typeof r.url !== "string" || (r.json != null && !Array.isArray(r.json))) continue;
          const l = normLink(r.url);
          st.artJ[l] = 1;
          (st.artAt ||= {})[l] = now;
          const al: string[] = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
          if (al.join(" ").length >= 300) { st.art[l] = al; c.artJina++; }
          else { const h = hp(r.url).split("/")[0].replace(/^www\./, ""); artErr[`jina:${h}`] = r.ok ? "geen tekst" : r.err || `HTTP ${r.status}`; }
        }
      } catch (e: any) { artErr._jina = String(e?.message || e).slice(0, 80); }
      finally { clearTimeout(timer); }
    }
    // Zelfstandige aanroep van deze fase: ook dan gecachete artikelen verversen.
    // In de normale run is dit al vóór het samenvatten gebeurd.
    if (!c.herberekenTodo) await verversArtikels(c);

    // De eerste opgehaalde artikeltekst is het uitgangspunt voor latere bronwijzigingen.
    for (const k of c.clusters || []) {
      let s: (typeof st.sums)[string] | null = null;
      for (const b of k.c) { const id = st.links?.[normLink(b.href)]; if (id && st.sums?.[id]) { s = st.sums[id]; break; } }
      if (!s && st.hashes && st.sums) s = vindClusterSum(st.hashes, st.sums, k.c[0].t, k.cat, now);
      if (!s?.bronVersie) continue;
      for (const b of k.c.slice(0, 3)) {
        if (verzamelUrl(b.href)) continue;
        const l = normLink(b.href), id = tekstHash(l), a = artikelTekstCache(st, l);
        if (a && !(id in s.bronVersie.art)) s.bronVersie.art[id] = bronTekstKern(a);
      }
    }
    // Vervang onleesbare bronnen door latere bronnen, alleen voor berichten zonder gecachete uitleg.
    // Eén aanvullende ronde, directe openbare fetches, binnen dezelfde limiet van 120 artikelen per run en 3 bronnen per bericht.
    const leesbaar = (b: MC["bronnen"][number]) => {
      const al = st.art![normLink(b.href)];
      return !verzamelUrl(b.href) && Array.isArray(al) && al.join(" ").length >= 300;
    };
    const aanvullend = new Map<MC, MC["bronnen"]>();
    const extra: string[] = [];
    const extraGezien = new Set<string>();
    const ruimte = Math.max(0, 120 - nodig.length);
    const aiMogelijk = !c.tijdelijk && !!(env.GROQ_API_KEY || (env.AI && !c.quotaOut && tier() === 1 && used() < 0.65 * BUDGET));
    for (const m of mOrde) {
      if (st.diep[m.key] || m.bronnen.some((b) => verzamelUrl(b.href))) continue;
      const eerste = artLinks(m);
      let vrij = eerste.filter((b) => normLink(b.href) in st.art! && !leesbaar(b)).length;
      if (!vrij) continue;
      const gekozen: MC["bronnen"] = [];
      // Eerst al gelezen tekst, daarna bronnen die normaal direct leesbaar zijn (zonder Jina).
      const rang = (b: MC["bronnen"][number]) => leesbaar(b) ? 0 : jinaHostToegestaan(b.href) ? 2 : 1;
      const later = artKandidaten(m).slice(3).sort((x, y) => rang(x) - rang(y));
      for (const b of later) {
        if (!vrij) break;
        const l = normLink(b.href);
        if (leesbaar(b)) { gekozen.push(b); vrij--; continue; }
        if (l in st.art! || !aiMogelijk) continue;
        if (!extraGezien.has(l)) {
          if (extra.length >= ruimte) continue;
          extraGezien.add(l);
          extra.push(b.href);
        }
        gekozen.push(b);
        vrij--;
      }
      if (gekozen.length) aanvullend.set(m, gekozen);
    }
    if (extra.length) {
      c.nodig = [...nodig, ...extra];
      const batches: Job[][] = [];
      for (let i = 0; i < extra.length; i += 30) batches.push(extra.slice(i, i + 30).map((url) => ({ url, kind: "art" as const })));
      try {
        const { uit: rs, mislukt } = await haalArtikelBatches(env, "art", batches, since);
        for (const i of mislukt) {
          c.artFout += batches[i].length;
          artErr["batch-aanvulling" + i] = "fetcher-batch mislukt (" + batches[i].length + " artikelen)";
        }
        for (const r of rs) {
          if (!r || !extraGezien.has(normLink(r.url))) continue;
          const al = Array.isArray(r.json) ? r.json.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
          st.art[normLink(r.url)] = al;
          if (al.join(" ").length >= 300) c.artOk++;
          else {
            c.artFout++;
            const h = hp(r.url).split("/")[0].replace(/^www\./, "");
            artErr[h] = r.ok ? "geen tekst (betaalmuur?)" : r.err || "HTTP " + r.status;
          }
        }
      } catch (e: any) { artErr._aanvulling = String(e?.message || e).slice(0, 80); }
    }
    vulRoutineBronAan(c);

    const artVan = (m: MC) => [...artLinks(m), ...(aanvullend.get(m) ?? [])].filter((b) => !verzamelUrl(b.href)).map((b) => ({ ...b, al: st.art![normLink(b.href)] || [] })).filter((b) => b.al.join(" ").length >= 300).slice(0, 3);
    // AI-uitleg: alleen in trap 1 en onder 65% van het dagbudget (nieuws en video-samenvattingen gaan voor),
    // per run een eerlijk deel van wat er tot die grens over is (min 120, max 700 neuronen).
    c.vidN = await leesVid(); // video-samenvattingen lopen door tijdens deze run; niet met de waarde van het begin rekenen
    const diepGrens = 0.65 * BUDGET;
    const diepRun = runPlafonds(0, runsLeft, interval).diepRun(diepGrens - used());
    c.diepRun = diepRun;
    const diepStart = usage.neurons;
    c.diepNieuw = 0;
    c.diepStop = "";
    const diepTodo = zonderUitleg(mOrde, st.diep!).filter((m) => !openKaart(m) && artVan(m).length);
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
        g.forEach((m, i) => {
          const d = res.get(i + 1);
          if (!d) return;
          // Koppel de punten aan het artikel dat de AI daadwerkelijk kreeg, ook bij meerdere artikelen van dezelfde uitgever.
          const bs = artVan(m);
          const perBron = d.perBron.map((b) => {
            const bron = bs.find((x) => x.site === b.site);
            const eerste = m.bronnen.find((x) => x.site === b.site);
            return bron && eerste?.href !== bron.href ? { ...b, href: bron.href } : b;
          });
          st.diep![m.key] = { ...d, perBron, at: now };
          c.diepNieuw++;
        });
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
      const d = openKaart(m) || m.bronnen.some((b) => verzamelUrl(b.href)) ? undefined : st.diep[m.key];
      const href = (site: string) => m.bronnen.find((b) => b.site === site)?.href || "";
      if (d) meer[m.key] = { uitleg: d.uitleg, perBron: d.perBron.map((b) => {
        const opgeslagen = b.href ? m.bronnen.find((x) => x.href === b.href && x.site === b.site) : undefined;
        return { ...b, href: opgeslagen?.href || href(b.site) };
      }) };
      if (meer[m.key] && m.item) m.item.meer = m.key;
    }
    const meerKeys = Object.keys(meer);
    c.meerKeys = meerKeys;
    // artikeltekst niet langer bewaren dan nodig (state blijft klein): alleen voor berichten die nu getoond worden
    const nuLinks = new Set(mc.flatMap((m) => m.bronnen.map((b) => normLink(b.href))));
    // Terugvalkaarten behouden hun brontekst voor een volgende controle.
    for (const i of items) if (i.alleenLink) for (const b of i.bronnen || []) nuLinks.add(normLink(b.href || ""));
    const openLinks = new Set((c.cands || []).filter((b) => openKaart({ bronnen: [b] })).map((b) => normLink(b.href)));
    for (const l of Object.keys(st.art)) if (!nuLinks.has(l) && !openLinks.has(l)) { delete st.art[l]; delete st.artJ[l]; }
    if (st.artAt) for (const l of Object.keys(st.artAt)) if (!(l in st.art)) delete st.artAt[l];
    for (const k of Object.keys(st.diep)) if (!mGezien.has(k) && now - st.diep[k].at > 6 * 3600e3) delete st.diep[k];
}

export async function kort(c: RunCtx) {
    const { aiFoutAf, cfStand, env, force, items, modelNu, now, runBudget, st, statItems, tier, usage } = c;
    // ---- In het kort (één keer per run, alleen als de berichten veranderd zijn)
    const lijst = [...items.filter((i) => !i.ruw), ...statItems].filter((i) => !i.alleenLink && !openKaart(i)).slice(0, 70);
    const order = ["nl", "buitenland", "voetbal", "f1", "auto", "sport", "tech", "haarlem", "showbizz"];
    const lines = order.flatMap((c) => lijst.filter((i) => i.cat === c).slice(0, c === "nl" ? 22 : 10)).map((i) => `${i.cat}: ${i.kop} — ${i.ai}`);
    const kh = await hash(lines.join("\n"));
    const dagBron = lines.join("\n");
    const dagItems = order.flatMap((cat) => lijst.filter((i) => i.cat === cat).slice(0, cat === "nl" ? 22 : 10));
    const dagTerugval = overzichtTerugval(dagItems);
    const bewaarKort = (tekst: string, basis: string[]) => {
      st.kort = tekst; st.kortHash = kh;
      st.kortGeverifieerd = overzichtMerk(tekst);
      st.kortBasis = basis.map((l) => overzichtMerk(l));
    };
    const wisKort = () => {
      st.kort = ""; delete st.kortGeverifieerd; delete st.kortBasis; delete st.kortHash;
      c.kort = dagTerugval;
    };
    c.kort = herstelTekst(st.kort || ""); // al opgeslagen, afgebroken tekst nooit hergebruiken (#2612)
    let kortGecontroleerd = overzichtGecontroleerd(c.kort, st.kortGeverifieerd);
    const huidigeRegels = new Set(lines.map((l) => overzichtMerk(l)));
    // Verdwenen of gewijzigde berichten: het oude overzicht niet blijven tonen.
    if (kortGecontroleerd && (!Array.isArray(st.kortBasis) || !st.kortBasis.every((l) => huidigeRegels.has(l)))) {
      kortGecontroleerd = false;
      c.kort = "";
      st.kort = "";
      delete st.kortGeverifieerd;
    }
    if (!lines.length) {
      wisKort();
    } else {
      // trap 1: elke keer als het nieuws verandert; trap 2: klein model, hooguit elke 3 uur; trap 3+: niet meer
      const kortMag = kortToegestaan(st.kortAt, now, force) && (tier() === 1 || (tier() === 2 && now - (st.kortAt || 0) > 3 * 3600e3));
      const opnieuw = async (reden: string) => inHetKort(env.AI, modelNu(), lines, usage, reden);
      if ((kh !== st.kortHash || force || !c.kort) && !c.quotaOut && kortMag) {
        try {
          const k = await inHetKort(env.AI, modelNu(), lines, usage);
          st.kortAt = now;
          const goed = k.length > 40 ? await controleerOverzicht(c, k, dagItems, dagBron, opnieuw) : null;
          if (goed) { bewaarKort(goed, lines); c.kort = goed; kortGecontroleerd = true; }
          else { wisKort(); kortGecontroleerd = false; }
        } catch (e) {
          telAanroepFout(usage, e); await aiFoutAf(e);
          if (!kortGecontroleerd) wisKort();
        }
        await cfStand();
      } else if (c.kort && !kortGecontroleerd) {
        // Bestaande cache van vóór de verplichte controle.
        const goed = await controleerOverzicht(c, c.kort, dagItems, dagBron);
        if (goed) { bewaarKort(goed, lines); c.kort = goed; }
        else wisKort();
      } else if (!c.kort) {
        c.kort = dagTerugval;
      }
    }
    c.kortGeverifieerd = c.kort ? overzichtMerk(c.kort) : undefined;

    // Taboverzichten volgen de berichtsamenvattingen en gebruiken alleen resterend budget.
    const tabItems = [...items, ...statItems.map(herindeel)].filter((i) => !i.alleenLink && !openKaart(i));
    const tabSam: Record<string, any> = {};
    c.tabSam = tabSam;
    const tabs = [...new Set(tabItems.map((i) => i.cat as string))];
    for (const tab of tabs) {
      const berichten = tabItems.filter((i) => i.cat === tab);
      if (!berichten.length) continue;
      const route = tabAiRoute(tier(), c.quotaOut || c.runCapped || usage.neurons >= runBudget, !!c.tijdelijk, !!env.AI, !!(env.GROQ_API_KEY || env.MISTRAL_API_KEY));
      if (route === "extern") usage.llm!.cloudflare = false;
      const tabBron = berichten.slice(0, 10).map((i) => i.kop.slice(0, 100) + ": " + (i.ai || "").slice(0, 140)).join("\n");
      const tabInhoud = overzichtMerk(JSON.stringify(berichten.map((i) => [i.cat, i.kop, i.ai || ""])));
      const vorigeFout = st.tabAfgekeurd?.[tab];
      const wacht = !force && !!vorigeFout && vorigeFout.inhoud === tabInhoud && now >= vorigeFout.at && now - vorigeFout.at < 30 * 60e3;
      let gecontroleerd = false;
      const maak = route !== "geen" && !wacht ? async () => {
        const voor = Object.fromEntries(Object.entries(usage.aanbieders || {}).map(([k, v]) => [k, v.inTok + v.outTok]));
        try {
          const tekst = await tabTekst(env.AI, modelNu(), berichten, usage);
          const bron = Object.keys(usage.aanbieders || {}).find((k) => (usage.aanbieders![k].inTok + usage.aanbieders![k].outTok) > (voor[k] || 0)) || "ai";
          return { tekst, bron };
        } catch (e) { telAanroepFout(usage, e); await aiFoutAf(e); throw e; }
        finally { await cfStand(); }
      } : undefined;
      const resultaat = await maakTabSam(env.NIEUWS, tab, berichten, now, maak, {
        controleer: (tekst, opnieuw) => { gecontroleerd = true; return controleerOverzicht(c, tekst, berichten.slice(0, 10), tabBron, opnieuw); },
        ...(maak ? { opnieuw: (reden: string) => tabTekst(env.AI, modelNu(), berichten, usage, reden) } : {}),
        terugval: overzichtTerugval(berichten),
      });
      tabSam[tab] = resultaat.sam;
      // Na een mislukte controle niet elke run opnieuw AI gebruiken voor dezelfde berichten.
      if (resultaat.sam.ai) { if (st.tabAfgekeurd) delete st.tabAfgekeurd[tab]; }
      else if (gecontroleerd) (st.tabAfgekeurd ||= {})[tab] = { inhoud: tabInhoud, at: now };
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
