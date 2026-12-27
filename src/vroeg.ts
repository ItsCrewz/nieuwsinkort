import { ams } from "./tijd";
// Vroege data.json-fetch: index.html start hem al tijdens het parsen (parallel aan het JS-bundel);
// de eerste load() in useData neemt die promise over. Daarna altijd een verse fetch.
export function neemVroegeData(w: { __vroegData?: Promise<Response> } = window as any): Promise<Response> | null {
  const p = w.__vroegData;
  delete w.__vroegData; // eenmalig: latere verversingen halen zelf op
  return p ?? null;
}

// Elke poging krijgt één tijdslimiet voor zowel de respons als de body.
const LAADTIJD_MS = 8000;

// `start` krijgt een AbortSignal (L1, #2712): bij een time-out wordt de eigen fetch echt afgebroken i.p.v. alleen genegeerd.
// De vroege fetch van index.html heeft geen signal (het inline script is CSP-gehasht); die wordt alleen genegeerd.
async function leesData(start: (signal: AbortSignal) => Promise<Response>, tijd: number): Promise<any> {
  let timer: ReturnType<typeof setTimeout>;
  const ctl = new AbortController();
  try {
    return await Promise.race([
      (async () => {
        const r = await start(ctl.signal);
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Ongeldige data");
        return data;
      })(),
      new Promise<never>((_, afwijs) => { timer = setTimeout(() => { ctl.abort(); afwijs(new Error("Laadtijd verstreken")); }, tijd); }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

// Antwoorden uit de statische terugval (`?statisch=1`): kunnen weken oud zijn; de aanroeper controleert dat met `dataVerouderd`.
const terugvallen = new WeakSet<object>();
export const isTerugval = (d: unknown): boolean => typeof d === "object" && d !== null && terugvallen.has(d);
const statisch = async (ophalen: typeof fetch, tijd: number) => {
  const d = await leesData((signal) => ophalen("/data.json?statisch=1", { cache: "no-cache", signal }), tijd);
  terugvallen.add(d);
  return d;
};

// Een mislukte vroege aanvraag krijgt hooguit één nieuwe kans op actuele data (regressietest #694: ook na een 503); daarna volgt de statische
// terugval, een gewoon asset dat de Function niet raakt. Meer pogingen zijn er niet: hooguit 3 verzoeken per laadbeurt, de storm zelf voorkomt de edgecache.
export async function laadData(vroeg: Promise<Response> | null, ophalen: typeof fetch = fetch, tijd = LAADTIJD_MS): Promise<any> {
  try {
    return await leesData((signal) => vroeg ?? ophalen("/data.json", { cache: "no-cache", signal }), tijd);
  } catch {
    if (vroeg) {
      return laadData(null, ophalen, tijd);
    }
    return statisch(ophalen, tijd);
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
