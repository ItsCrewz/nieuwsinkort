import { verseYoutube, YOUTUBE_MAX_LEEFTIJD } from "./youtube-api";
import { publiekePrimaireKaart } from "./primaire-bronnen";
import { aparteKaart, officieleKaart } from "./aparte-kaart";
// Cloudflare Pages Function: /data.json = data.json van de routine (08:00, statisch in dist/)
// samengevoegd met de uur-update uit KV (Worker "nieuwsinkort-uur", elk kwartier 06–23).
// - samenvattingen, "In het kort" en kernpunten van de routine blijven staan;
// - nieuwere berichten van het uur komen erbovenop, weer en filmpjes worden ververst;
// - geen of verouderde uur-data (of ?statisch=1) -> gewoon de statische data.json.
import { corrigeerRubriek } from "./rubriekcorrectie";
import { BRAND_AI, BRAND_SAMENVATTING, corrigeerData, corrigeerItem, INGETROKKEN_BERICHTEN, OUDE_BRONVERMELDING, pastBij } from "./correcties";
import { artikelTijd } from "./artikeldatums";
import type { Item } from "./types";
import { artikelId, linkId, oudeLinkId } from "./artikelid";
import { openPubliekeKaart } from "./open-bronnen";
import { openKaart } from "./open-kaart";
import { ontdubbelDag } from "./dagontdubbel";
import { magPubliceren, schoonPubItem } from "./publicatie";
import { veiligGepubliceerdItem, metOorspronkelijkeKoppen } from "./publicatie-verificatie";
import { hoofdselectie } from "./hoofdselectie";
import { normLink as norm } from "./linknorm";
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

// Tijdstippen van de redactionele hotfixes, ook voor eerder opgeslagen dagdata.
const HEESWIJK_CORRECTIE = Date.parse("2026-12-30T11:05:46+01:00");
const BRAND_CORRECTIE = Date.parse("2026-12-28T10:52:15+01:00");
function corrigeerMetDatum<T>(data: T): T {
  return corrigeerData(data, (item) => {
    const uit = corrigeerItem(item);
    if (uit === item) return uit;
    const i = item as Item, gecorrigeerd = uit as Item, gewijzigd = artikelTijd(i.gewijzigd);
    if (i.kop === gecorrigeerd.kop && i.ai === gecorrigeerd.ai && i.samenvatting === gecorrigeerd.samenvatting) return item;
    const correctie = i.id === "47jfbzvx" && i.kop !== gecorrigeerd.kop ? HEESWIJK_CORRECTIE
      : gecorrigeerd.ai === BRAND_AI && gecorrigeerd.samenvatting === BRAND_SAMENVATTING ? BRAND_CORRECTIE : NaN;
    return correctie >= artikelTijd(i.gepubliceerd ?? i.t) && !(gewijzigd >= correctie)
      ? { ...uit, gewijzigd: correctie } : uit;
  });
}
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
export function voorafTekst(iso: string, tag: string, body: string, nu = Date.now()): string {
  let eind = Math.min(cacheGrens(nu), nu + 3600e3);
  try {
    const data = JSON.parse(body); // ook niet voorbij het verval van de oudste artikelvideo: het snelle pad parset niet
    eind = Math.min(eind, nu + videoCacheMs(data, nu), ...verseYoutube(data.artikelVideos, nu).map((v) => v.opgehaald + YOUTUBE_MAX_LEEFTIJD));
  } catch { eind = nu; } // onleesbaar: de Function verwerkt zelf
  // De voorbewerkte respons moet ook dezelfde selectieregels hebben als Pages.
  return `${iso}\n${tag} klaar=${Math.floor(eind)} v=8 rubriek=3 selectie=2\n${body}`;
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
  const data = corrigeerMetDatum(zonderOverzichten(data0));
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
  // Pas dit na de merge toe: een wachtend bericht kan een achterhaalde routineversie intrekken.
  const publiceerbaar = (i: any) => i?.geverifieerd === true && !i.alleenLink && magPubliceren(i);
  const hercontrole = new Set<string>(Array.isArray(d0.hercontrole) ? d0.hercontrole : []);
  for (const i of toegestaneItems) if (i?.alleenLink === true) {
    const id = artikelId(i);
    if (id) hercontrole.add(id);
    for (const b of Array.isArray(i.bronnen) ? i.bronnen : []) if (typeof b?.href === "string" && b.href) {
      hercontrole.add(linkId(b.href));
      hercontrole.add(oudeLinkId(b.href));
    }
  }
  const items = toegestaneItems.every((i) => publiceerbaar(i) && schoonPubItem(i) === i) ? toegestaneItems : toegestaneItems.filter(publiceerbaar).map(schoonPubItem);
  const ingedeeld = items.map(corrigeerRubriek);
  const dagItems = ontdubbelDag(ingedeeld.some((i, n) => i !== items[n]) ? ingedeeld : items);
  const selectie = hoofdselectie(dagItems, nu);
  return { ...data, ...("artikelVideos" in d0 ? { artikelVideos: verseYoutube(d0.artikelVideos, nu) } : {}), ...(Array.isArray(data?.items) ? { items: dagItems } : {}), ...(perItem.length ? { ingetrokken } : {}), ...(hercontrole.size ? { hercontrole: [...hercontrole] } : {}), hoofdselectie: selectie } as T & { hoofdselectie: typeof selectie };
}

/** Velden die de site niet leest (alleen diagnose); weg uit de respons. */
export function slim(d: any) {
  if (!d || typeof d !== "object") return d;
  const { ontdubbeld, routine_gegenereerd, oud, linkkaartRss, linkkaartBronnen, ...rest } = d;
  if ("artikelVideos" in rest) rest.artikelVideos = verseYoutube(rest.artikelVideos);
  // ft/fd = oorspronkelijke feedtitel en -beschrijving per bron (alleen voor de sportindeling in de Worker)
  const zonderFeedtekst = (i: any) => {
    if (i?.nachtPromotie) {
      const { nachtPromotie, ...publiek } = i;
      i = publiek;
    }
    return Array.isArray(i?.bronnen) && i.bronnen.some((b: any) => b && typeof b === "object" && ("ft" in b || "fd" in b)) ? { ...i, bronnen: i.bronnen.map((bron: any) => { if (!bron || typeof bron !== "object") return bron; const { ft, fd, ...b } = bron; return b; }) } : i;
  };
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

export function merge(S: any, H: any, nu = Date.now()) {
  S = zonderOverzichten(S);
  H = zonderOverzichten(H);
  const uurTijd = typeof H?.gegenereerd === "string" ? Date.parse(H.gegenereerd) : NaN;
  if (!Number.isFinite(uurTijd) || uurTijd > nu + TOEKOMST_MARGE || dataVerouderd(H, nu)) return S;
  const uurDag = ams(uurTijd).iso;
  const statischeDag = S?.gegenereerd ? dag(S.gegenereerd) : "";
  if (statischeDag === ams(nu).iso && statischeDag > uurDag) return S;
  const sOk = statischeDag === uurDag;
  const base = sOk ? { ...S } : { items: [], filmpjes: [] };
  const geblokkeerd = new Set<string>(Array.isArray(H.ytGeblokkeerd) ? H.ytGeblokkeerd : []);
  const toegestaan = (v: any) => {
    const id = youtubeId(v.embed || "") || youtubeId(v.href || "");
    return !id || !geblokkeerd.has(id);
  };
  const routineTijd = sOk ? Date.parse(S.gegenereerd) : -Infinity;
  const hNieuwer = uurTijd > routineTijd;
  const routine: any[] = (corrigeerMetDatum(metOorspronkelijkeKoppen(base, H)).items || []).filter(magPubliceren).map(schoonPubItem).map(veiligGepubliceerdItem).filter((i: any) => !openKaart(i) && !aparteKaart(i));
  const links = (i: any) => (i.bronnen || []).map((b: any) => typeof b?.href === "string" ? norm(b.href) : "").filter(Boolean);
  const sLinks = routine.map((i: any) => new Set<string>(links(i)));
  const ids = routine.map((i) => i.id);
  const vervangen = new Set<number>();
  const uurItems = corrigeerMetDatum(metOorspronkelijkeKoppen(alleenVandaag(H, nu, true), base)).items.filter(magPubliceren).map(schoonPubItem).map(veiligGepubliceerdItem).map(publiekePrimaireKaart).filter((i: any) => i !== null);
  const nieuw = uurItems.flatMap((i: any) => {
    if (officieleKaart(i)) return [i];
    const uurLinks = links(i);
    const id = typeof i.id === "string" && /^[a-z0-9]{8}$/.test(i.id) ? i.id : "";
    const matches = sLinks.map((set, n) => !vervangen.has(n) && ((id && id === ids[n]) || uurLinks.some((link: string) => set.has(link))) ? n : -1).filter((n) => n >= 0);
    if (!matches.length) return [i];
    const isHerzien = (b: any) => i.kop !== b.kop || (i.bijgewerkt && i.bijgewerkt !== b.bijgewerkt);
    // De linkkaart verving deze routinekaarten al vóór de nachtelijke verificatie.
    const nachtPromotie = hNieuwer && i.nachtPromotie === true && i.geverifieerd === true && !i.alleenLink;
    // Ook een geverifieerde herziening overdag vervangt alle geraakte routinekaarten; anders valt de update zelf weg (#1683).
    const promotie = matches.length > 1 && (nachtPromotie || (!!id && hNieuwer && i.geverifieerd === true && !i.alleenLink && matches.some((n) => isHerzien(routine[n]))));
    let gepromoveerd = i;
    for (const n of matches) {
      const bestaand = routine[n];
      const herzien = isHerzien(bestaand);
      const eenduidigeMatch = matches.length === 1 || (id && id === ids[n]);
      const kiesUur = (nachtPromotie || (hNieuwer && i.geverifieerd === true && herzien)) && eenduidigeMatch;
      const eerste = promotie ? gepromoveerd : kiesUur ? i : bestaand;
      const tweede = promotie || kiesUur ? bestaand : i;
      const bronnen = [...(eerste.bronnen || [])];
      const gezien = new Set<string>(links(eerste));
      for (const bron of tweede.bronnen || []) {
        const link = typeof bron?.href === "string" ? norm(bron.href) : "";
        if (link && !gezien.has(link)) { bronnen.push(bron); gezien.add(link); }
      }
      const feitContext = [...new Set([...(eerste.feitContext || []), ...(tweede.feitContext || [])])].sort();
      if (promotie) {
        gepromoveerd = { ...eerste, bronnen, ...(feitContext.length ? { feitContext } : {}) };
        vervangen.add(n);
        continue;
      }
      sLinks[n] = gezien;
      // Bij een herziening of terugval horen kop, tekst en foto's bij de gekozen versie.
      if (kiesUur || (herzien && routineTijd > uurTijd && !bestaand.alleenLink)) {
        routine[n] = { ...eerste, bronnen, ...(feitContext.length ? { feitContext } : {}) };
        continue;
      }
      if (bestaand.alleenLink || i.alleenLink) {
        const kies = hNieuwer ? i : (bestaand.geverifieerd === true ? bestaand : i.geverifieerd === true ? i : bestaand);
        routine[n] = { ...kies, bronnen, ...(feitContext.length ? { feitContext } : {}) };
        continue;
      }
      const verhaal = (x: any) => ({ kop: x.kop || "", tekst: `${x.ai || ""} ${x.samenvatting || ""}`, tijd: x.t || 0 });
      const zelfde = !!i.kop && (i.kop === bestaand.kop || zelfdeVerhaal(verhaal(i), verhaal(bestaand)));
      const beelden = (zelfde || routineTijd === uurTijd) ? [...new Set([bestaand, i].flatMap((x) => [...(x.beelden || []), ...(x.beeld ? [x.beeld] : [])]))] : [];
      const samen = { ...bestaand, bronnen, ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
      if (zelfde) for (const veld of ["ai", "samenvatting", "punten", "meer"]) {
        const waarde = i[veld];
        const bruikbaar = Array.isArray(waarde) ? waarde.length > 0 : typeof waarde === "string" && !!waarde.trim();
        const oud = bestaand[veld];
        const heeftOud = Array.isArray(oud) ? oud.length > 0 : typeof oud === "string" && !!oud.trim();
        if (bruikbaar && (!heeftOud || (hNieuwer && (!i.ruw || bestaand.ruw)))) samen[veld] = waarde;
      }
      if (zelfde && hNieuwer && !i.ruw && (i.ai || i.samenvatting)) samen.ruw = i.ruw;
      routine[n] = samen;
    }
    return promotie ? [gepromoveerd] : [];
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
  const naRoutine = (v: any) => {
    const t = publicatieTijd(v.t, nu);
    return t != null && Number.isFinite(routineTijd) ? t >= routineTijd : (v.tijd || "") >= sTijd;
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
  const routineItems = routine.filter((_, n) => !vervangen.has(n)).map(metMeer);
  const [weerNieuw, weerOud] = hNieuwer ? [H.weer, base.weer] : [base.weer, H.weer];
  // Per veld: de oudere dataset is de basis, de nieuwere overschrijft met geldige velden (ongeldige overschrijven niets).
  const weerVelden = (w: any): [string, any][] => !isObj(w) ? [] : Object.entries(w).filter(([k, v]) => k === "nu" ? isObj(v) : k === "dagen" ? Array.isArray(v) && v.length > 0 : k === "verwachting" ? typeof v === "string" : v != null);
  const weerSamen: any = Object.fromEntries([...weerVelden(weerOud), ...weerVelden(weerNieuw)]);
  const weer = weerSamen.nu || weerSamen.dagen ? weerSamen : undefined;
  return {
    ...base,
    ...((Array.isArray(S?.ingetrokken) || Array.isArray(H.ingetrokken) || itemIntrekkingen(S).length || itemIntrekkingen(H).length) ? { ingetrokken: [...(Array.isArray(S?.ingetrokken) ? S.ingetrokken : []), ...(Array.isArray(H.ingetrokken) ? H.ingetrokken : []), ...itemIntrekkingen(S), ...itemIntrekkingen(H)] } : {}),
    ...((Array.isArray(S?.bewaardeCorrecties) || Array.isArray(H.bewaardeCorrecties)) ? { bewaardeCorrecties: (hNieuwer ? [S, H] : [H, S]).flatMap((d: any) => Array.isArray(d?.bewaardeCorrecties) ? d.bewaardeCorrecties : []) } : {}),
    datum: H.datum || base.datum,
    weer: weer ? { ...weer, verwachting: weer.verwachting || "" } : undefined,
    items: ontdubbelVerhalen([...nieuw.map(metMeer), ...routineItems], new Set(routineItems)),
    filmpjes: (sOk ? [...extraF, ...(base.filmpjes || [])] : H.filmpjes || []).filter(toegestaan),
    ...("artikelVideos" in H ? { artikelVideos: verseYoutube(H.artikelVideos) } : {}),
    bronstats: h.bronstats || base.bronstats,
    gegenereerd: hNieuwer ? H.gegenereerd : S.gegenereerd,
    routine_gegenereerd: sOk ? S.gegenereerd : null,
    uur: { gegenereerd: H.gegenereerd, nieuw: nieuw.length, model: meta?.model, ai: meta?.aiStand || "" },
  };
}

export async function berekenBody(S: any, H: any, sv: any, nu = Date.now()) {
  let out = merge(S, H, nu);
  out = alleenVandaag(out, nu, true);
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
        // V4 t/m v6 kunnen onterecht op alleen link staan of tekst kwijt zijn (#1683). Lees hun oorspronkelijke uurdata.
        if (einde > 11 && !/ v=[456] rubriek=3 selectie=2$/.test(vooraf.slice(11, einde))) {
          const nu = Date.now(), vandaag = dag();
          // Kant-en-klare body van de Worker (C1): geen parse, dagfilter, hoofdselectie of SHA-1 op een koude miss.
          const klaar = /^(W\/"[0-9a-f]{40}") klaar=(\d+) v=8 rubriek=3 selectie=2$/.exec(vooraf.slice(11, einde));
          if (klaar && vooraf.slice(0, 10) === vandaag && nu < Number(klaar[2])) {
            const tag = klaar[1], kop = kopMet(Number(klaar[2]));
            const ruw = vooraf.slice(einde + 1);
            // Alleen een mogelijk verouderde body parsen en na correcties een nieuwe ETag maken.
            if (ruw.includes("0900-0904") || /"(?:dag_samenvatting|tab_samenvatting)"/.test(ruw) || OUDE_BRONVERMELDING.test(ruw)) {
              const parsed = JSON.parse(ruw), fix = zonderOverzichten(corrigeerMetDatum(parsed));
              if (fix !== parsed) { const nieuw = JSON.stringify(fix), t = await etag(nieuw); return etagPast(request.headers.get("If-None-Match"), t) ? new Response(null, { status: 304, headers: { ...kop, ETag: t } }) : new Response(nieuw, { headers: { ...kop, ETag: t } }); }
            }
            if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
            return new Response(ruw, { headers: { ...kop, ETag: tag } });
          }
          let g = voorafGeheugen;
          if (!g || g.vooraf !== vooraf || g.dag !== vandaag || g.tot <= nu) {
            const data = herstelDag(normaliseerOptioneel(JSON.parse(vooraf.slice(einde + 1))));
            const gefilterd = alleenVandaag(data, nu);
            const body = JSON.stringify(metHoofdselectie({ ...data, ...(Array.isArray(data.filmpjes) ? { filmpjes: gefilterd.filmpjes } : {}) }, nu));
            g = voorafGeheugen = { vooraf, dag: vandaag, tot: Math.min(nu + 30e3, cacheGrens(nu), nu + videoCacheMs(gefilterd, nu)), body, tag: await etag(body), eind: Math.min(cacheGrens(nu), nu + videoCacheMs(gefilterd, nu)) };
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
  try { out = alleenVandaag(out, nuFilter, true); } catch { console.error("data.json: dagfilter mislukt"); }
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
    try { out = alleenVandaag(out, nuFilter, true); } catch { console.error("data.json: dagfilter mislukt"); }
    eind = nuFilter + videoCacheMs(out, nuFilter);
  }
  const body = JSON.stringify(slim(metHoofdselectie(out, nuFilter)));
  // C2 (#2712, rework 2): ontbreekt verse KV-data en is de statische data verouderd, dan geen stille 200: de header maakt dat herkenbaar (een 503 zou ook lokale/KV-loze setups breken);
  // de client controleert de ouderdom zelf (`dataVerouderd`) en toont de waarschuwing.
  const verouderd = dataVerouderd(out);
  // Terugval (geen bruikbare uurdata of verouderd) mag een goede dagcache niet vervangen (dagdataEdge).
  const tag = await etag(body), kop = { ...kopMet(eind), ...(verouderd ? { "X-Data-Verouderd": "1" } : {}), ...(!H || dataVerouderd(H) ? { "X-Data-Terugval": "1" } : {}) };
  if (etagPast(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers: { ...kop, ETag: tag } });
  return new Response(body, { headers: { ...kop, ETag: tag } });
};

// Edgecache (C1, #2712): Pages Functions worden niet vanzelf gecachet. Eén verwerkt antwoord per colo, per dag en per variant (statisch of live) voor
// de duur van s-maxage. Lijst en berichtdetail delen de live-cache; willekeurige queryparameters delen dezelfde sleutel.
// Gelijktijdige missers delen één berekening per isolate.
type EdgeData = { status: number; body: string; headers: [string, string][] };
type EdgeTreffer = { hit: Response; body: string; tot: number; hard: number };
const lopendeBouw = new Map<string, Promise<EdgeData | EdgeTreffer>>();
const edgeCache = (): { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } | undefined => {
  try { return (globalThis as any).caches?.default; } catch { return undefined; } // geen cache-API (tests, lokaal): rechtstreeks bouwen
};
const antwoord = (status: number, body: string | null, h: Headers | [string, string][]) => new Response(status === 304 || status === 204 ? null : body, { status, headers: h });
// Eigen verlooptijden: na X-Edge-Tot kan tot X-Edge-Hard het vorige antwoord nog als terugval dienen.
const EDGE_TOT = "X-Edge-Tot", EDGE_HARD = "X-Edge-Hard", EDGE_CC = "X-Edge-Cc";
// Houd ruimte over voor de overdracht vóór de browser na 8 seconden afbreekt.
const EDGE_WACHT_MS = 4000;
const isTerugval = (h: Headers) => h.has("X-Data-Terugval") || h.has("X-Data-Verouderd");
// De browser krijgt geen swr: /data.json mag niet achterlopen op de detailpagina, die dezelfde edgecache leest.
const browserCc = (cc: string, rest: number) => `public, max-age=${Math.min(Number(/(?:^|, *)max-age=(\d+)/i.exec(cc)?.[1] || 0), rest)}, s-maxage=${rest}, must-revalidate`;

export const dagdataEdge = async (ctx: Ctx, video = true): Promise<Response> => {
  const { request } = ctx;
  const cache = edgeCache();
  if (!cache) return dagdata(ctx, video);
  const u = new URL(request.url);
  const variant = u.searchParams.has("statisch") ? "statisch" : "live";
  const sleutelUrl = `${u.origin}/data.json?_ec=r1669-verif8-rubriek3-selectie2-${variant}-${dag()}${video ? "" : "-zv"}`;
  const sleutel = new Request(sleutelUrl);
  const inm = request.headers.get("If-None-Match");
  const uitCache = (r: Response, body: string | null) => {
    const tag = r.headers.get("ETag");
    if (tag && etagPast(inm, tag)) { const h = new Headers(r.headers); return antwoord(304, null, h); }
    return antwoord(r.status, body, new Headers(r.headers));
  };
  // Gedeelde bouw per isolate: gelijktijdige missers en verzoeken na cacheverval delen één berekening; alleen geslaagde antwoorden worden bewaard.
  const bouw = () => {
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
      const g = { status: r.status, body: await r.text(), headers };
      // Een volgende live-aanvraag moet de nieuwe versie al kunnen lezen.
      if (variant === "live") return (await bewaar(g)) ?? g;
      return g;
    })();
    lopendeBouw.set(sleutelUrl, p);
    const klaar = () => { if (lopendeBouw.get(sleutelUrl) === p) lopendeBouw.delete(sleutelUrl); };
    p.then(klaar, klaar);
    return { p, maker: true };
  };
  const bewaar = async (g: EdgeData) => {
    const h = new Headers(g.headers), cc = h.get("Cache-Control") || "";
    if (g.status !== 200 || /no-store|no-cache|s-maxage=0\b/i.test(cc)) return; // een 503 (no-store) blijft ongecachet
    if (variant === "live" && isTerugval(h)) return;
    const smax = Number(/s-maxage=(\d+)/i.exec(cc)?.[1] || 0), swr = Number(/stale-while-revalidate=(\d+)/i.exec(cc)?.[1] || 0), nu = Date.now();
    h.set(EDGE_CC, cc); h.set(EDGE_TOT, String(nu + smax * 1000)); h.set(EDGE_HARD, String(nu + (smax + swr) * 1000));
    h.set("Cache-Control", `public, max-age=${smax + swr}`);
    // Tijdens een KV-lezing kan een andere isolate al een versie hebben gepubliceerd, ook met dezelfde gegenereerd-tijd.
    // Controle en write zijn tussen isolates niet atomair: bekend, geaccepteerd eventual-consistency-venster (max. s-maxage), opvolging in #1801.
    if (variant === "live") {
      const actueel = await leesCache(true);
      if (actueel && Date.now() < actueel.tot) return actueel;
    }
    try { await cache.put(sleutel, antwoord(200, g.body, h)); } catch { console.error("data.json: edgecache schrijven mislukt"); }
  };
  const naarClient = (hit: Response, body: string, rest: number) => {
    const h = new Headers(hit.headers), cc = h.get(EDGE_CC);
    for (const k of [EDGE_TOT, EDGE_HARD, EDGE_CC]) h.delete(k);
    if (cc) h.set("Cache-Control", browserCc(cc, rest));
    return uitCache(new Response(null, { status: hit.status, headers: h }), body);
  };
  const leesCache = async (alleenVers = false): Promise<EdgeTreffer | undefined> => {
    try {
      const hit = await cache.match(sleutel);
      if (!hit || (variant === "live" && isTerugval(hit.headers))) return;
      const tot = Number(hit.headers.get(EDGE_TOT) ?? Infinity), hard = Number(hit.headers.get(EDGE_HARD) ?? tot);
      if (Date.now() >= (alleenVers ? Math.min(tot, hard) : hard)) return;
      return { hit, body: await hit.text(), tot, hard };
    } catch { console.error("data.json: edgecache lezen mislukt"); }
  };
  const eerste = await leesCache();
  const cacheAntwoord = (data: NonNullable<typeof eerste>) =>
    naarClient(data.hit, data.body, Math.max(0, Math.floor((data.tot - Date.now()) / 1000)));
  if (eerste && Date.now() < eerste.tot) return cacheAntwoord(eerste);
  const { p, maker } = bouw();
  const goedeTerugval = async () => {
    const actueel = variant === "live" ? await leesCache() : undefined;
    if (actueel && Date.now() < actueel.hard) return cacheAntwoord(actueel);
    if (eerste && Date.now() < eerste.hard) return cacheAntwoord(eerste);
  };
  let g: EdgeData | EdgeTreffer;
  try { g = await (variant === "live" && eerste ? begrens(p, EDGE_WACHT_MS) : p); }
  catch (e) {
    const oud = await goedeTerugval();
    if (oud) {
      ctx.waitUntil?.(p.catch(() => { /* de verversing is al opgevangen */ }));
      return oud;
    }
    if (variant !== "live" || !eerste) throw e;
    g = await p;
  }
  if ("hit" in g) return cacheAntwoord(g);
  const terugval = variant === "live" && isTerugval(new Headers(g.headers));
  if (g.status >= 500 || terugval) {
    const oud = await goedeTerugval();
    if (oud) return oud;
  }
  const res = antwoord(g.status, g.body, g.headers);
  const cc = res.headers.get("Cache-Control");
  if (terugval) res.headers.set("Cache-Control", "no-store");
  else if (variant === "live" && cc?.includes("s-maxage")) res.headers.set("Cache-Control", browserCc(cc, Number(/s-maxage=(\d+)/i.exec(cc)![1])));
  if (maker && variant === "statisch") {
    const opslaan = bewaar(g);
    if (ctx.waitUntil) ctx.waitUntil(opslaan); else await opslaan;
  }
  return uitCache(res, g.body);
};
