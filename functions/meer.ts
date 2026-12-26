// /meer?k=<sleutel>: de extra tekst achter "Lees verder" voor één bericht (uur-Worker zet alles in KV "meer").
// { uitleg?: string[], perBron?: {site,href,punten[]}[], uittreksel?: {site,href,alineas[]}[] }, 404 of 503.
import { etag } from "../src/dagdata";
import { herstelMeer } from "../src/afkap";
interface KV { get(key: string, opts: { type: "json"; cacheTtl?: number }): Promise<any> }
interface Ctx { request: Request; env: { NIEUWS?: KV } }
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

export const onRequestGet = async ({ request, env }: Ctx): Promise<Response> => {
  const k = new URL(request.url).searchParams.get("k") || "";
  if (!k || k.length > 600 || !env.NIEUWS) return new Response('{"fout":"geen sleutel"}', { status: 400, headers: HDR });
  let M: any = null;
  try { M = await leesMeer(env.NIEUWS); } catch {
    console.error("meer: fout bij KV-lezing");
    return new Response('{"fout":"tijdelijk niet beschikbaar"}', { status: 503, headers: { ...HDR, "Cache-Control": "no-store", "Retry-After": "60" } });
  }
  const m0 = M?.items?.[k];
  if (!m0) return new Response('{"fout":"niet gevonden"}', { status: 404, headers: { ...HDR, "Cache-Control": "no-store" } });
  // Inhoud onder dezelfde sleutel kan wijzigen (#840): de browser hervalideert altijd (ETag, 304) in plaats van 10 minuten oude tekst te tonen.
  const m = herstelMeer(m0); // al gepubliceerde, afgebroken tekst niet meer tonen (#2612)
  const body = JSON.stringify(m), tag = await etag(body);
  const koppen = { ...HDR, ETag: tag, "Cache-Control": "public, max-age=0, must-revalidate" };
  if (request.headers.get("If-None-Match")?.split(",").some((t) => t.trim() === tag)) return new Response(null, { status: 304, headers: koppen });
  return new Response(body, { headers: koppen });
};
