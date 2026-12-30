import { verseYoutube } from "../../src/youtube-api";
import { openBron, openLicentie } from "../../src/open-bronnen";
import { alleenTekst, licentieBron } from "../../src/primaire-bronnen";
import { anonimiseer, regelVoor, zonderSchuld } from "./primair-regels";
import { namenVanCluster } from "./primair-run";
import { dagLlm, verifieerDag } from "./dagverificatie";
import type { RunCtx } from "./run-ctx";
import { linkId } from "../../src/artikelid";
import { heeftBruikbaarBeeld, uniekeBeelden } from "../../src/beeld";
import { begrensOg } from "../../src/kv";
import { relevantePunten, verzamelUrl } from "../../src/puntenrelevantie";
import { isBuitenland, opgeslagenNederlandsOnderwerp } from "../../src/regio";
import { nieuwsteTijd } from "../../src/vandaag";
import { hhmm } from "./basis";
import { eenPerUitgever, normLink, type Cluster } from "./cluster";
import { Job, Res, haalArtikelBatches } from "./ophalen";
import { ogVers, ruimOg, type OgCache } from "./opslag";
import { sportCatItem } from "./sportcat";
import { ontdubbelSport, sportVergelijker } from "./sportdubbel";
import { ytControleMag } from "./tier";
import { externeUrl } from "./url";
import { YT_NIEUWS, ruimYtCache, type Video, type YtDiag, ytCombineer, ytGeblokkeerdeShorts, ytNieuweControles, ytUrl, ytVideoId } from "./videos";
import { magPubliceren } from "../../src/publicatie";
import { maakControleTerugval } from "../../src/controle-terugval";
import { cacheGroepen, somBuitenFeedlimiet } from "./run-samenvatten";

export async function filmpjes(c: RunCtx) {
    const { R, bronTier, insta, now, srcFeeds, st, stat, xj } = c;
    // Artikelvideo's: eigen API-lijst, nooit RSS-metadata of de AI-keten in.
    c.artikelVideos = [];
    if (c.env.YOUTUBE_API_KEY && c.env.BUDGET_DO) {
      try {
        const kanalen = [...new Set([...Object.values(YT_NIEUWS), ...c.srcFeeds.flatMap((f) => f.urls.flatMap((u) => {
          try { const url = new URL(u); const id = url.hostname === "www.youtube.com" || url.hostname === "youtube.com" ? url.searchParams.get("channel_id") : null; return id ? [id] : []; } catch { return []; }
        }))])];
        const r = await c.env.BUDGET_DO.get(c.env.BUDGET_DO.idFromName("dag")).fetch("https://budget/youtube", { method: "POST", body: JSON.stringify({ kanalen }) });
        if (r.ok) c.artikelVideos = verseYoutube(await r.json());
      } catch { console.error("artikelvideo: API tijdelijk niet beschikbaar"); }
    }
    // ---- filmpjes
    const kortAi = (s: string) => (s.length > 140 ? s.slice(0, 137).replace(/\s+\S*$/, "") + "…" : s);
    const fv: Video[] = [];
    c.fv = fv;
    for (const [naam, cid] of Object.entries(YT_NIEUWS)) for (const v of R.get(ytUrl(cid))?.videos || []) fv.push({ ...v, ai: kortAi(v.ai), ...({ _k: naam } as any) });
    for (const j of insta) for (const v of R.get(j.url)?.videos || []) fv.push(v);
    for (const j of xj) for (const v of R.get(j.url)?.videos || []) if (v.embed) fv.push({ ...v, ai: kortAi(v.ai) });
    // YouTube-kanalen van partijen/overheid (bronnen.json, Politiek): max 2 per kanaal
    const polHref = new Set<string>();
    c.polHref = polHref; // kanalen uit de rubriek Politiek: terugvalgroep van de filmpje-indeling (#459)
    for (const f of srcFeeds) if (f.g === "politiek") for (const u of f.urls) if (/youtube\.com\/feeds/.test(u)) for (const v of (R.get(u)?.videos || []).slice(0, 2)) { polHref.add(v.href); fv.push({ ...v, ai: kortAi(v.ai) }); }
    const ytIds = [...new Set([...fv, ...(stat?.filmpjes || [])].map(ytVideoId).filter((id): id is string => !!id))];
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
    const { env, now, opslag, shown, since, sumOf, verwerkYt, voegYtToe } = c;
    // ---- foto's: uit de feeds; ontbreekt die bij een bron, dan og:image van het artikel (gecachet 3 dagen in DO-opslag, niet in KV)
    const ogLinks = begrensOg(shown.flatMap((k) => k.c.filter((c) => !heeftBruikbaarBeeld(c.img) && !openBron(c.href) && !alleenTekst(c.href) && !/instagram\.com|youtube\.com|youtu\.be|x\.com|twitter\.com/.test(c.href)).slice(0, 3).map((c) => c.href).filter((h) => externeUrl(h) !== null)));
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
    const items = bouwKaarten(c, shown, sumOf, (href) => og.get(href));
    c.items = items;
    // Sport kan pas hier samenkomen (heringedeeld na de AI-stap): dezelfde race in meerdere clusters samenvoegen (#440)
    { const dagCache = c.st.dagOordelen || {}; const dagItems = await verifieerDag(items, { vraag: dagLlm(env.AI, c.model, c.usage), cache: dagCache, nu: now }); if (Object.keys(dagCache).length && !c.st.dagOordelen) c.st.dagOordelen = dagCache; if (dagItems !== items) { items.length = 0; items.push(...dagItems); } }
    { const sd = ontdubbelSport(items); if (sd.samengevoegd) { items.length = 0; items.push(...sd.items); } }
    if (c.cacheKandidaten?.length) {
      const ids = new Set(items.map((i) => i.id));
      c.cacheItems = [];
      for (const groep of cacheGroepen(c)) {
        const kaart = bouwKaarten(c, groep, (k) => somBuitenFeedlimiet(c, k),
          (href) => ogVers(ogCache, ogSl(href), now)?.[0], false).find((i) => !ids.has(i.id));
        if (!kaart) continue;
        ids.add(kaart.id);
        c.cacheItems.push(kaart);
      }
    }
}

function bouwKaarten(c: RunCtx, shown: Cluster[], sumOf: RunCtx["sumOf"], beeldBij: (href: string) => string | undefined, metTerugval = true) {
    const { buitenL, st } = c;
    const items: any[] = [];
    for (const k of shown) {
      const s = sumOf(k);
      if (!s && !metTerugval) continue;
      const id = linkId(k.c.map((c) => st.links[normLink(c.href)]).find((x) => x && st.sums[x]) || k.key);
      const buitenland = k.cat === "nl" && isBuitenland({ kop: k.c.map((c) => c.t).join(" "), ai: s?.ai, omschrijving: k.c.map((c) => (c.s || "").slice(0, 300)).join(" "), samenvatting: s?.samenvatting, bronnen: k.c.map((c) => ({ href: c.href, buitenFeed: buitenL.has(normLink(c.href)) })) });
      const laatst = nieuwsteTijd(k.c);
      if (buitenland) k.cat = "buitenland";
      const speciaal = alleenTekst(k.c[0]?.href);
      const namen = speciaal ? namenVanCluster(c, k) : [];
      const r = speciaal ? regelVoor(k.c[0].href) : undefined;
      const fix = (t: string) => r && r.id === "om" ? zonderSchuld(anonimiseer(t, namen)) : t;
      let bron: { site: string; href: string; ft?: string; fd?: string; licentie?: string; licentieUrl?: string; vermelding?: string }[] = eenPerUitgever(k.c.map((c) => {
        const b = { site: c.site, href: c.href, ft: fix(c.t).slice(0, 200), fd: fix(c.s || "").slice(0, 300) };
        return speciaal ? licentieBron(b) : b;
      })).slice(0, 6); // één link per uitgever (#443)
      const open = !!openBron(k.c[0]?.href);
      if (open) bron = bron.map((b) => openLicentie(b));
      const beelden = open || speciaal ? [] : uniekeBeelden(k.c.flatMap((b) => [b.img, beeldBij(b.href)])).filter((u) => !openBron(u));
      const bb = beelden.length ? { beelden } : {};
      if (s) items.push({ id, cat: k.cat, kop: s.kop, ai: s.ai, samenvatting: s.samenvatting, punten: bron.some((b) => verzamelUrl(b.href)) ? relevantePunten(s.punten, s.kop, s.ai, s.samenvatting) : s.punten, ...((open || speciaal) && s.aanvulling?.length ? { aanvulling: s.aanvulling } : {}), tijd: hhmm(laatst), geverifieerd: true, ...(s.bijgewerkt ? { bijgewerkt: hhmm(s.bijgewerkt) } : {}), bronnen: bron, ...bb, t: laatst, _t: laatst, uur: true });
      else if ((k.cat !== "politiek" && (c.opgegeven?.(k) || c.controleUitval?.has(k.key) || c.wachtendeCache?.(k))) || c.routineOvergenomen?.has(k.key)) items.push(maakControleTerugval({ id: linkId(k.key), cat: k.cat, tijd: hhmm(laatst), bronnen: bron, t: laatst, _t: laatst, uur: true }, k.c[0]?.t));
      const routineItems = c.routineOvergenomen?.get(k.key);
      const gemaakt = items[items.length - 1];
      if (routineItems?.length && gemaakt) {
        // De nieuwe kaart moet alle overeenkomende routinekaarten vervangen, ook bij een overeenkomst zonder gedeelde link.
        for (const ri of routineItems) {
          const eigen = new Set((gemaakt.bronnen || []).map((b: any) => normLink(b.href || "")));
          const rb = (ri.bronnen || []).filter((b: any) => b && typeof b.href === "string" && b.href);
          if (rb.length && !rb.some((b: any) => eigen.has(normLink(b.href)))) {
            gemaakt.bronnen = [...(gemaakt.bronnen || []), { site: rb[0].site || "", href: rb[0].href }];
          }
        }
      }
    }
    for (let i = items.length - 1; i >= 0; i--) if (!magPubliceren(items[i])) items.splice(i, 1);
    items.sort((a, b) => b._t - a._t);
    for (const i of items) delete i._t;
    // Na de AI-stap staat de AI-kop er (bijv. "voetballer"): sport opnieuw bepalen, ook voor items uit eerdere runs; buitenland pas daarna
    for (const i of items) i.cat = sportCatItem(i) || i.cat;
    for (const i of items) if (i.cat === "buitenland" && opgeslagenNederlandsOnderwerp(i)) i.cat = "nl";
    for (const i of items) if (i.cat === "nl" && isBuitenland({ kop: i.kop, ai: i.ai, omschrijving: i.bronnen.map((b: any) => b.fd || "").join(" "), samenvatting: i.samenvatting, bronnen: i.bronnen.map((b: any) => ({ ...b, buitenFeed: buitenL.has(normLink(b.href)) })) })) i.cat = "buitenland";
    return items;
}

export async function voegCachekaartenToe(c: RunCtx) {
  if (!c.cacheItems?.length) return;
  const basis = new Set(c.items);
  const items = [...c.items, ...c.cacheItems].sort((a, b) => b.t - a.t);
  const dag = await verifieerDag(items, { basis, cache: c.st.dagOordelen, nu: c.now, mogelijkDubbel: sportVergelijker(items) });
  if (dag.some((i) => !basis.has(i))) c.items = dag;
}
