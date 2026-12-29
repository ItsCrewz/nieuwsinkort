import { alsHead } from "../../src/head";
import { artikelId, artikelPad, heeftArtikelId, linkId, oudeLinkId, parsePad } from "../../src/artikelid";
import { indexeerbaar } from "../../src/indexeerbaar";
import { berichtHtml } from "../../src/berichthtml";
import { dagdata, etag } from "../../src/dagdata";
import { etagMatch } from "../../src/etagmatch";
import { ams } from "../../src/tijd";
import { GELDIG_TOT, nogGeldig, overzichtBeleid, cacheHit, datasetVerlopen } from "../../src/overzichtcache";

interface Env { NIEUWS?: { get(key: string, opts: { type: "json" | "text"; cacheTtl?: number }): Promise<any> }; ASSETS: { fetch(req: Request | string): Promise<Response> } }
interface Ctx { request: Request; env: Env; waitUntil(p: Promise<unknown>): void }
type CacheMetDefault = CacheStorage & { default?: Cache };
const basis = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "DENY", "Strict-Transport-Security": "max-age=604800" };
const redirect = (status: number, locatie: string, cache: string) => new Response(null, { status, headers: { ...basis, Location: locatie, "Cache-Control": cache, ...(status === 302 ? { "X-Robots-Tag": "noindex" } : {}) } });
// Nette 404 (M4, #2712): HTML met een weg terug naar de voorpagina i.p.v. kale tekst; nooit indexeren of cachen.
const nietGevonden = () => new Response('<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Niet gevonden – Nieuws in het kort</title><style>body{font:1.1rem system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.6}a{color:#174aaa}</style></head><body><main><h1>Niet gevonden</h1><p>Dit bericht bestaat niet (meer).</p><p><a href="/">Naar het nieuws van vandaag</a></p></main></body></html>', { status: 404, headers: { ...basis, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
const echteDatum = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export async function onRequestGet(ctx: Ctx): Promise<Response> {
  const { request, env } = ctx;
  const start = Date.now();
  const u = new URL(request.url), pad = parsePad(u.pathname), nu = ams();
  // Verlopen url met een korte of onvolledige slug (/bericht/<oude dag>/<iets>): gewoon naar de voorpagina, zoals bij een volledige oude url.
  if (!pad) {
    const kort = /^\/bericht\/(\d{4}-\d{2}-\d{2})(?:\/[^/]*)?\/?$/.exec(u.pathname);
    if (kort && echteDatum(kort[1]) && kort[1] <= nu.iso) {
      const gist = new Date(Date.UTC(nu.y, nu.m - 1, nu.d - 1)).toISOString().slice(0, 10);
      if (kort[1] < gist || (kort[1] === gist && nu.h >= 6)) return redirect(301, `/${u.search}`, "public, max-age=86400");
    }
  }
  const geldig = pad && /^\d{4}-\d{2}-\d{2}$/.test(pad.dag) && !Number.isNaN(Date.parse(`${pad.dag}T00:00:00Z`)) && new Date(`${pad.dag}T00:00:00Z`).toISOString().slice(0, 10) === pad.dag;
  if (!pad || !geldig || pad.dag > nu.iso) return nietGevonden();
  const gisteren = new Date(Date.UTC(nu.y, nu.m - 1, nu.d - 1)).toISOString().slice(0, 10);
  if (pad.dag < gisteren || (pad.dag === gisteren && nu.h >= 6)) return redirect(301, `/${u.search}`, "public, max-age=86400");
  const cache = (globalThis.caches as CacheMetDefault | undefined)?.default;
  // Oude cache-items kunnen een onbeperkte stale-periode bevatten.
  const sleutel = new Request(`${u.origin}${u.pathname}?versie=2812b`);
  const bestaand = await cache?.match(sleutel).catch(() => undefined); // cachefout mag de pagina niet breken
  if (bestaand && nogGeldig(bestaand, Date.now())) {
    const hit = cacheHit(bestaand, Date.now());
    if (etagMatch(request.headers.get("If-None-Match"), hit.headers.get("ETag"))) return new Response(null, { status: 304, headers: hit.headers });
    return hit;
  }
  const tijdelijk = () => new Response("Data tijdelijk niet beschikbaar", { status: 503, headers: { ...basis, "Cache-Control": "no-store" } });
  let dag: { gegenereerd?: string; items?: { id?: string; kop: string; cat?: string; ruw?: boolean; bronnen?: { site: string; href: string }[] }[] };
  try {
    const data = await dagdata({ request: new Request(`${u.origin}/data.json`), env }, false);
    if (!data.ok) return tijdelijk();
    dag = await data.json();
  } catch { console.error("bericht: dagdata laden mislukt"); return tijdelijk(); }
  if (!dag || typeof dag.gegenereerd !== "string" || !Number.isFinite(Date.parse(dag.gegenereerd)) || !Array.isArray(dag.items) || ams(Date.parse(dag.gegenereerd)).iso !== pad.dag) return tijdelijk();
  const items = dag.items;
  // Een pad-id is nooit leeg, dus een bericht zonder id en bron matcht hier nooit en gaat naar /.
  const exact = items.filter((i) => artikelId(i) === pad.id);
  const matches = exact.length ? exact : items.filter((i) => i.bronnen?.some((b) => linkId(b.href) === pad.id || oudeLinkId(b.href) === pad.id));
  const item = matches.length === 1 ? matches[0] : undefined;
  if (!item) return redirect(302, "/", "no-store");
  const canoniek = artikelPad(item, pad.dag);
  if (u.pathname !== canoniek) return redirect(301, `${canoniek}${u.search}`, "no-store");
  // De pagina is de app zelf (index.html met eigen kop-tags); lukt dat ophalen niet, dan opent de hash-route in de app.
  // Ook het uitlezen van de body kan falen (afgebroken respons): dezelfde tijdelijke terugval, met behoud van de query.
  const terugval = () => redirect(302, `/${u.search}#/bericht/${artikelId(item)}`, "no-store");
  const sjabloon = await env.ASSETS.fetch(new Request(`${u.origin}/`)).catch(() => { console.error("bericht: sjabloon laden mislukt"); return null; });
  if (!sjabloon?.ok || !(sjabloon.headers.get("Content-Type") || "").includes("text/html")) return redirect(302, `/${u.search}#/bericht/${artikelId(item)}`, "no-store");
  const tekst = await sjabloon.text().catch(() => { console.error("bericht: sjabloon lezen mislukt"); return null; });
  if (tekst === null) return terugval();
  const verwant = !item.cat ? [] : items.filter((i) => i !== item && i.cat === item.cat && heeftArtikelId(i) && indexeerbaar(i) && i.kop).slice(0, 5); // interne links naar dezelfde rubriek
  const html = berichtHtml(tekst, item, pad.dag, verwant), tag = await etag(html);
  const nuMs = Date.now();
  if (datasetVerlopen(dag.gegenereerd, nuMs)) return redirect(301, `/${u.search}`, "public, max-age=86400");
  const beleid = overzichtBeleid(start, nuMs, dag.gegenereerd, true);
  const headers = new Headers(sjabloon.headers);
  for (const [k, v] of Object.entries({ ...basis, "Content-Type": "text/html; charset=utf-8", "Cache-Control": beleid?.cc || "no-store", ETag: tag })) headers.set(k, v);
  if (beleid) headers.set(GELDIG_TOT, beleid.tot);
  else headers.delete(GELDIG_TOT);
  for (const naam of ["Content-Length", "Content-Encoding", "Expires", "CDN-Cache-Control", "Cloudflare-CDN-Cache-Control"]) headers.delete(naam);
  const response = new Response(html, { headers });
  if (cache && beleid) ctx.waitUntil(cache.put(sleutel, response.clone()).catch(() => {})); // best-effort: een mislukte cache-write verandert het antwoord niet
  if (etagMatch(request.headers.get("If-None-Match"), tag)) return new Response(null, { status: 304, headers });
  return response;
}
export const onRequestHead = (c: Parameters<typeof onRequestGet>[0]) => alsHead(onRequestGet, c);
