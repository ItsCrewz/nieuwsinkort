// Cloudflare Pages Function: /data.json = data.json van de routine (08:00, statisch in dist/)
// samengevoegd met de uur-update uit KV (Worker "nieuwsinkort-uur", elk kwartier 06–23).
// - samenvattingen, "In het kort" en kernpunten van de routine blijven staan;
// - nieuwere berichten van het uur komen erbovenop, weer en filmpjes worden ververst;
// - geen of verouderde uur-data (of ?statisch=1) -> gewoon de statische data.json.
import { ontdubbelDag } from "./dagontdubbel";
import { magPubliceren, schoonPubItem } from "./publicatie";
import { hoofdselectie } from "./hoofdselectie";
import { normLink as norm } from "./linknorm";
import { alleenVandaag, publicatieTijd, TOEKOMST_MARGE, videoCacheMs } from "./vandaag";
import { herstelDag, schoon } from "./schoon";
import { youtubeId } from "./slug";
import { ams, vorigeDag } from "./tijd";
import { normaliseerOptioneel } from "./valideer";
import { ontdubbelVerhalen, zelfdeVerhaal } from "./verhaaldubbel";
interface KV { get(key: string, opts: { type: "json" | "text"; cacheTtl?: number }): Promise<any> }
interface Env { NIEUWS?: KV; ASSETS: { fetch(req: Request | string): Promise<Response> } }
interface Ctx { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void }

const dag = (iso?: string) => {
  const t = iso ? Date.parse(iso) : Date.now();
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" }) : "";
};
// KV-edgecache (60 s is het minimum van KV): de leesvertraging blijft kleiner dan het kwartier tussen twee Worker-runs.
const kvOpt = (type: "json" | "text") => ({ type, cacheTtl: 60 });
// Per isolate: het verwerkte vooraf-antwoord 30 s hergebruiken zolang KV dezelfde tekst geeft (scheelt parse, dagfilter, stringify en SHA-1).
let voorafGeheugen: { vooraf: string; dag: string; tot: number; body: string; tag: string; eind: number } | undefined;
// Wachttijden (ms): een promise die nooit afrondt mag het verzoek niet laten hangen; bij een time-out gebruikt de aanroeper zijn terugval.
export const wacht = { kv: 2500, asset: 4000 };
/** Wacht hooguit `ms` op `p`; daarna verwerpt het resultaat en wordt een laat antwoord genegeerd. `bijTijd` annuleert waar mogelijk. */
export function begrens<T>(p: Promise<T>, ms: number, bijTijd?: () => void): Promise<T> {
  return new Promise<T>((ok, fout) => {
    const timer = setTimeout(() => { try { bijTijd?.(); } catch { /* annuleren is best effort */ } fout(new Error("time-out")); }, ms);
    p.then((v) => { clearTimeout(timer); ok(v); }, (e) => { clearTimeout(timer); fout(e); });
  });
}
const HDR = { "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=240", "Access-Control-Allow-Origin": "*" };
// Gisteren-filmpjes verdwijnen om 10:00: s-maxage + stale-while-revalidate mogen er nooit voorbij lopen (#1047). `eind` = tijdstip van die grens (of Infinity).
const kopMet = (eind: number) => {
  if (!Number.isFinite(eind)) return HDR;
  const rest = Math.max(0, Math.floor((eind - Date.now()) / 1000)), smax = Math.min(60, rest);
  return { ...HDR, "Cache-Control": `public, max-age=0, s-maxage=${smax}, stale-while-revalidate=${Math.min(240, rest - smax)}` };
};

/** Ontdubbel de uitgaande dagfeed (ook vooraf/statisch) en maak daaruit de hoofdselectie. */
export function metHoofdselectie<T extends { items?: unknown }>(data: T, nu: number) {
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const items = rawItems.every((i) => magPubliceren(i) && schoonPubItem(i) === i) ? rawItems : rawItems.filter(magPubliceren).map(schoonPubItem);
  const dagItems = ontdubbelDag(items);
  const selectie = hoofdselectie(dagItems, nu);
  return { ...data, ...(Array.isArray(data?.items) ? { items: dagItems } : {}), hoofdselectie: selectie } as T & { hoofdselectie: typeof selectie };
}

/** Velden die de site niet leest (alleen diagnose); weg uit de respons. */
export function slim(d: any) {
  if (!d || typeof d !== "object") return d;
  const { ontdubbeld, routine_gegenereerd, oud, ...rest } = d;
  // ft/fd = oorspronkelijke feedtitel en -beschrijving per bron (alleen voor de sportindeling in de Worker)
  if (Array.isArray(rest.items)) rest.items = rest.items.map((i: any) => Array.isArray(i?.bronnen) && i.bronnen.some((b: any) => b && typeof b === "object" && ("ft" in b || "fd" in b)) ? { ...i, bronnen: i.bronnen.map((bron: any) => { if (!bron || typeof bron !== "object") return bron; const { ft, fd, ...b } = bron; return b; }) } : i);
  return rest;
}

/** Zwakke ETag over de body: de 15-minuten-verversing krijgt dan een 304 zonder body zolang er niets nieuws is. */
export async function etag(body: string) {
  const h = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(body));
  return `W/"${[...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("")}"`;
}

// GET gebruikt zwakke vergelijking; een komma kan ook binnen een opaque tag staan.
function etagPast(kop: string | null, tag: string) {
  if (!kop) return false;
  if (kop.trim() === "*") return true;
  const waarde = tag.slice(2);
  return [...kop.matchAll(/(?:^|,)[ \t]*(?:W\/)?("[\x21\x23-\x7e\x80-\xff]*")[ \t]*(?=,|$)/g)].some((m) => m[1] === waarde);
}

export function merge(S: any, H: any) {
  const nu = Date.now(), vandaag = ams(nu).iso;
  const uurTijd = typeof H?.gegenereerd === "string" ? Date.parse(H.gegenereerd) : NaN;
  if (!Number.isFinite(uurTijd) || uurTijd > nu + TOEKOMST_MARGE || dag(H.gegenereerd) !== vandaag) return S;
  const sOk = S && dag(S.gegenereerd) === vandaag;
  const base = sOk ? { ...S } : { items: [], filmpjes: [], dumpert: [] };
  const geblokkeerd = new Set<string>(Array.isArray(H.ytGeblokkeerd) ? H.ytGeblokkeerd : []);
  const toegestaan = (v: any) => {
    const id = youtubeId(v.embed || "") || youtubeId(v.href || "");
    return !id || !geblokkeerd.has(id);
  };
  const hNieuwer = !sOk || Date.parse(H.gegenereerd) > Date.parse(S.gegenereerd);
  const routine: any[] = (base.items || []).filter(magPubliceren).map(schoonPubItem);
  const links = (i: any) => (i.bronnen || []).map((b: any) => typeof b?.href === "string" ? norm(b.href) : "").filter(Boolean);
  const sLinks = routine.map((i: any) => new Set<string>(links(i)));
  const uurItems = alleenVandaag(H, nu).items.filter(magPubliceren).map(schoonPubItem);
  const nieuw = uurItems.filter((i: any) => {
    const uurLinks = links(i);
    const matches = sLinks.map((set, n) => uurLinks.some((link: string) => set.has(link)) ? n : -1).filter((n) => n >= 0);
    if (!matches.length) return true;
    for (const n of matches) {
      const bestaand = routine[n];
      const bronnen = [...(bestaand.bronnen || [])];
      const gezien = new Set<string>(links(bestaand));
      for (const bron of i.bronnen || []) {
        const link = typeof bron?.href === "string" ? norm(bron.href) : "";
        if (link && !gezien.has(link)) { bronnen.push(bron); gezien.add(link); }
      }
      // Een Worker-bundel kan extra beelden en veto-context bevatten, ook als
      // zijn behouden hoofdkop afwijkt van die van de routine.
      const beelden = [...new Set([bestaand, i].flatMap((x) => [...(x.beelden || []), ...(x.beeld ? [x.beeld] : [])]))];
      const feitContext = [...new Set([...(bestaand.feitContext || []), ...(i.feitContext || [])])].sort();
      const samen = { ...bestaand, bronnen, ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
      const verhaal = (x: any) => ({ kop: x.kop || "", tekst: `${x.ai || ""} ${x.samenvatting || ""}`, tijd: x.t || 0 });
      const zelfde = !!i.kop && (i.kop === bestaand.kop || zelfdeVerhaal(verhaal(i), verhaal(bestaand)));
      if (zelfde) for (const veld of ["ai", "samenvatting", "punten", "meer"]) {
        const waarde = i[veld];
        const bruikbaar = Array.isArray(waarde) ? waarde.length > 0 : typeof waarde === "string" && !!waarde.trim();
        const oud = bestaand[veld];
        const heeftOud = Array.isArray(oud) ? oud.length > 0 : typeof oud === "string" && !!oud.trim();
        if (bruikbaar && (!heeftOud || (hNieuwer && (!i.ruw || bestaand.ruw)))) samen[veld] = waarde;
      }
      if (zelfde && hNieuwer && !i.ruw && (i.ai || i.samenvatting)) samen.ruw = i.ruw;
      routine[n] = samen;
      sLinks[n] = gezien;
    }
    return false;
  });
  const geldigDumpert = (v: any) => {
    if (typeof v?.href !== "string") return false;
    try { return ["http:", "https:"].includes(new URL(v.href).protocol); } catch { return false; }
  };
  // Selecteer de dag vóór de keuze tussen routine en uurdata.
  for (const key of ["filmpjes", "dumpert"] as const) {
    const selectie = (lijst: any[]) => {
      const bekend = lijst.filter((v: any) => typeof v?.t === "number" || v?.gisteren);
      const gekozen = alleenVandaag({ gegenereerd: H.gegenereerd, [key]: bekend }, nu)[key];
      return [...gekozen, ...lijst.filter((v: any) => typeof v?.t !== "number" && !v?.gisteren)];
    };
    if (key === "dumpert") {
      base[key] = (base[key] || []).filter(geldigDumpert);
      H = { ...H, [key]: (H[key] || []).filter(geldigDumpert) };
    }
    const samen = selectie([...(base[key] || []), ...(H[key] || [])]);
    const vandaagVideo = samen.some((v: any) => !v.gisteren);
    base[key] = selectie(base[key] || []).filter((v: any) => !!v.gisteren !== vandaagVideo);
    H = { ...H, [key]: selectie(H[key] || []).filter((v: any) => !!v.gisteren !== vandaagVideo) };
  }
  const sV = new Set<string>((base.filmpjes || []).map((v: any) => v.href));
  const sTijd = sOk ? new Date(S.gegenereerd).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }) : "00:00";
  // Nieuwe filmpjes van het uur (na de routine), plus alle Instagram-reels (die zijn altijd van nieuwsaccounts).
  // Per soort (Shorts/Journaals) apart begrensd, zodat de ene soort de andere niet wegdrukt.
  // Bij een geldige t telt het volledige moment; alleen zonder bruikbare t (oudere data) de klokstring.
  const sMs = sOk ? Date.parse(S.gegenereerd) : NaN;
  const naRoutine = (v: any) => {
    const t = publicatieTijd(v.t, nu);
    return t != null && Number.isFinite(sMs) ? t >= sMs : (v.tijd || "") >= sTijd;
  };
  const extra = (H.filmpjes || []).filter((v: any) => !sV.has(v.href) && (!sOk || v.gisteren || v.bron === "Instagram" || naRoutine(v)));
  const extraF = [...extra.filter((v: any) => v.soort !== "journaal").slice(0, 12), ...extra.filter((v: any) => v.soort === "journaal").slice(0, 10)];
  const { meta, meerKeys, ...h } = H;
  // "Lees verder": ook berichten van de routine krijgen hun extra tekst (sleutel = eerste bron met tekst in KV "meer")
  const mk = new Map<string, string>((Array.isArray(meerKeys) ? meerKeys : []).filter((k: unknown): k is string => typeof k === "string").map((k: string) => [norm(k), k]));
  const metMeer = (i: any) => {
    if (i.meer || !mk.size) return i;
    const k = (i.bronnen || []).map((b: any) => norm(b.href)).find((x: string) => mk.has(x));
    return k ? { ...i, meer: mk.get(k) } : i;
  };
  // Rubriektekst per rubriek van de recentste bron; ontbrekende rubrieken vallen terug op de andere.
  const [tabNieuw, tabOud] = hNieuwer ? [H.tab_samenvatting, base.tab_samenvatting] : [base.tab_samenvatting, H.tab_samenvatting];
  const isObj = (x: any) => !!x && typeof x === "object" && !Array.isArray(x);
  const tabSam = isObj(tabNieuw) || isObj(tabOud) ? { ...(isObj(tabOud) ? tabOud : {}) } : undefined;
  if (tabSam && isObj(tabNieuw)) for (const [rubriek, samenvatting] of Object.entries(tabNieuw)) {
    if (samenvatting != null) tabSam[rubriek] = samenvatting;
  }
  const routineItems = routine.map(metMeer);
  const [weerNieuw, weerOud] = hNieuwer ? [H.weer, base.weer] : [base.weer, H.weer];
  // Per veld: de oudere dataset is de basis, de nieuwere overschrijft met geldige velden (ongeldige overschrijven niets).
  const weerVelden = (w: any): [string, any][] => !isObj(w) ? [] : Object.entries(w).filter(([k, v]) => k === "nu" ? isObj(v) : k === "dagen" ? Array.isArray(v) && v.length > 0 : k === "verwachting" ? typeof v === "string" : v != null);
  const weerSamen: any = Object.fromEntries([...weerVelden(weerOud), ...weerVelden(weerNieuw)]);
  const weer = weerSamen.nu || weerSamen.dagen ? weerSamen : undefined;
  const dumpertGezien = new Set<string>();
  const dumpert = (hNieuwer ? [...H.dumpert, ...base.dumpert] : [...base.dumpert, ...H.dumpert]).filter((v: any) => {
    const id = norm(v.href);
    if (dumpertGezien.has(id) || !toegestaan(v)) return false;
    dumpertGezien.add(id);
    return true;
  }).slice(0, 25);
  return {
    ...base,
    datum: H.datum || base.datum,
    dag_samenvatting: (hNieuwer && H.dag_samenvatting) || base.dag_samenvatting || H.dag_samenvatting || "",
    tab_samenvatting: tabSam,
    weer: weer ? { ...weer, verwachting: weer.verwachting || "" } : undefined,
    items: ontdubbelVerhalen([...nieuw.map(metMeer), ...routineItems], new Set(routineItems)),
    filmpjes: (sOk ? [...extraF, ...(base.filmpjes || [])] : H.filmpjes || []).filter(toegestaan),
    dumpert,
    bronstats: h.bronstats || base.bronstats,
    gegenereerd: hNieuwer ? H.gegenereerd : S.gegenereerd,
    routine_gegenereerd: sOk ? S.gegenereerd : null,
    uur: { gegenereerd: H.gegenereerd, nieuw: nieuw.length, model: meta?.model, ai: meta?.aiStand || "" },
  };
}

export async function berekenBody(S: any, H: any, sv: any, nu = Date.now()) {
  let out = merge(S, H);
  out = alleenVandaag(out, nu);
  out = schoon(out);
  if (sv?.klaar) out = { ...out, samenvattingen: sv.klaar };
  return JSON.stringify(slim(metHoofdselectie(out, nu)));
}

export const dagdata = async ({ request, env }: Ctx, video = true): Promise<Response> => {
  const u = new URL(request.url);
  if (!u.searchParams.has("statisch") && env.NIEUWS) {
    try {
      const vooraf = await begrens(env.NIEUWS.get("data-vooraf", kvOpt("text")), wacht.kv);
      if (vooraf && (vooraf.slice(0, 10) === dag() || (ams().h < 6 && vooraf.slice(0, 10) === vorigeDag())) && vooraf[10] === "\n") {
        const einde = vooraf.indexOf("\n", 11);
        if (einde > 11) {
          const nu = Date.now(), vandaag = dag();
          let g = voorafGeheugen;
          if (!g || g.vooraf !== vooraf || g.dag !== vandaag || g.tot <= nu) {
            const data = herstelDag(normaliseerOptioneel(JSON.parse(vooraf.slice(einde + 1)))); // ook oude, al opgeslagen data-vooraf: afgebroken tekst nooit publiceren (#2612)
            const gefilterd = alleenVandaag(data, nu);
            const body = JSON.stringify(metHoofdselectie({ ...data, ...(Array.isArray(data.filmpjes) ? { filmpjes: gefilterd.filmpjes } : {}), ...(Array.isArray(data.dumpert) ? { dumpert: gefilterd.dumpert } : {}) }, nu));
            g = voorafGeheugen = { vooraf, dag: vandaag, tot: nu + Math.min(30e3, videoCacheMs(gefilterd, nu)), body, tag: await etag(body), eind: nu + videoCacheMs(gefilterd, nu) };
          }
          const { body, tag } = g, kop = kopMet(g.eind);
          if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
          return new Response(body, { headers: { ...kop, ETag: tag } });
        }
      }
    } catch { console.error("data.json: KV vooraf lezen mislukt"); }
  }
  const assetUrl = new URL("/data.json", u.origin).toString();
  let stat: Response | undefined, ctl: AbortController | undefined;
  for (let poging = 0; poging < 2; poging++) {
    const c = ctl = new AbortController();
    try { stat = await begrens(env.ASSETS.fetch(new Request(assetUrl, { signal: c.signal })), wacht.asset, () => c.abort()); } catch { stat = undefined; }
    if (stat?.ok) break;
  }
  // Ook het lezen van de body is begrensd; bij een time-out wordt de aanvraag geannuleerd.
  const leesAsset = <T,>(r: Promise<T>) => begrens(r, wacht.asset, () => ctl?.abort());
  const onbeschikbaar = () => new Response(JSON.stringify({ fout: "Data tijdelijk niet beschikbaar" }), { status: 503, headers: { ...HDR, "Cache-Control": "no-store", "Retry-After": "60" } });
  const kv = env.NIEUWS;
  if (u.searchParams.has("statisch") || !kv) {
    if (!stat?.ok) return onbeschikbaar();
    try {
      let body = await leesAsset(stat.text());
      const j = JSON.parse(body), n = herstelDag(normaliseerOptioneel(j));
      body = JSON.stringify(metHoofdselectie(n, Date.now()));
      return new Response(body, { status: stat.status, headers: { ...HDR, "Cache-Control": "no-cache" } });
    } catch {
      console.error("data.json: statische data onleesbaar");
      return onbeschikbaar();
    }
  }
  // Bruikbaar = object met een items-lijst; uurdata moet ook een geldig tijdstip hebben, anders telt de bron niet mee.
  const bruikbaar = (d: any) => !!d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.items);
  const bruikbaarUur = (d: any) => bruikbaar(d) && typeof d.gegenereerd === "string" && !isNaN(Date.parse(d.gegenereerd));
  // Ontbrekende, onleesbare of defecte statische data is geen reden om te falen: dan telt alleen de uurdata.
  let S: any = null;
  if (stat?.ok) { try { const j = await leesAsset(stat.json()); if (bruikbaar(j)) S = j; } catch { console.error("data.json: statische data onleesbaar"); } }
  else console.error("data.json: statische data niet op te halen");
  let H: any = null;
  try { const j = await begrens(kv.get("uur", kvOpt("json")), wacht.kv); if (bruikbaarUur(j)) H = j; } catch { console.error("data.json: KV uur lezen mislukt"); /* KV even niet bereikbaar: statisch */ }
  S = normaliseerOptioneel(S); H = normaliseerOptioneel(H);
  let out: any = S;
  try { out = merge(S, H); } catch {
    console.error("data.json: merge mislukt");
    try { out = merge(null, H) || S; } catch { out = S; }
  }
  // Zonder bruikbare statische data moet de uurdata van vandaag het dragen; anders een gecontroleerde 503.
  if (!out || !Array.isArray(out.items)) return onbeschikbaar();
  // De cachegrens hoort bij het filtermoment (niet bij het eind van de async stappen); wordt 10:00 tijdens het verwerken bereikt, dan opnieuw filteren.
  let nuFilter = Date.now();
  try { out = alleenVandaag(out, nuFilter); } catch { console.error("data.json: dagfilter mislukt"); }
  let eind = nuFilter + videoCacheMs(out, nuFilter);
  try { out = schoon(out); } catch { console.error("data.json: opschonen mislukt"); /* ongeschoond is beter dan niets */ }
  // vooraf gemaakte video-samenvattingen (uur-Worker): meteen meesturen, dan opent het onderblad direct
  try {
    const sv: any = video ? await begrens(kv.get("sv-klaar", kvOpt("json")), wacht.kv) : null;
    if (sv?.klaar) out = { ...out, samenvattingen: sv.klaar };
  } catch { console.error("data.json: KV samenvattingen lezen mislukt"); /* zonder: de knop haalt hem op verzoek op */ }
  const nu2 = Date.now();
  if (nu2 >= eind) {
    nuFilter = nu2;
    try { out = alleenVandaag(out, nuFilter); } catch { console.error("data.json: dagfilter mislukt"); }
    eind = nuFilter + videoCacheMs(out, nuFilter);
  }
  const body = JSON.stringify(slim(metHoofdselectie(out, nuFilter)));
  const tag = await etag(body), kop = kopMet(eind);
  if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
  return new Response(body, { headers: { ...kop, ETag: tag } });
};

// Edgecache (C1, #2712): Pages Functions worden niet vanzelf gecachet. Eén verwerkt antwoord per colo, per dag en per variant (statisch of live) voor
// de duur van s-maxage (alleen het publieke /data.json; interne aanroepers van `dagdata` (bericht, vandaag, sitemaps) houden hun eigen cache); willekeurige queryparameters (cache-busting) delen dezelfde sleutel. Gelijktijdige missers delen één berekening per isolate.
const lopendeBouw = new Map<string, Promise<{ status: number; body: string; headers: [string, string][] }>>();
const edgeCache = (): { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } | undefined => {
  try { return (globalThis as any).caches?.default; } catch { return undefined; } // geen cache-API (tests, lokaal): rechtstreeks bouwen
};
const antwoord = (status: number, body: string | null, h: Headers | [string, string][]) => new Response(status === 304 || status === 204 ? null : body, { status, headers: h });

export const dagdataEdge = async (ctx: Ctx, video = true): Promise<Response> => {
  const { request } = ctx;
  const cache = edgeCache();
  if (!cache) return dagdata(ctx, video);
  const u = new URL(request.url);
  const variant = u.searchParams.has("statisch") ? "statisch" : "live";
  const sleutelUrl = `${u.origin}/data.json?_ec=${variant}-${dag()}${video ? "" : "-zv"}`;
  const sleutel = new Request(sleutelUrl);
  const inm = request.headers.get("If-None-Match");
  const uitCache = (r: Response, body: string | null) => {
    const tag = r.headers.get("ETag");
    if (tag && etagPast(inm, tag)) { const h = new Headers(r.headers); return antwoord(304, null, h); }
    return antwoord(r.status, body, new Headers(r.headers));
  };
  try {
    const hit = await cache.match(sleutel);
    if (hit) return uitCache(hit, await hit.text());
  } catch { console.error("data.json: edgecache lezen mislukt"); }
  let p = lopendeBouw.get(sleutelUrl), maker = false;
  if (!p) {
    maker = true;
    // Zonder If-None-Match van deze bezoeker: de gedeelde berekening geeft altijd de volledige body.
    const kaal = new Request(request.url, { method: "GET" });
    p = (async () => {
      const r = await dagdata({ ...ctx, request: kaal }, video);
      const headers: [string, string][] = [];
      r.headers.forEach((v, k) => { if (!(variant === "statisch" && r.status === 200 && k.toLowerCase() === "cache-control")) headers.push([k, v]); });
      // de statische terugval (no-cache voor de browser) mag wel kort op de rand staan: juist bij een storm wordt hij massaal gevraagd
      if (variant === "statisch" && r.status === 200) headers.push(["Cache-Control", "public, max-age=0, s-maxage=60"]);
      return { status: r.status, body: await r.text(), headers };
    })();
    lopendeBouw.set(sleutelUrl, p);
    const klaar = () => { if (lopendeBouw.get(sleutelUrl) === p) lopendeBouw.delete(sleutelUrl); };
    p.then(klaar, klaar);
  }
  const g = await p;
  const res = antwoord(g.status, g.body, g.headers);
  // Alleen geslaagde antwoorden bewaren; een 503 (no-store) blijft ongecachet.
  if (maker && g.status === 200 && !/no-store|no-cache|s-maxage=0\b/i.test(res.headers.get("Cache-Control") || "")) {
    const opslaan = (async () => { try { await cache.put(sleutel, antwoord(200, g.body, g.headers)); } catch { console.error("data.json: edgecache schrijven mislukt"); } })();
    if (ctx.waitUntil) ctx.waitUntil(opslaan); else await opslaan;
  }
  return uitCache(res, g.body);
};
