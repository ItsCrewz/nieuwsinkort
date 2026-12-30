import { verseYoutube, YOUTUBE_MAX_LEEFTIJD } from "./youtube-api";
import { publiekePrimaireKaart } from "./primaire-bronnen";
import { aparteKaart, officieleKaart } from "./aparte-kaart";
// Cloudflare Pages Function: /data.json = data.json van de routine (08:00, statisch in dist/)
// samengevoegd met de uur-update uit KV (Worker "nieuwsinkort-uur", elk kwartier 06–23).
// - samenvattingen, "In het kort" en kernpunten van de routine blijven staan;
// - nieuwere berichten van het uur komen erbovenop, weer en filmpjes worden ververst;
// - geen of verouderde uur-data (of ?statisch=1) -> gewoon de statische data.json.
import { corrigeerRubriek } from "./rubriekcorrectie";
import { corrigeerData, INGETROKKEN_BERICHTEN, pastBij } from "./correcties";
import { artikelId } from "./artikelid";
import { openPubliekeKaart } from "./open-bronnen";
import { openKaart } from "./open-kaart";
import { ontdubbelDag } from "./dagontdubbel";
import { magPubliceren, schoonPubItem } from "./publicatie";
import { veiligePublicatie, veiligGepubliceerdItem, metOorspronkelijkeKoppen, mistOorspronkelijkeKop } from "./publicatie-verificatie";
import { hoofdselectie } from "./hoofdselectie";
import { intrekkingMerk } from "./intrekkingmerk";
import { normLink as norm } from "./linknorm";
import { tekstHash } from "./teksthash";
import { alleenVandaag, publicatieTijd, TOEKOMST_MARGE, videoCacheMs, volgende6, dataVerouderd } from "./vandaag";
import { herstelDag, schoon } from "./schoon";
import { youtubeId } from "./slug";
import { ams, midnight, vorigeDag } from "./tijd";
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
let statGeheugen: { ruw: string; body: string } | undefined;
// Wachttijden (ms): een promise die nooit afrondt mag het verzoek niet laten hangen; bij een time-out gebruikt de aanroeper zijn terugval.
export const wacht = { kv: 2500, asset: 4000 };
/** Wacht hooguit `ms` op `p`; daarna verwerpt het resultaat en wordt een laat antwoord genegeerd. `bijTijd` annuleert waar mogelijk. */
export function begrens<T>(p: Promise<T>, ms: number, bijTijd?: () => void): Promise<T> {
  return new Promise<T>((ok, fout) => {
    const timer = setTimeout(() => { try { bijTijd?.(); } catch { /* annuleren is best effort */ } fout(new Error("time-out")); }, ms);
    p.then((v) => { clearTimeout(timer); ok(v); }, (e) => { clearTimeout(timer); fout(e); });
  });
}
const HDR = { "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300", "Access-Control-Allow-Origin": "*" };
// Browser 30 s (H3, #2712: ETag/edge volstaan, geen no-cache meer), edge 120 s met 300 s achtergrondverversing (C1).
// Gisteren-filmpjes verdwijnen om 10:00 en de dag wisselt om middernacht: max-age, s-maxage en swr samen lopen er nooit voorbij (#1047). `eind` = tijdstip van de eerste grens (of Infinity).
// Ook 06:00 is een grens (rework 2): de vorige dag telt tot dan als actueel, daarna verdwijnen die berichten; caches mogen er niet overheen.
const volgendeMiddernacht = (nu: number) => midnight(midnight(nu) + 36 * 3600e3);
export const cacheGrens = (nu: number) => Math.min(volgendeMiddernacht(nu), volgende6(nu));
const kopMet = (eind: number) => {
  const nu = Date.now(), rest = Math.max(0, Math.floor((Math.min(eind, cacheGrens(nu)) - nu) / 1000));
  const smax = Math.min(120, rest), ma = Math.min(30, smax);
  return { ...HDR, "Cache-Control": `public, max-age=${ma}, s-maxage=${smax}, stale-while-revalidate=${Math.min(300, rest - smax)}` };
};

/** `data-vooraf` (C1): tweede regel = ETag plus tot wanneer (ms) de al verwerkte body ongewijzigd uitgegeven mag worden: niet voorbij 10:00 (gisteren-video's), middernacht of een uur. Oude opslag zonder ` klaar=` blijft werken. */
export function voorafTekst(iso: string, tag: string, body: string, nu = Date.now(), uur?: Parameters<typeof intrekkingMerk>[0] & { gegenereerd: string }): string {
  let eind = Math.min(cacheGrens(nu), nu + 3600e3);
  try {
    const data = JSON.parse(body); // ook niet voorbij het verval van de oudste artikelvideo: het snelle pad parset niet
    eind = Math.min(eind, nu + videoCacheMs(data, nu), ...verseYoutube(data.artikelVideos, nu).map((v) => v.opgehaald + YOUTUBE_MAX_LEEFTIJD));
  } catch { eind = nu; } // onleesbaar: de Function verwerkt zelf
  // Versie 3 sluit oude kant-en-klare bodies met gemengde officiële kaarten uit.
  const merk = uur && intrekkingMerk(uur);
  const versie = uur && merk ? ` uur=${Date.parse(uur.gegenereerd)} intrekking=${merk}` : "";
  return `${iso}\n${tag} klaar=${Math.floor(eind)} v=3 rubriek=3${versie}\n${body}`;
}

/** Geef intrekkingen op losse berichten expliciet door, ook nadat die berichten uit de feed zijn gehaald. */
function itemIntrekkingen(d: any): string[] {
  if (!Array.isArray(d?.items)) return [];
  // Het id is de identiteit van het bericht, ook als de intrekking op een latere dag wordt gepubliceerd.
  return d.items.filter((i: any) => i?.ingetrokken).map((i: any) => artikelId({ ...i, bronnen: Array.isArray(i.bronnen) ? i.bronnen : [] })).filter(Boolean);
}

// Oude dag- en rubriekoverzichten mogen ook uit bestaande caches niet terugkeren.
function zonderOverzichten<T>(data: T): T {
  if (!data || typeof data !== "object") return data;
  const oud = data as Record<string, unknown>;
  if (!["dag_samenvatting", "dag_samenvatting_geverifieerd", "tab_samenvatting"].some((k) => k in oud)) return data;
  const { dag_samenvatting, dag_samenvatting_geverifieerd, tab_samenvatting, ...rest } = oud;
  return rest as T;
}

/** Ontdubbel de uitgaande dagfeed (ook vooraf/statisch) en maak daaruit de hoofdselectie. */
export function metHoofdselectie<T extends { items?: unknown }>(data0: T, nu: number) {
  const data = veiligePublicatie(corrigeerData(zonderOverzichten(data0))) as typeof data0;
  const basisItems = Array.isArray(data?.items) ? data.items : [];
  const gecontroleerdeOpen = basisItems.map((i: any) => openPubliekeKaart(i));
  const rawItems = gecontroleerdeOpen.some((i: any, n: number) => i !== basisItems[n]) ? gecontroleerdeOpen : basisItems;
  const gecontroleerdPrimair = rawItems.map((i: any) => publiekePrimaireKaart(i));
  const publicatieItems = gecontroleerdPrimair.every((i: any, n: number) => i === rawItems[n]) ? rawItems : gecontroleerdPrimair.filter((i: any) => i !== null);
  const d0 = data as any;
  const ingetrokken: any[] = [...INGETROKKEN_BERICHTEN, ...(Array.isArray(d0?.ingetrokken) ? d0.ingetrokken : [])];
  const dagVanData = typeof d0?.gegenereerd === "string" && Number.isFinite(Date.parse(d0.gegenereerd)) ? dag(d0.gegenereerd) : "";
  const perItem = itemIntrekkingen(data);
  ingetrokken.push(...perItem);
  const actief = (i: any) => !i?.ingetrokken && !ingetrokken.some((v) => pastBij(v, artikelId(i ?? {}), dagVanData));
  const toegestaneItems = ingetrokken.length || publicatieItems.some((i) => i?.ingetrokken) ? publicatieItems.filter(actief) : publicatieItems;
  const items = toegestaneItems.every((i) => magPubliceren(i) && schoonPubItem(i) === i) ? toegestaneItems : toegestaneItems.filter(magPubliceren).map(schoonPubItem);
  const ingedeeld = items.map(corrigeerRubriek);
  const dagItems = ontdubbelDag(ingedeeld.some((i, n) => i !== items[n]) ? ingedeeld : items);
  const selectie = hoofdselectie(dagItems, nu);
  return { ...data, ...("artikelVideos" in d0 ? { artikelVideos: verseYoutube(d0.artikelVideos, nu) } : {}), ...(Array.isArray(data?.items) ? { items: dagItems } : {}), ...(perItem.length ? { ingetrokken } : {}), hoofdselectie: selectie } as T & { hoofdselectie: typeof selectie };
}

/** Velden die de site niet leest (alleen diagnose); weg uit de respons. */
export function slim(d: any) {
  if (!d || typeof d !== "object") return d;
  const { ontdubbeld, routine_gegenereerd, oud, ingetrokkenBronmerken, ingetrokkenBronIds, ...rest } = d;
  if ("artikelVideos" in rest) rest.artikelVideos = verseYoutube(rest.artikelVideos);
  // ft/fd = oorspronkelijke feedtitel en -beschrijving per bron (alleen voor de sportindeling in de Worker)
  const zonderFeedtekst = (i: any) => Array.isArray(i?.bronnen) && i.bronnen.some((b: any) => b && typeof b === "object" && ("ft" in b || "fd" in b)) ? { ...i, bronnen: i.bronnen.map((bron: any) => { if (!bron || typeof bron !== "object") return bron; const { ft, fd, ...b } = bron; return b; }) } : i;
  if (Array.isArray(rest.items)) rest.items = rest.items.map(zonderFeedtekst);
  // De hoofdselectie is uit dezelfde items gemaakt en droeg ft/fd nog wel mee (#1644): zelfde opschoning.
  if (Array.isArray(rest.hoofdselectie?.items)) rest.hoofdselectie = { ...rest.hoofdselectie, items: rest.hoofdselectie.items.map(zonderFeedtekst) };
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
  S = zonderOverzichten(S);
  H = zonderOverzichten(H);
  const nu = Date.now(), vandaag = ams(nu).iso;
  const uurTijd = typeof H?.gegenereerd === "string" ? Date.parse(H.gegenereerd) : NaN;
  if (!Number.isFinite(uurTijd) || uurTijd > nu + TOEKOMST_MARGE || dag(H.gegenereerd) !== vandaag) return S;
  const sOk = S && dag(S.gegenereerd) === vandaag;
  const base = sOk ? { ...S } : { items: [], filmpjes: [] };
  const geblokkeerd = new Set<string>(Array.isArray(H.ytGeblokkeerd) ? H.ytGeblokkeerd : []);
  const toegestaan = (v: any) => {
    const id = youtubeId(v.embed || "") || youtubeId(v.href || "");
    return !id || !geblokkeerd.has(id);
  };
  const hNieuwer = !sOk || Date.parse(H.gegenereerd) > Date.parse(S.gegenereerd);
  const links = (i: any): string[] => (Array.isArray(i?.bronnen) ? i.bronnen : []).map((b: any) => typeof b?.href === "string" ? norm(b.href) : "").filter(Boolean);
  const bronmerken = new Set(Array.isArray(H.ingetrokkenBronmerken) ? H.ingetrokkenBronmerken : []);
  const ingetrokken: unknown[] = [S, H].flatMap((d) => [...(Array.isArray(d?.ingetrokken) ? d.ingetrokken : []), ...itemIntrekkingen(d)]);
  const ingetrokkenIds = new Set([...INGETROKKEN_BERICHTEN, ...ingetrokken].filter((v) => typeof v === "string"));
  const intrekkingenMetDag = [...INGETROKKEN_BERICHTEN, ...ingetrokken].filter((v) => typeof v === "object" && v !== null);
  const opBronIngetrokken = (i: any) => bronmerken.size > 0 && links(i).some((l) => bronmerken.has(tekstHash(l)));
  const actief = (i: any) => {
    if (i?.ingetrokken || opBronIngetrokken(i)) return false;
    if (!ingetrokkenIds.size && !intrekkingenMetDag.length) return true;
    const id = artikelId(i);
    return !ingetrokkenIds.has(id) && !intrekkingenMetDag.some((v) => pastBij(v, id, vandaag));
  };
  // Verwijder ingetrokken kaarten vóór bronnen of tekst kunnen overgaan op een andere kaart.
  const routine: any[] = (metOorspronkelijkeKoppen(base, H).items || []).filter(magPubliceren).filter(actief).map(schoonPubItem).map(veiligGepubliceerdItem).filter((i: any) => !openKaart(i) && !aparteKaart(i));
  const sLinks = routine.map((i: any) => new Set<string>(links(i)));
  const uurItems = metOorspronkelijkeKoppen(alleenVandaag(H, nu), base).items.filter(magPubliceren).filter(actief).map(schoonPubItem).map(veiligGepubliceerdItem).map(publiekePrimaireKaart).filter((i: any) => i !== null);
  const bronIds: string[] = Array.isArray(H.ingetrokkenBronIds) ? [...H.ingetrokkenBronIds] : [];
  if (bronmerken.size) {
    bronIds.push(...[...(base.items || []), ...(H.items || [])].filter(opBronIngetrokken).map(artikelId).filter(Boolean));
  }
  const nieuw = uurItems.filter((i: any) => {
    if (officieleKaart(i)) return true;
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
      // Een gecontroleerde Worker-versie vervangt een terugval; een nieuwere terugval vervangt een verouderde samenvatting.
      if (bestaand.alleenLink || i.alleenLink) {
        const kies = hNieuwer ? i : (bestaand.geverifieerd === true ? bestaand : i.geverifieerd === true ? i : bestaand);
        routine[n] = { ...kies, bronnen, ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
        sLinks[n] = gezien;
        continue;
      }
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
      if (hNieuwer && i.bijgewerkt && i.geverifieerd === true) {
        // Bij een gecontroleerde bronwijziging de hele nieuwe samenvatting overnemen.
        routine[n] = { ...i, bronnen, ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
      } else routine[n] = samen;
      sLinks[n] = gezien;
    }
    return false;
  });
  // Selecteer de dag vóór de keuze tussen routine en uurdata.
  for (const key of ["filmpjes"] as const) {
    const selectie = (lijst: any[]) => {
      const bekend = lijst.filter((v: any) => typeof v?.t === "number" || v?.gisteren);
      const gekozen = alleenVandaag({ gegenereerd: H.gegenereerd, [key]: bekend }, nu)[key];
      return [...gekozen, ...lijst.filter((v: any) => typeof v?.t !== "number" && !v?.gisteren)];
    };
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
    if (officieleKaart(i)) return i;
    if (i.alleenLink) return i;
    if (i.meer || !mk.size) return i;
    const k = (i.bronnen || []).map((b: any) => norm(b.href)).find((x: string) => mk.has(x));
    return k ? { ...i, meer: mk.get(k) } : i;
  };
  const isObj = (x: any) => !!x && typeof x === "object" && !Array.isArray(x);
  const routineItems = routine.map(metMeer);
  const items = ontdubbelVerhalen([...nieuw.map(metMeer), ...routineItems], new Set(routineItems));
  const actieveIds = new Set(bronIds.length ? items.map(artikelId) : []);
  const ingetrokkenVarianten = bronIds.filter((id) => !actieveIds.has(id));
  const [weerNieuw, weerOud] = hNieuwer ? [H.weer, base.weer] : [base.weer, H.weer];
  // Per veld: de oudere dataset is de basis, de nieuwere overschrijft met geldige velden (ongeldige overschrijven niets).
  const weerVelden = (w: any): [string, any][] => !isObj(w) ? [] : Object.entries(w).filter(([k, v]) => k === "nu" ? isObj(v) : k === "dagen" ? Array.isArray(v) && v.length > 0 : k === "verwachting" ? typeof v === "string" : v != null);
  const weerSamen: any = Object.fromEntries([...weerVelden(weerOud), ...weerVelden(weerNieuw)]);
  const weer = weerSamen.nu || weerSamen.dagen ? weerSamen : undefined;
  return {
    ...base,
    ...(ingetrokken.length || ingetrokkenVarianten.length ? { ingetrokken: [...new Set([...ingetrokken, ...ingetrokkenVarianten])] } : {}),
    ...((Array.isArray(S?.bewaardeCorrecties) || Array.isArray(H.bewaardeCorrecties)) ? { bewaardeCorrecties: (hNieuwer ? [S, H] : [H, S]).flatMap((d: any) => Array.isArray(d?.bewaardeCorrecties) ? d.bewaardeCorrecties : []) } : {}),
    datum: H.datum || base.datum,
    weer: weer ? { ...weer, verwachting: weer.verwachting || "" } : undefined,
    items,
    filmpjes: (sOk ? [...extraF, ...(base.filmpjes || [])] : H.filmpjes || []).filter(toegestaan),
    ...("artikelVideos" in H ? { artikelVideos: verseYoutube(H.artikelVideos) } : {}),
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
  const kv = env.NIEUWS;
  const statisch = u.searchParams.has("statisch") || !kv;
  const onbeschikbaar = () => new Response(JSON.stringify({ fout: "Data tijdelijk niet beschikbaar" }), { status: 503, headers: { ...HDR, "Cache-Control": "no-store", "Retry-After": "60" } });
  const bruikbaar = (d: any) => !!d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.items);
  const leesUur = () => begrens(kv!.get("uur", kvOpt("json")), wacht.kv).then((j) => {
    return bruikbaar(j) && typeof j.gegenereerd === "string" && Number.isFinite(Date.parse(j.gegenereerd)) ? j : null;
  }).catch(() => undefined);
  let uurLezing: ReturnType<typeof leesUur> | undefined;
  if (!statisch) {
    try {
      const voorafLezing = begrens(kv.get("data-vooraf", kvOpt("text")), wacht.kv);
      uurLezing = leesUur();
      const vooraf = await voorafLezing;
      if (vooraf && (vooraf.slice(0, 10) === dag() || (ams().h < 6 && vooraf.slice(0, 10) === vorigeDag())) && vooraf[10] === "\n") {
        const einde = vooraf.indexOf("\n", 11);
        if (einde > 11) {
          const nu = Date.now(), vandaag = dag();
          // Kant-en-klare body van de Worker (C1): geen parse, dagfilter, hoofdselectie of SHA-1 op een koude miss.
          const klaar = /^(W\/"[0-9a-f]{40}") klaar=(\d+) v=3 rubriek=3(?: uur=(\d+) intrekking=([0-9a-f]{16}))?$/.exec(vooraf.slice(11, einde));
          const uur = await uurLezing;
          if (uur === undefined) {
            console.error("data.json: KV uur lezen mislukt");
            return onbeschikbaar();
          }
          // Een gedeeltelijk geslaagde publicatie mag geen oude body of 304 opleveren.
          const uurTijd = uur ? Date.parse(uur.gegenereerd) : NaN;
          const achterhaald = uur && uurTijd >= Number(klaar?.[3] || 0) && uurTijd <= Date.now() + TOEKOMST_MARGE
            && dag(uur.gegenereerd) === dag() && intrekkingMerk(uur) !== klaar?.[4];
          if (!achterhaald && klaar && vooraf.slice(0, 10) === vandaag && nu < Number(klaar[2])) {
            const tag = klaar[1], kop = kopMet(Number(klaar[2]));
            const ruw = vooraf.slice(einde + 1);
            // Hotfix #2812: de kant-en-klare body bevat mogelijk de foute tekst; alleen dan parsen, corrigeren en een nieuwe ETag maken.
            if (ruw.includes("0900-0904") || /"(?:dag_samenvatting|tab_samenvatting)"/.test(ruw)) {
              const parsed = JSON.parse(ruw), fix = zonderOverzichten(corrigeerData(parsed));
              if (fix !== parsed) { const nieuw = JSON.stringify(fix), t = await etag(nieuw); return etagPast(request.headers.get("If-None-Match"), t) ? new Response(null, { status: 304, headers: { ...kop, ETag: t } }) : new Response(nieuw, { headers: { ...kop, ETag: t } }); }
            }
            if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
            return new Response(ruw, { headers: { ...kop, ETag: tag } });
          }
          if (!achterhaald) {
            let g = voorafGeheugen;
            if (!g || g.vooraf !== vooraf || g.dag !== vandaag || g.tot <= nu) {
              let data = herstelDag(normaliseerOptioneel(JSON.parse(vooraf.slice(einde + 1)))); // ook oude, al opgeslagen data-vooraf: afgebroken tekst nooit publiceren (#2612)
              // Oude kant-en-klare data bevat geen oorspronkelijke koppen; KV "uur" bewaart die wel.
              if (mistOorspronkelijkeKop(data)) data = metOorspronkelijkeKoppen(data, uur);
              const gefilterd = alleenVandaag(data, nu);
              const body = JSON.stringify(metHoofdselectie({ ...data, ...(Array.isArray(data.filmpjes) ? { filmpjes: gefilterd.filmpjes } : {}) }, nu));
              g = voorafGeheugen = { vooraf, dag: vandaag, tot: Math.min(nu + 30e3, cacheGrens(nu), nu + videoCacheMs(gefilterd, nu)), body, tag: await etag(body), eind: Math.min(cacheGrens(nu), nu + videoCacheMs(gefilterd, nu)) };
            }
            const { body, tag } = g, kop = kopMet(g.eind);
            if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
            return new Response(body, { headers: { ...kop, ETag: tag } });
          }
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
  if (statisch) {
    if (!stat?.ok) return onbeschikbaar();
    try {
      const ruw = await leesAsset(stat.text());
      // C2 (#2712): de oude statische data is groot; bij een storm niet per verzoek opnieuw parsen en verwerken (per isolate onthouden zolang de asset gelijk is).
      let body: string;
      if (statGeheugen?.ruw === ruw) body = statGeheugen.body;
      else { body = JSON.stringify(metHoofdselectie(herstelDag(normaliseerOptioneel(JSON.parse(ruw))), Date.now())); statGeheugen = { ruw, body }; }
      return new Response(body, { status: stat.status, headers: { ...HDR, "Cache-Control": "no-cache" } });
    } catch {
      console.error("data.json: statische data onleesbaar");
      return onbeschikbaar();
    }
  }
  // Ontbrekende, onleesbare of defecte statische data is geen reden om te falen: dan telt alleen de uurdata.
  let S: any = null;
  if (stat?.ok) { try { const j = await leesAsset(stat.json()); if (bruikbaar(j)) S = j; } catch { console.error("data.json: statische data onleesbaar"); } }
  else console.error("data.json: statische data niet op te halen");
  let H = await (uurLezing || leesUur());
  if (H === undefined) console.error("data.json: KV uur lezen mislukt");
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
  // C2 (#2712, rework 2): ontbreekt verse KV-data en is de statische data verouderd, dan geen stille 200: de header maakt dat herkenbaar (een 503 zou ook lokale/KV-loze setups breken);
  // de client controleert de ouderdom zelf (`dataVerouderd`) en toont de waarschuwing.
  const verouderd = dataVerouderd(out);
  const tag = await etag(body), kop = { ...kopMet(eind), ...(verouderd ? { "X-Data-Verouderd": "1" } : {}) };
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
// Eigen verlooptijden in de cache-entry (C1): vers tot X-Edge-Tot, daarna tot X-Edge-Hard nog bruikbaar terwijl op de achtergrond wordt ververst.
const EDGE_TOT = "X-Edge-Tot", EDGE_HARD = "X-Edge-Hard", EDGE_CC = "X-Edge-Cc";

export const dagdataEdge = async (ctx: Ctx, video = true): Promise<Response> => {
  const { request } = ctx;
  const cache = edgeCache();
  if (!cache) return dagdata(ctx, video);
  const u = new URL(request.url);
  const variant = u.searchParams.has("statisch") ? "statisch" : "live";
  const sleutelUrl = `${u.origin}/data.json?_ec=v2812-verif3-rubriek3-intrekking-${variant}-${dag()}${video ? "" : "-zv"}`;
  const sleutel = new Request(sleutelUrl);
  const inm = request.headers.get("If-None-Match");
  const uitCache = (r: Response, body: string | null) => {
    const tag = r.headers.get("ETag");
    if (tag && etagPast(inm, tag)) { const h = new Headers(r.headers); return antwoord(304, null, h); }
    return antwoord(r.status, body, new Headers(r.headers));
  };
  // Gedeelde bouw per isolate: gelijktijdige missers (en de achtergrondverversing) delen één berekening; alleen geslaagde antwoorden worden bewaard.
  const bouw = (): { p: Promise<{ status: number; body: string; headers: [string, string][] }>; maker: boolean } => {
    let p = lopendeBouw.get(sleutelUrl);
    if (p) return { p, maker: false };
    // Zonder If-None-Match van deze bezoeker: de gedeelde berekening geeft altijd de volledige body.
    const kaal = new Request(request.url, { method: "GET" });
    p = (async () => {
      const r = await dagdata({ ...ctx, request: kaal }, video);
      const headers: [string, string][] = [];
      r.headers.forEach((v, k) => { if (!(variant === "statisch" && r.status === 200 && k.toLowerCase() === "cache-control")) headers.push([k, v]); });
      // de statische terugval (no-cache voor de browser) mag wel kort op de rand staan: juist bij een storm wordt hij massaal gevraagd
      if (variant === "statisch" && r.status === 200) headers.push(["Cache-Control", `public, max-age=0, s-maxage=${Math.max(0, Math.min(120, Math.floor((cacheGrens(Date.now()) - Date.now()) / 1000)))}`]);
      return { status: r.status, body: await r.text(), headers };
    })();
    lopendeBouw.set(sleutelUrl, p);
    const klaar = () => { if (lopendeBouw.get(sleutelUrl) === p) lopendeBouw.delete(sleutelUrl); };
    p.then(klaar, klaar);
    return { p, maker: true };
  };
  const bewaar = async (g: { status: number; body: string; headers: [string, string][] }) => {
    const cc = new Headers(g.headers).get("Cache-Control") || "";
    if (g.status !== 200 || /no-store|no-cache|s-maxage=0\b/i.test(cc)) return; // een 503 (no-store) blijft ongecachet
    const smax = Number(/s-maxage=(\d+)/i.exec(cc)?.[1] || 0), swr = Number(/stale-while-revalidate=(\d+)/i.exec(cc)?.[1] || 0), nu = Date.now();
    const h = new Headers(g.headers);
    h.set(EDGE_CC, cc); h.set(EDGE_TOT, String(nu + smax * 1000)); h.set(EDGE_HARD, String(nu + (smax + swr) * 1000));
    h.set("Cache-Control", `public, max-age=${smax + swr}`);
    try { await cache.put(sleutel, antwoord(200, g.body, h)); } catch { console.error("data.json: edgecache schrijven mislukt"); }
  };
  const naarClient = (hit: Response, body: string, verouderd: boolean) => {
    const h = new Headers(hit.headers), cc = h.get(EDGE_CC);
    for (const k of [EDGE_TOT, EDGE_HARD, EDGE_CC]) h.delete(k);
    if (cc) h.set("Cache-Control", verouderd ? "public, max-age=0, must-revalidate" : cc);
    return uitCache(new Response(null, { status: hit.status, headers: h }), body);
  };
  try {
    const hit = await cache.match(sleutel);
    if (hit) {
      const nu = Date.now(), tot = hit.headers.get(EDGE_TOT), hard = hit.headers.get(EDGE_HARD);
      const body = await hit.text();
      if (!tot || nu < Number(tot)) return naarClient(hit, body, false);
      // Verlopen maar binnen het swr-venster: meteen het eerdere goede antwoord geven en op de achtergrond verversen (niemand wacht op de herbouw).
      if (hard && nu < Number(hard) && !(variant === "live" && inm)) {
        const { p, maker } = bouw();
        if (maker) {
          const verversen = p.then(bewaar).catch(() => console.error("data.json: achtergrondverversing mislukt"));
          if (ctx.waitUntil) ctx.waitUntil(verversen);
        }
        return naarClient(hit, body, true);
      }
    }
  } catch { console.error("data.json: edgecache lezen mislukt"); }
  const { p, maker } = bouw();
  const g = await p;
  const res = antwoord(g.status, g.body, g.headers);
  if (maker) {
    const opslaan = bewaar(g);
    if (ctx.waitUntil) ctx.waitUntil(opslaan); else await opslaan;
  }
  return uitCache(res, g.body);
};
