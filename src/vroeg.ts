import { ams } from "./tijd";
// Vroege data.json-fetch: index.html start hem al tijdens het parsen (parallel aan het JS-bundel);
// de eerste load() in useData neemt die promise over; latere verversingen halen zelf op (zonder no-cache: ETag en edgecache volstaan).
export function neemVroegeData(w: { __vroegData?: Promise<Response> } = window as any): Promise<Response> | null {
  const p = w.__vroegData;
  delete w.__vroegData; // eenmalig: latere verversingen halen zelf op
  return p ?? null;
}

// Elke poging krijgt één tijdslimiet voor zowel de respons als de body.
const LAADTIJD_MS = 8000;

// Mislukte poging; `tijdelijk` = serverstoring (5xx), overbelasting (429) of time-out: dan direct opnieuw /data.json aanroepen helpt niet en vergroot de storm.
export class LaadFout extends Error {
  constructor(bericht: string, readonly tijdelijk: boolean) { super(bericht); }
}
const tijdelijkeStatus = (s: number) => s === 429 || s >= 500;

// `start` krijgt een AbortSignal (L1, #2712): bij een time-out wordt de eigen fetch echt afgebroken i.p.v. alleen genegeerd.
// De vroege fetch van index.html wordt via `window.__vroegAfbreek` afgebroken (zie index.html); hier wordt hij alleen genegeerd.
async function leesData(start: (signal: AbortSignal) => Promise<Response>, tijd: number, bijTijd?: () => void): Promise<any> {
  let timer: ReturnType<typeof setTimeout>;
  const ctl = new AbortController();
  try {
    return await Promise.race([
      (async () => {
        const r = await start(ctl.signal);
        if (!r.ok) throw new LaadFout(String(r.status), tijdelijkeStatus(r.status));
        const data = await r.json();
        if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Ongeldige data");
        return data;
      })(),
      new Promise<never>((_, afwijs) => { timer = setTimeout(() => { ctl.abort(); try { bijTijd?.(); } catch { /* afbreken is best effort */ } afwijs(new LaadFout("Laadtijd verstreken", true)); }, tijd); }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

// Antwoorden uit de statische terugval (`?statisch=1`): kunnen weken oud zijn; de aanroeper controleert dat met `dataVerouderd`.
// Ook een verse statische terugval blijft als terugval herkenbaar (`isTerugval`), zodat de UI hem als zodanig kan tonen.
const terugvallen = new WeakSet<object>();
export const isTerugval = (d: unknown): boolean => typeof d === "object" && d !== null && terugvallen.has(d);
export async function laadTerugval(ophalen: typeof fetch = fetch, tijd = LAADTIJD_MS): Promise<any> {
  const d = await leesData((signal) => ophalen("/data.json?statisch=1", { signal }), tijd); // geen no-cache: ETag/edge volstaan (H3)
  terugvallen.add(d);
  return d;
}

export interface LaadOpties {
  /** false = bij een mislukking de fout doorgeven (de aanroeper kiest dan eerst offline data en daarna `laadTerugval`). */
  terugval?: boolean;
  /** Wachttijd (ms) vóór de ene herpoging na een niet-tijdelijke fout; standaard 300–1200 ms willekeurig. */
  jitter?: () => number;
  /** Breekt de vroege fetch van index.html af bij een time-out (L1). */
  breekVroegAf?: () => void;
}
const standaardJitter = () => 300 + Math.random() * 900;

// Bij 429, 5xx of een time-out volgt GEEN tweede /data.json-verzoek (C2, #2712): offline data of de statische terugval.
// Andere tijdelijke fouten (netwerkfout, onleesbare body) krijgen één herpoging, na korte jitter. Hooguit 2 verzoeken naar /data.json
// plus de terugval, en geen storm: de gedeelde edgecache vangt de rest op.
export async function laadData(vroeg: Promise<Response> | null, ophalen: typeof fetch = fetch, tijd = LAADTIJD_MS, o: LaadOpties = {}): Promise<any> {
  const live = (eerste: Promise<Response> | null, bijTijd?: () => void) => leesData((signal) => eerste ?? ophalen("/data.json", { signal }), tijd, bijTijd);
  try {
    return await live(vroeg, o.breekVroegAf);
  } catch (eerste) {
    let fout: unknown = eerste;
    if (vroeg && !(eerste instanceof LaadFout && eerste.tijdelijk)) {
      await new Promise((klaar) => setTimeout(klaar, (o.jitter ?? standaardJitter)()));
      try { return await live(null); } catch (tweede) { fout = tweede; }
    }
    if (o.terugval === false) throw fout;
    return laadTerugval(ophalen, tijd);
  }
}

/** Verouderd = niet van vandaag (Amsterdam); gisteren telt tot 06:00 nog als actueel. Zonder geldige `gegenereerd` is data ook verouderd. */
export function dataVerouderd(data: unknown, nu = Date.now()): boolean {
  const g = typeof (data as { gegenereerd?: unknown } | null)?.gegenereerd === "string" ? Date.parse((data as { gegenereerd: string }).gegenereerd) : NaN;
  if (!Number.isFinite(g)) return true;
  const dag = ams(g).iso, vandaag = ams(nu);
  if (dag === vandaag.iso) return false;
  return !(vandaag.h < 6 && dag === ams(nu - 24 * 3600e3).iso);
}
