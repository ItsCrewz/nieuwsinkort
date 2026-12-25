import { dagLlm, verifieerDag } from "./dagverificatie";
import type { RunCtx } from "./run-ctx";
import { linkId } from "../../src/artikelid";
import { heeftBruikbaarBeeld, uniekeBeelden } from "../../src/beeld";
import { isNL } from "../../src/bronlink";
import { begrensOg } from "../../src/kv";
import { relevantePunten, verzamelUrl } from "../../src/puntenrelevantie";
import { isBuitenland } from "../../src/regio";
import { nieuwsteTijd, publicatieTijd, vanVandaag } from "../../src/vandaag";
import { hhmm } from "./basis";
import { eenPerUitgever, normLink } from "./cluster";
import { extractief } from "./extractief";
import { Job, Res, haalArtikelBatches } from "./ophalen";
import { ogVers, ruimOg, type OgCache } from "./opslag";
import { sportCatItem } from "./sportcat";
import { ontdubbelSport } from "./sportdubbel";
import { ytControleMag } from "./tier";
import { externeUrl } from "./url";
import { DUMPERT_URL, YT_NIEUWS, ruimYtCache, type Video, type YtDiag, ytCombineer, ytGeblokkeerdeShorts, ytNieuweControles, ytUrl, ytVideoId } from "./videos";
import { isWeigering } from "./weigering";

export async function filmpjes(c: RunCtx) {
    const { R, bronTier, insta, now, srcFeeds, st, stat, xj } = c;
    // ---- filmpjes + dumpert
    let dumpert = (R.get(DUMPERT_URL)?.videos || []) as (Video & { _pub: number })[];
    dumpert = dumpert.filter((v) => vanVandaag(v._pub, now)).slice(0, 25);
    const statD = new Map<string, any>((stat?.dumpert || []).map((v: any) => [v.href, v]));
    const kortAi = (s: string) => (s.length > 140 ? s.slice(0, 137).replace(/\s+\S*$/, "") + "…" : s);
    const dOut = dumpert.map(({ _score, _pub, ...v }) => ({ ...v, t: publicatieTijd(_pub, now), tijd: hhmm(publicatieTijd(_pub, now)!), ai: statD.get(v.href)?.ai || kortAi(v.ai) }));
    c.dOut = dOut;
    const fv: Video[] = [];
    c.fv = fv;
    for (const [naam, cid] of Object.entries(YT_NIEUWS)) for (const v of R.get(ytUrl(cid))?.videos || []) fv.push({ ...v, ai: kortAi(v.ai), ...({ _k: naam } as any) });
    for (const j of insta) for (const v of R.get(j.url)?.videos || []) fv.push(v);
    for (const j of xj) for (const v of R.get(j.url)?.videos || []) if (v.embed) fv.push({ ...v, ai: kortAi(v.ai) });
    // YouTube-kanalen van partijen/overheid (bronnen.json, Politiek): max 2 per kanaal
    const polHref = new Set<string>();
    c.polHref = polHref; // kanalen uit de rubriek Politiek: terugvalgroep van de filmpje-indeling (#459)
    for (const f of srcFeeds) if (f.g === "politiek") for (const u of f.urls) if (/youtube\.com\/feeds/.test(u)) for (const v of (R.get(u)?.videos || []).slice(0, 2)) { polHref.add(v.href); fv.push({ ...v, ai: kortAi(v.ai) }); }
    const ytIds = [...new Set([...dOut, ...fv, ...(stat?.filmpjes || []), ...(stat?.dumpert || [])].map(ytVideoId).filter((id): id is string => !!id))];
    c.ytIds = ytIds;
    const ytKanaalBlokkades = ytGeblokkeerdeShorts(fv);
    c.ytKanaalBlokkades = ytKanaalBlokkades;
    const ytNieuw = ytNieuweControles(ytIds.filter((id) => !ytKanaalBlokkades.includes(id)), st.ytEmbed!);
    c.ytControles = 0;
    const ytDiag: YtDiag[] = [];
    c.ytDiag = ytDiag;
    const voegYtToe = (batches: Job[][]) => {
      if (!ytControleMag(bronTier)) return;
      for (const b of batches) {
        // Reserveer per controle ook ruimte voor een eventuele consent-herpoging.
        const aantal = Math.min(ytNieuw.length - c.ytControles, Math.floor((50 - b.length) / 3));
        for (const id of ytNieuw.slice(c.ytControles, c.ytControles + aantal)) {
          b.push({ url: `https://www.youtube-nocookie.com/embed/${id}`, kind: "ytembed" }, { url: `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`, kind: "ytoembed" });
        }
        c.ytControles += aantal;
      }
    };
    c.voegYtToe = voegYtToe;
    const verwerkYt = (rs: Res[]) => {
      for (const id of ytNieuw.slice(0, c.ytControles)) {
        const embed = rs.find((r) => r.url === `https://www.youtube-nocookie.com/embed/${id}`);
        const oembed = rs.find((r) => r.url === `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`);
        if (!embed && !oembed) continue;
        const diag = ytCombineer(id, embed, oembed);
        ytDiag.push(diag);
        st.ytEmbed![id] = { geblokkeerd: diag.uitkomst === "onbekend" ? null : diag.uitkomst === "geblokkeerd", at: now };
      }
      st.ytEmbed = ruimYtCache(st.ytEmbed, now);
    };
    c.verwerkYt = verwerkYt;
}

export async function fotos(c: RunCtx) {
    const { buitenL, env, firstSentence, now, opslag, shown, since, st, sumOf, verwerkYt, voegYtToe } = c;
    // ---- foto's: uit de feeds; ontbreekt die bij een bron, dan og:image van het artikel (gecachet 3 dagen in DO-opslag, niet in KV)
    const ogLinks = begrensOg(shown.flatMap((k) => k.c.filter((c) => !heeftBruikbaarBeeld(c.img) && !/instagram\.com|youtube\.com|youtu\.be|x\.com|twitter\.com/.test(c.href)).slice(0, 3).map((c) => c.href).filter((h) => externeUrl(h) !== null)));
    c.ogLinks = ogLinks;
    const ogSl = (u: string) => normLink(u).slice(0, 500);
    let ogCache: OgCache = {};
    try { ogCache = (await opslag.get<OgCache>("ogcache")) || {}; } catch { console.error("ogcache lezen mislukt"); }
    // alleen onbekende (of verlopen) links naar de Fetchers; per genormaliseerde link één keer
    const ogOnbekend = [...new Map(ogLinks.filter((u) => !ogVers(ogCache, ogSl(u), now)).map((u) => [ogSl(u), u])).values()];
    c.ogOnbekend = ogOnbekend;
    const og = new Map<string, string>();
    const ogB: Job[][] = [];
    for (let i = 0; i < ogOnbekend.length; i += 30) ogB.push(ogOnbekend.slice(i, i + 30).map((url) => ({ url, kind: "og" as const })));
    voegYtToe(ogB);
    try {
      const { uit: rs } = await haalArtikelBatches(env, "og", ogB, since);
      verwerkYt(rs);
      // zelfde regels als voorheen: gelukt, 404 en 403 worden gecachet
      const ogSet = new Set(ogOnbekend);
      let nieuwOg = false;
      for (const r of rs) if (ogSet.has(r?.url) && typeof r.text === "string" && (r.ok || r.status === 404 || r.status === 403)) { ogCache[ogSl(r.url)] = [r.text, now]; nieuwOg = true; }
      if (nieuwOg) { ogCache = ruimOg(ogCache, now); await opslag.put("ogcache", ogCache).catch(() => console.error("ogcache schrijven mislukt")); }
    } catch { /* zonder og-foto's verder */ }
    for (const u of ogLinks) { const c = ogVers(ogCache, ogSl(u), now); if (c?.[0]) og.set(u, c[0]); }
    const items: any[] = [];
    c.items = items;
    for (const k of shown) {
      const s = sumOf(k);
      const id = linkId(k.c.map((c) => st.links[normLink(c.href)]).find((x) => x && st.sums[x]) || k.key);
      const buitenland = k.cat === "nl" && isBuitenland({ kop: k.c.map((c) => c.t).join(" "), ai: s?.ai, omschrijving: k.c.map((c) => (c.s || "").slice(0, 300)).join(" "), bronnen: k.c.map((c) => ({ href: c.href, buitenFeed: buitenL.has(normLink(c.href)) })) });
      const laatst = nieuwsteTijd(k.c);
      if (buitenland) k.cat = "buitenland";
      const bron = eenPerUitgever(k.c.map((c) => ({ site: c.site, href: c.href, ft: c.t.slice(0, 200), fd: (c.s || "").slice(0, 300) }))).slice(0, 6); // één link per uitgever (#443)
      const beelden = uniekeBeelden(k.c.flatMap((c) => [c.img, og.get(c.href)]));
      const bb = beelden.length ? { beelden } : {};
      if (s) items.push({ id, cat: k.cat, kop: s.kop, ai: s.ai, samenvatting: s.samenvatting, punten: bron.some((b) => verzamelUrl(b.href)) ? relevantePunten(s.punten, s.kop, s.ai, s.samenvatting) : s.punten, tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true });
      else {
        const desc = (k.c[0].s || k.c[0].t.replace(/\s*(…|\.\.\.)$/, "")).replace(/\s+/g, " ").trim();
        // kop = eerste zin van de post (partijposts hebben geen aparte titel); korte tekst = wat daarna komt, nooit twee keer hetzelfde
        const zin = desc.match(/^.{15,120}?[.!?](\s|$)/)?.[0]?.trim();
        const knip = desc.length > 120 ? desc.slice(0, 117).replace(/\s+\S*$/, "") : desc;
        const kop = zin || (knip.length < desc.length ? knip + "…" : knip);
        const rest = desc.slice((zin || knip).length).replace(/^[\s.!?,:;…-]+/, "");
        const ai = rest ? firstSentence(rest) : "";
        if (k.cat === "politiek") items.push({ id, cat: k.cat, kop, ai, samenvatting: rest.slice(0, 700), punten: [], tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true, ruw: true });
        else items.push({ id, cat: k.cat, ...extractief(k.c[0], isNL(k), bron.some((b: { site: string; href: string }) => /offici[eë]le bekendmakingen/iu.test(b.site) || /officielebekendmakingen\.nl/iu.test(b.href)))!, punten: [], tijd: hhmm(laatst), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true, ruw: true }); // extractief, alle rubrieken; Engels met "(Engels)"
      }
    }
    for (let i = items.length - 1; i >= 0; i--) if (isWeigering(items[i])) items.splice(i, 1);
    items.sort((a, b) => b._t - a._t);
    for (const i of items) delete i._t;
    // Na de AI-stap staat de AI-kop er (bijv. "voetballer"): sport opnieuw bepalen, ook voor items uit eerdere runs; buitenland pas daarna
    for (const i of items) i.cat = sportCatItem(i) || i.cat;
    for (const i of items) if (i.cat === "nl" && isBuitenland({ kop: i.kop, ai: i.ai, omschrijving: i.bronnen.map((b: any) => b.fd || "").join(" "), bronnen: i.bronnen.map((b: any) => ({ ...b, buitenFeed: buitenL.has(normLink(b.href)) })) })) i.cat = "buitenland";
    // Sport kan pas hier samenkomen (heringedeeld na de AI-stap): dezelfde race in meerdere clusters samenvoegen (#440)
    { const dagCache = c.st.dagOordelen || {}; const dagItems = await verifieerDag(items, { vraag: dagLlm(env.AI, c.model, c.usage), cache: dagCache, nu: now }); if (Object.keys(dagCache).length && !c.st.dagOordelen) c.st.dagOordelen = dagCache; if (dagItems !== items) { items.length = 0; items.push(...dagItems); } }
    { const sd = ontdubbelSport(items); if (sd.samengevoegd) { items.length = 0; items.push(...sd.items); } }
}
