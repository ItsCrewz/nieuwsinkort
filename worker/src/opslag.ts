// Opslagbeleid van de uur-Worker (#452): KV (1.000 schrijfacties per dag) alleen bij wijziging, met een hartslag
// van 50 minuten zodat een uurlijkse cron gedrag en inhoud houdt. State en caches staan primair in DO-opslag.
// Pure logica (geen Cloudflare-imports), getest met nep-opslag in tests/kv-opslag.test.ts.
import { zonderOphaaltijd } from "../../src/youtube-api";
import type { OpenRouterOpslag, Teller } from "./llm";

/** Hartslag: bij uurlijks draaien (±60 min tussen runs) is een schrijfactie altijd "aan de beurt"; 50, niet 60, vangt jitter op. */
export const HARTSLAG_MS = 50 * 60e3;
export const DAG_MS = 24 * 3600e3;
/** Inhoud naar KV (uur, data-vooraf) hooguit zo vaak, ook als de hash verandert (#465: runs elke 5 minuten); `meer` hooguit elke 30 minuten. */
export const PUBLICEER_MIN_MS = 10 * 60e3;
export const MEER_MIN_MS = 30 * 60e3;
/** Dagrem op KV-writes (limiet 1.000/dag): boven REM_LANGZAAM publiceren hooguit elke 30 minuten, boven REM_HARTSLAG alleen nog de hartslag. */
export const REM_LANGZAAM = 650;
export const REM_HARTSLAG = 850;
export const OG_MAX = 3000;
export const OG_TTL_MS = 3 * DAG_MS;
export const IG_TTL_MS = 20 * 3600e3;
export const TELLERS_MAX = 48;

type Opslag = any; // DurableObjectStorage of nep-opslag
type Kv = any;
export const OPENROUTER_TELLER = "openrouter:account";

type TellerLezer = { get<T>(sleutel: string): Promise<T | undefined> };
type TellerOpslag = TellerLezer & {
  transaction<T>(fn: (txn: TellerLezer & { put(sleutel: string, stand: Teller): Promise<unknown> }) => Promise<T>): Promise<T>;
};
/** Eén stand voor alle runs, ook als het schrijven van de artikelstate wordt onderbroken. */
export function openRouterOpslag(opslag: TellerOpslag, oud?: Teller): OpenRouterOpslag {
  const lees = async (bron: TellerLezer) => (await bron.get<Teller>(OPENROUTER_TELLER)) ?? structuredClone(oud);
  return (wijzig) => wijzig ? opslag.transaction(async (txn) => {
    const nieuw = wijzig(await lees(txn));
    if (nieuw) await txn.put(OPENROUTER_TELLER, nieuw);
    return nieuw;
  }) : lees(opslag);
}

// ---------------------------------------------------------------- tellers
export interface Tel { kv: Kv; opslag: Opslag; kvN(): number; kvSleutels(): string[]; doN(): number }

/** Wikkelt KV en DO-opslag in tellende proxy's: elke put/delete telt (ook een mislukte poging, zoals de limiet). Per-item og:/ig:-sleutels komen niet in de lijst. */
export function maakTel(kv: Kv, opslag: Opslag): Tel {
  let kvN = 0, doN = 0;
  const sleutels: string[] = [];
  const kvP = kv && new Proxy(kv, { get(t, p) {
    const f = Reflect.get(t, p);
    if (typeof f !== "function") return f;
    if (p === "put" || p === "delete") return (k: string, ...a: unknown[]) => { kvN++; if (!/^(og|ig):/.test(k) && !sleutels.includes(k)) sleutels.push(k); return f.call(t, k, ...a); };
    return f.bind(t);
  } });
  const telDo = (doOpslag: Opslag): Opslag => new Proxy(doOpslag, { get(t, p) {
    const f = Reflect.get(t, p);
    if (typeof f !== "function") return f;
    if (p === "put") return (k: unknown, ...a: unknown[]) => { doN += typeof k === "string" ? 1 : Object.keys(k as object).length; return f.call(t, k, ...a); };
    if (p === "delete") return (k: unknown) => { doN += Array.isArray(k) ? k.length : 1; return f.call(t, k); };
    if (p === "transaction") return (fn: (txn: Opslag) => Promise<unknown>) => f.call(t, (txn: Opslag) => fn(telDo(txn)));
    return f.bind(t);
  } });
  return { kv: kvP, opslag: opslag && telDo(opslag), kvN: () => kvN, kvSleutels: () => [...sleutels], doN: () => doN };
}

export interface TellerRegel { at: string; soort: "run" | "alarm"; kv: number; doWrites: number; leeg?: true }
/** Succesvolle run zonder effect (#478): geen feeds opgehaald, geen KV-writes, geen AI-aanroepen. Een run zonder nieuws haalt wel feeds op en telt dus niet. */
export const legeRun = (r: { ok?: boolean; feeds?: number; kvWritesRun?: number; aiCalls?: number } | null | undefined): boolean => !!r && r.ok === true && r.feeds === 0 && r.kvWritesRun === 0 && r.aiCalls === 0;
/** Laatste 48 regels; get en put volgen direct op elkaar (geen andere await ertussen), dus run en alarm overschrijven elkaar niet. */
export async function voegTellerToe(opslag: Opslag, regel: TellerRegel) {
  const l: TellerRegel[] = (await opslag.get("tellers")) || [];
  l.push(regel);
  await opslag.put("tellers", l.slice(-TELLERS_MAX));
}

// ---------------------------------------------------------------- KV alleen bij wijziging
export type KvStand = Record<string, { at: number; h?: string }>;

/** Schrijven als er nog nooit geschreven is, de inhoud (hash) anders is, de laatste write `max` of ouder is, of de klok terugliep. */
export function moetSchrijven(vorig: { at: number; h?: string } | undefined, h: string | undefined, nu: number, max = HARTSLAG_MS): boolean {
  return !vorig || vorig.at > nu || nu - vorig.at >= max || (h !== undefined && vorig.h !== h);
}

/** KV loopt achter: de gelezen waarde is niet de laatst geschreven versie (`stand`) en ook niet nieuwer. Na de hartslag geldt wat KV geeft, zodat niets blijft hangen. */
export function verouderd(stand: { at: number; h?: string } | undefined, gegenereerd: string | undefined, h: string | undefined, nu: number): boolean {
  return !!stand?.h && nu - stand.at < HARTSLAG_MS && stand.h !== h && !(Date.parse(gegenereerd || "") >= stand.at);
}

/** Minimale tussenpoos tussen inhoudsschrijfacties, afhankelijk van de KV-writes van vandaag; Infinity = alleen de hartslag. */
export function publiceerInterval(kvWritesDag: number): number {
  return kvWritesDag > REM_HARTSLAG ? Infinity : kvWritesDag > REM_LANGZAAM ? 30 * 60e3 : PUBLICEER_MIN_MS;
}

/** Als moetSchrijven, maar een gewijzigde hash telt pas na `interval` sinds de laatste write; de hartslag (50 min) blijft altijd gelden.
 *  Een run in de tussentijd slaat niets over: de volgende toegestane run bouwt de dan actuele stand en publiceert die. */
export function moetPubliceren(vorig: { at: number; h?: string } | undefined, h: string | undefined, nu: number, interval: number): boolean {
  if (!vorig || vorig.at > nu || nu - vorig.at >= HARTSLAG_MS) return true;
  return h !== undefined && vorig.h !== h && nu - vorig.at >= interval;
}

/** Dagteller van KV-writes (UTC-dag, zoals de Cloudflare-limiet) in Runner-opslag. */
export async function leesKvDag(opslag: Opslag, dag: string): Promise<number> {
  const v = (await opslag.get("kvDag")) as { dag: string; n: number } | undefined;
  return v && v.dag === dag ? v.n : 0;
}
/** Telt `n` writes bij (lezen en schrijven direct na elkaar, zodat run en alarm elkaar niet overschrijven). */
export async function telKvDag(opslag: Opslag, dag: string, n: number): Promise<number> {
  if (!n) return leesKvDag(opslag, dag);
  const tot = (await leesKvDag(opslag, dag)) + n;
  await opslag.put("kvDag", { dag, n: tot });
  return tot;
}

/** Voegt wijzigingen samen in de bewaarde stand (lezen en schrijven direct na elkaar; gelijktijdige run en alarm raken elkaars namen niet kwijt). */
export async function bewaarKvStand(opslag: Opslag, wijz: KvStand) {
  if (!Object.keys(wijz).length) return;
  const ks: KvStand = (await opslag.get("kvstand")) || {};
  await opslag.put("kvstand", { ...ks, ...wijz });
}

/** Inhoud van `uur` zonder vluchtige velden: gegenereerd, meta, tijdstempels `ok` en `laatsteFout` (fetchfout met terugval op tc:) in bronstats, de YouTube-storingsmarkering (`storing` + bijbehorende `fout`, #480: geen extra write bij begin/einde van een storing), gegenereerd per taboverzicht (de extractieve tekst krijgt elke run een nieuwe tijd; de UI toont die niet)
 *  en de weervelden die bij elke Buienradar-update (±10 min) wisselen: weer.bijgewerkt, weer.nu (actuele meting) en weer.vandaag (neerslagkans, wind). Die gaan mee met de hartslag of een andere wijziging (#461).
 *  Verwachting, dagen en vooral waarschuwing (KNMI-code) tellen wel mee, zodat een waarschuwing direct live gaat. */
export function uurInhoud(out: any): string {
  const { gegenereerd: _g, meta: _m, bronstats, weer, ...rest } = out;
  const bs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(bronstats || {})) { const { ok: _ok, laatsteFout: _lf, storing, ...r } = v as any; if (storing) delete r.fout; bs[k] = r; }
  let w = weer;
  if (weer && typeof weer === "object") { const { bijgewerkt: _b, nu: _n, vandaag: _v, ...r } = weer; w = r; }
  return zonderOphaaltijd(JSON.stringify({ ...rest, bronstats: bs, weer: w }));
}

/** Gisteren-terugval verandert de publicatiehash van vandaag niet. */
export function uurInhoudVandaag(out: any): string {
  return uurInhoud({ ...out, filmpjes: out.filmpjes.filter((v: any) => !v.gisteren) });
}

// ---------------------------------------------------------------- state in DO-opslag
/** Grote onderdelen van `state` krijgen een eigen sleutel (waarde max 2 MB); de rest staat in `st:rest`. */
export const STATE_DELEN = ["sums", "links", "hashes", "art", "artJ", "diep", "ytEmbed", "samenvatWachtrij", "llm"] as const;
const sl = (d: string) => `st:${d}`;

/** Verwijder de opgeslagen tijdstempel van de verwijderde Dumpert-bron; andere bronnen blijven ongewijzigd. */
export function verwijderDumpertState(st: { okAt?: Record<string, string> }): void {
  if (st.okAt && typeof st.okAt === "object") delete st.okAt["dumpert|dumpert"];
}

export function splitState(st: Record<string, any>): Record<string, string> {
  const uit: Record<string, string> = {}, rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(st)) {
    if (!(STATE_DELEN as readonly string[]).includes(k)) rest[k] = v;
    else if (v !== undefined) uit[sl(k)] = JSON.stringify(v);
  }
  uit["st:rest"] = JSON.stringify(rest);
  return uit;
}

/** Staat in DO-opslag? `json` zijn de gelezen strings, om bij het schrijven alleen gewijzigde delen te vervangen. Geen state = null (migratie: dan KV). */
export async function leesState(opslag: Opslag): Promise<{ st: any; json: Record<string, string>; at: number | null; onvolledig?: boolean } | null> {
  const rest = await opslag.get("st:rest");
  if (typeof rest !== "string") return null;
  const json: Record<string, string> = { "st:rest": rest };
  const st = JSON.parse(rest);
  const delen = await Promise.all(STATE_DELEN.map(async (d) => [d, await opslag.get(sl(d))] as const));
  for (const [d, s] of delen) if (typeof s === "string") { json[sl(d)] = s; st[d] = JSON.parse(s); }
  // st:at = commit-markering: alleen als allerlaatste geschreven, nadat alle delen gelukt zijn (ontbreekt = halve of oude DO-state)
  const at = Number(await opslag.get("st:at"));
  if (at > 0) json["st:at"] = String(at);
  // st:bezig = een schrijfronde is begonnen en niet afgerond: de delen kunnen een mengsel zijn, ook als st:at nog klopt. at: null laat de KV-kopie winnen (kvStateWint).
  const bezig = (await opslag.get("st:bezig")) != null;
  return { st, json, at: at > 0 && !bezig ? at : null, ...(bezig ? { onvolledig: true } : {}) };
}

/** Een DO-waarde mag 2 MB zijn; daaronder blijven we ruim (bytes van de JSON-tekst). */
export const DEEL_MAX = 1.8e6;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** Deze delen zijn caches per sleutel: te groot = de eerste (oudste) sleutels laten vallen tot het past. */
const KRIMPBAAR = ["st:art", "st:artJ", "st:diep"];

function krimp(naam: string, tekst: string): string {
  if (!KRIMPBAAR.includes(naam)) return tekst;
  const e = Object.entries(JSON.parse(tekst));
  while (e.length && bytes(tekst) > DEEL_MAX) { e.splice(0, Math.ceil(e.length / 10)); tekst = JSON.stringify(Object.fromEntries(e)); }
  return tekst;
}

/** Tellers en markeringen die `st:rest` nooit mag verliezen (budget, verbruik, commit-markering). */
const REST_ESSENTIEEL = ["datum", "neuronDag", "neurons", "calls", "runs", "stAt", "officieleNeuronen", "inTok", "outTok", "geschat", "foutN", "okAt"];

/** Te grote `st:rest`: laat de grootste niet-essentiële velden vallen tot het past; null = ook met alleen de essentiële velden te groot. */
function krimpRest(tekst: string): string | null {
  const o = JSON.parse(tekst) as Record<string, unknown>;
  const rest = Object.entries(o).filter(([k]) => !REST_ESSENTIEEL.includes(k)).map(([k, v]) => [k, bytes(JSON.stringify(v) ?? "")] as const).sort((a, b) => b[1] - a[1]);
  for (const [k] of rest) {
    delete o[k];
    const t = JSON.stringify(o);
    if (bytes(t) <= DEEL_MAX) return t;
  }
  return null;
}

/** Alleen de gewijzigde delen schrijven. `st:rest` (neuronenteller, llm-stand) eerst en apart, zodat die nooit mee faalt met een groot deel; `st:llm` als laatste, zodat een mislukking halverwege het llm-verbruik niet half bijschrijft (bewaarLlmDo telt het dan één keer bij).
 *  Een te groot deel wordt (bij art/artJ/diep: na inkorten) niet of verkleind geschreven en gelogd; de vorige DO-versie blijft dan staan. Geeft het aantal writes.
 *  Daarna volgt `st:at` (= st.stAt) als commit-markering, alleen als geen deel is overgeslagen; `status.volledig` meldt dat (false = de KV-kopie moet de stand dragen). */
export async function schrijfState(opslag: Opslag, st: Record<string, any>, vorige: Record<string, string>, status: { volledig: boolean } = { volledig: true }): Promise<number> {
  verwijderDumpertState(st);
  const nieuw = splitState(st), w: [string, string][] = [];
  for (const [k, v] of Object.entries(nieuw)) {
    if (vorige[k] === v) continue;
    let s = bytes(v) <= DEEL_MAX ? v : k === "st:rest" ? "" : krimp(k, v);
    if (k === "st:rest" && !s) {
      // vóór de eerste write beslissen: niets half schrijven, de vorige DO-versie blijft staan
      const k2 = krimpRest(v);
      if (k2 === null) throw new Error(`state-deel st:rest te groot (${bytes(v)} bytes) door essentiële velden, niet geschreven`);
      console.error(`state-deel st:rest te groot (${bytes(v)} bytes), niet-essentiële velden weggelaten`);
      status.volledig = false;
      s = k2;
    }
    if (k !== "st:rest" && bytes(s) > DEEL_MAX) { console.error(`state-deel ${k} te groot (${bytes(s)} bytes), niet geschreven`); status.volledig = false; continue; }
    if (s !== v) console.error(`state-deel ${k} te groot (${bytes(v)} bytes), ingekort`);
    w.push([k, s]);
  }
  const volg = (k: string) => (k === "st:rest" ? 0 : k === "st:llm" ? 2 : 1);
  w.sort((a, b) => volg(a[0]) - volg(b[0]));
  let n = 0;
  const weg = Object.keys(vorige).filter((k) => !(k in nieuw) && k !== "st:at" && k !== "st:bezig");
  // markering vóór de eerste deelwrite; alleen na een complete ronde gewist, dus een onderbreking of overgeslagen deel is bij de volgende lezing te herkennen
  const markeer = w.length > 0 || weg.length > 0;
  if (markeer) { await opslag.put("st:bezig", "1"); n++; }
  for (const [k, s] of w) { if (k === "st:llm") { for (const d of weg) { await opslag.delete(d); n++; } weg.length = 0; } await opslag.put(k, s); n++; }
  for (const d of weg) { await opslag.delete(d); n++; }
  const at = st.stAt === undefined ? undefined : String(st.stAt);
  if (status.volledig && at !== undefined && vorige["st:at"] !== at) { await opslag.put("st:at", at); n++; }
  if (markeer && status.volledig) { await opslag.delete("st:bezig"); n++; }
  return n;
}

/** Calls + tokens van de llm-teller (Groq e.d.) voor één dag. */
const llmSom = (st: any, dag: string) => Object.values(st.llm || {}).reduce((a: number, x: any) => a + (x?.dag === dag ? (x.calls || 0) + (x.tokens || 0) : 0), 0);

/** Wint de KV-kopie van `state` van de DO-opslag? Normaal is KV gelijk of ouder (kopie van een eerdere run). KV wint bij: een latere neuronendag; meer neuronen; een nieuwer `stAt` dan de commit-markering `st:at` van de DO (halve of overgeslagen DO-write: `doAt` null = ontbreekt); of, bij een terugrol naar de vorige Worker (die `stAt` niet bijwerkt en ook zonder neuronen draait), meer `runs` of een hoger llm-totaal op dezelfde dag. `doAt` undefined = markering niet controleren. */
export function kvStateWint(doSt: any, kvSt: any, doAt?: number | null): boolean {
  if (!kvSt || typeof kvSt !== "object" || !doSt) return false;
  const dd = doSt.neuronDag ?? doSt.datum, kd = kvSt.neuronDag ?? kvSt.datum;
  if (typeof kd !== "string" || typeof dd !== "string") return false;
  if (kd !== dd) return kd > dd;
  if ((kvSt.neurons || 0) > (doSt.neurons || 0)) return true;
  if (doAt !== undefined && (doAt === null || (kvSt.stAt || 0) > doAt)) return true;
  if (doAt === undefined && (kvSt.stAt || 0) > (doSt.stAt || 0)) return true;
  if (kvSt.datum === doSt.datum && (kvSt.runs || 0) > (doSt.runs || 0)) return true;
  return llmSom(kvSt, kd) > llmSom(doSt, kd);
}

/** De oude OpenRouter-stand heeft een eigen UTC-dag: een run kan na middernacht nog verzoeken doen. */
export function herstelOpenRouter(a?: Teller, b?: Teller): Teller | undefined {
  if (!a || !b || a.dag !== b.dag) return !a || (b && b.dag > a.dag) ? b : a;
  const ruimste = b.calls > a.calls || (b.calls === a.calls && b.tokens > a.tokens) ? b : a;
  return { ...ruimste, calls: Math.max(a.calls, b.calls), tokens: Math.max(a.tokens, b.tokens),
    ...(a.dagOp || b.dagOp ? { dagOp: true } : {}) };
}

/** Basis na een onderbroken schrijfronde (`st:bezig`) als de KV-kopie wint: de KV-kopie met ten minste de tellers uit DO-opslag van dezelfde neuronendag. OpenRouter volgt zijn eigen dag. */
export function herstelBasis(doSt: any, kvSt: any): any {
  if (!doSt || !kvSt) return kvSt ?? doSt;
  const dd = doSt.neuronDag ?? doSt.datum, kd = kvSt.neuronDag ?? kvSt.datum;
  const openrouter = herstelOpenRouter(kvSt.llm?.[OPENROUTER_TELLER], doSt.llm?.[OPENROUTER_TELLER]);
  if (typeof dd !== "string" || dd !== kd) {
    return openrouter ? { ...kvSt, llm: { ...kvSt.llm, [OPENROUTER_TELLER]: openrouter } } : kvSt;
  }
  const uit = { ...kvSt };
  for (const k of ["neurons", "officieleNeuronen", "calls", "inTok", "outTok", "geschat", "foutN"]) {
    const m = Math.max(Number(kvSt[k]) || 0, Number(doSt[k]) || 0);
    if (m > 0 || kvSt[k] !== undefined || doSt[k] !== undefined) uit[k] = m;
  }
  const som = (x: any) => (x?.dag === kd ? (x.calls || 0) + (x.tokens || 0) : 0);
  const llm = { ...(kvSt.llm || {}) };
  for (const [k, v] of Object.entries<any>(doSt.llm || {})) {
    if (k === OPENROUTER_TELLER) continue;
    const a = llm[k];
    if (!a) { llm[k] = v; continue; }
    if (v?.dag !== kd || a.dag !== kd) { if (v?.dag === kd) llm[k] = v; continue; }
    // calls en tokens afzonderlijk het maximum; venster van de versie met de grootste som (niet samenvoegen: reserveringen zouden dubbel tellen)
    const n: any = { ...(som(v) > som(a) ? v : a), calls: Math.max(a.calls || 0, v.calls || 0), tokens: Math.max(a.tokens || 0, v.tokens || 0) };
    if (a.maand !== undefined || v.maand !== undefined) {
      const mt = a.maand === v.maand ? Math.max(a.maandTokens || 0, v.maandTokens || 0) : undefined;
      if (mt !== undefined) n.maandTokens = mt;
    }
    llm[k] = n;
  }
  if (openrouter) llm[OPENROUTER_TELLER] = openrouter;
  if (Object.keys(llm).length) uit.llm = llm;
  return uit;
}

/** Logregel bij een onvolledige DO-state waar de KV-kopie niet wint: geen KV-kopie, of een kopie van een eerdere dag. */
export const onvolledigMelding = (kvSt: any) => `state in DO-opslag onvolledig (schrijfronde onderbroken); ${kvSt && typeof kvSt === "object" ? "KV-kopie van een eerdere dag" : "geen KV-kopie"}: ga door met de DO-stand`;

/** Wat de alarm nodig heeft (neuronenteller) zonder de grote delen te lezen; null = geen DO-state. */
export async function leesStateRest(opslag: Opslag): Promise<any | null> {
  const rest = await opslag.get("st:rest");
  return typeof rest === "string" ? JSON.parse(rest) : null;
}

// ---------------------------------------------------------------- caches
export type OgCache = Record<string, [string, number]>;
/** Regels ouder dan 3 dagen eruit en maximaal OG_MAX (de nieuwste blijven). */
export function ruimOg(c: OgCache, nu: number): OgCache {
  const l = Object.entries(c).filter(([, [, at]]) => nu - at < OG_TTL_MS);
  if (l.length > OG_MAX) l.sort((a, b) => b[1][1] - a[1][1]).length = OG_MAX;
  return Object.fromEntries(l);
}
export const ogVers = (c: OgCache, sleutel: string, nu: number) => { const r = c[sleutel]; return r && nu - r[1] < OG_TTL_MS ? r : undefined; };

export type IgCache = { map: Record<string, [string, number]>; vuil: boolean };
export function ruimIg(map: IgCache["map"], nu: number): IgCache["map"] {
  return Object.fromEntries(Object.entries(map).filter(([, [, at]]) => nu - at < IG_TTL_MS));
}
