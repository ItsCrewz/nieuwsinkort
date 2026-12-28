import { alsHead } from "../src/head";
// /meer?k=<sleutel>: de extra tekst achter "Lees verder" voor één bericht (uur-Worker zet alles in KV "meer").
// { uitleg?: string[], perBron?: {site,href,punten[]}[] }, 404 of 503. Oude KV-entries met `uittreksel` (letterlijke uitgeverstekst) worden bij het lezen gestript.
import { etag } from "../src/dagdata";
import { herstelMeer } from "../src/afkap";
interface KV { get(key: string, opts: { type: "json"; cacheTtl?: number }): Promise<any> }
interface Ctx { request: Request; env: { NIEUWS?: KV }; waitUntil?: (p: Promise<unknown>) => void }
const HDR = { "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" };

// De blob "meer" is honderden KB; KV geeft hem als JSON en elke parse kost CPU (Pages-limiet, #409).
// Per isolate en per KV-binding 60 s hergebruiken, zoals de cacheTtl van KV zelf al toestond.
const TTL = 60e3;
const cache = new WeakMap<object, { at: number; M: any }>();
// Gelijktijdige missers delen één lopende lezing per binding (#1049); na afloop (ook bij fout) wordt hij gewist.
const lopend = new WeakMap<object, Promise<any>>();
async function leesMeer(kv: KV): Promise<any> {
  const c = cache.get(kv);
  if (c && Date.now() - c.at < TTL) return c.M;
  const l = lopend.get(kv);
  if (l) return l;
  const p = (async () => {
    const M = await kv.get("meer", { type: "json", cacheTtl: 60 });
    if (M) cache.set(kv, { at: Date.now(), M }); // ontbrekende blob niet bewaren: lezen kost dan geen parse
    return M;
  })();
  lopend.set(kv, p);
  // Opruimen na de set (ook als get synchroon gooit); een nieuwere lezing blijft staan.
  const klaar = () => { if (lopend.get(kv) === p) lopend.delete(kv); };
  p.then(klaar, klaar);
  return p;
}

// Edgecache (H2, #2712): treffers en ook 404's per sleutel kort delen, zodat een ontbrekende sleutel niet bij elke hover de KV-blob raakt.
const NIET_GEVONDEN_S = 30;
const edge = () => { try { return (globalThis as any).caches?.default as Cache | undefined; } catch { return undefined; } };
async function metEdge({ request, waitUntil }: Ctx, k: string, bouw: () => Promise<Response>): Promise<Response> {
  const cache = edge();
  if (!cache) return bouw();
  const sleutel = new Request(`${new URL(request.url).origin}/meer?k=${encodeURIComponent(k)}&v=2812-bronnen`);
  try {
    const hit = await cache.match(sleutel);
    if (hit) {
      const tag = hit.headers.get("ETag");
      if (tag && request.headers.get("If-None-Match")?.split(",").some((t) => t.trim() === tag)) return new Response(null, { status: 304, headers: hit.headers });
      return hit;
    }
  } catch { console.error("meer: edgecache lezen mislukt"); }
  const r = await bouw();
  if (r.status === 200 || r.status === 404) {
    const p = cache.put(sleutel, r.clone()).catch(() => console.error("meer: edgecache schrijven mislukt"));
    if (waitUntil) waitUntil(p); else await p;
  }
  return r;
}

export const onRequestGet = async (ctx: Ctx): Promise<Response> => {
  const { request, env } = ctx;
  const k = new URL(request.url).searchParams.get("k") || "";
  if (!k || k.length > 600 || !env.NIEUWS) return new Response('{"fout":"geen sleutel"}', { status: 400, headers: HDR });
  return metEdge(ctx, k, () => meerAntwoord(request, env as { NIEUWS: KV }, k));
};

const meerAntwoord = async (request: Request, env: { NIEUWS: KV }, k: string): Promise<Response> => {
  let M: any = null;
  try { M = await leesMeer(env.NIEUWS); } catch {
    console.error("meer: fout bij KV-lezing");
    return new Response('{"fout":"tijdelijk niet beschikbaar"}', { status: 503, headers: { ...HDR, "Cache-Control": "no-store", "Retry-After": "60" } });
  }
  const m0 = M?.items?.[k];
  // Oude uitleg zonder broncontrole niet meer serveren.
  if (m0 && m0.broncontrole !== 1) return new Response('{"fout":"niet gevonden"}', { status: 404, headers: { ...HDR, "Cache-Control": "public, max-age=0, s-maxage=30" } });
  // Een oude entry met alleen uittreksel is geen verdieping (404).
  const m = m0 && typeof m0 === "object" ? herstelMeer(m0) : null; // al gepubliceerde, afgebroken tekst niet meer tonen (#2612); uittreksel nooit teruggeven
  if (!m || ("uittreksel" in m0 && !(Array.isArray(m.uitleg) && m.uitleg.length || Array.isArray(m.perBron) && m.perBron.length))) return new Response('{"fout":"niet gevonden"}', { status: 404, headers: { ...HDR, "Cache-Control": `public, max-age=0, s-maxage=${NIET_GEVONDEN_S}` } });
  // Inhoud onder dezelfde sleutel kan wijzigen (#840): de browser hervalideert altijd (ETag, 304) in plaats van 10 minuten oude tekst te tonen.
  const { broncontrole: _controle, ...publiek } = m as typeof m & { broncontrole?: number };
  const body = JSON.stringify(publiek), tag = await etag(body);
  const koppen = { ...HDR, ETag: tag, "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" };
  if (request.headers.get("If-None-Match")?.split(",").some((t) => t.trim() === tag)) return new Response(null, { status: 304, headers: koppen });
  return new Response(body, { headers: koppen });
};
export const onRequestHead = (c: Parameters<typeof onRequestGet>[0]) => alsHead(onRequestGet, c);
