// Cloudflare Pages Function: doorgeefluik voor Dumpert-video's (HLS).
// media.dumpert.nl staat alleen dumpert.nl toe (CORS), dus Chrome/Firefox (hls.js) halen
// de playlist en stukjes via /media/dumpert/... op ons eigen domein. Alleen GET/HEAD,
// alleen media.dumpert.nl, alleen video-bestanden en hun posters. Met time-out, handmatige redirects (alleen media.dumpert.nl),
// Content-Type-allowlist, groottelimiet (ook gestreamd), beperkte CORS en hotlink-bescherming (M1, #2712).
interface Ctx {
  request: Request;
  params: { path?: string | string[] };
}

const HDR = { "X-Content-Type-Options": "nosniff" };
const ALLOWED = /^dmp\/media\/video\/[0-9a-f/-]+\/(?:\d+\/)?[\w.-]+\.(m3u8|ts|m4s|mp4|aac|key|jpg|jpeg|png|webp)$/i; // beelden = posters onder hetzelfde prefix
const UPSTREAM_HOST = "media.dumpert.nl";
const TOEGESTAAN_TYPE = /^(application\/(vnd\.apple\.mpegurl|x-mpegurl|octet-stream|mp4)|binary\/octet-stream|video\/|audio\/|image\/(jpeg|png|webp))/i;
const EIGEN_HOSTS = new Set(["nieuwsinkort.nl", "www.nieuwsinkort.nl", "nieuwsinkort.pages.dev"]);
export const LIMIET = { tijd: 10_000, hops: 3, speellijst: 1 << 20, media: 300 << 20 };

const hostVan = (u: string | null): string | null => { try { return u ? new URL(u).hostname.toLowerCase() : null; } catch { return ""; } };
const eigen = (host: string, eigenHost: string) => host === eigenHost.toLowerCase() || EIGEN_HOSTS.has(host) || host.endsWith(".nieuwsinkort.pages.dev");
/** Hotlink-bescherming: een expliciet vreemde Origin/Referer of cross-site Sec-Fetch-Site is geweigerd; ontbrekende koppen (privacy, directe navigatie) blijven toegestaan. */
export function hotlink(request: Request): boolean {
  const eigenHost = new URL(request.url).hostname;
  if (request.headers.get("Sec-Fetch-Site") === "cross-site") return true;
  for (const naam of ["Origin", "Referer"]) {
    const v = request.headers.get(naam);
    if (!v || v === "null") continue;
    const h = hostVan(v);
    if (!h || !eigen(h, eigenHost)) return true;
  }
  return false;
}

// Redirects handmatig volgen: elke hop moet https op media.dumpert.nl blijven.
async function haal(url: string, init: RequestInit & { cf?: unknown }): Promise<Response | null> {
  for (let hop = 0; hop <= LIMIET.hops; hop++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), LIMIET.tijd);
    let r: Response;
    try { r = await fetch(url, { ...init, redirect: "manual", signal: ctl.signal } as RequestInit); } catch { return null; } finally { clearTimeout(timer); }
    if (r.status < 300 || r.status >= 400 || r.status === 304) return r;
    const loc = r.headers.get("Location");
    let doel: URL;
    try { doel = new URL(loc || "", url); } catch { return null; }
    if (doel.protocol !== "https:" || doel.hostname.toLowerCase() !== UPSTREAM_HOST || doel.port) return null;
    url = doel.toString();
  }
  return null;
}

// Telt bytes tijdens het streamen; boven de limiet breekt de stroom af (ook als Content-Length ontbrak of loog).
function begrensStroom(body: ReadableStream<Uint8Array>, max: number): ReadableStream<Uint8Array> {
  let n = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) { n += chunk.byteLength; if (n > max) { ctl.error(new Error("te groot")); return; } ctl.enqueue(chunk); },
  }));
}

export const onRequest = async ({ request, params }: Ctx): Promise<Response> => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: HDR });
  }
  const p = Array.isArray(params.path) ? params.path.join("/") : params.path || "";
  if (!ALLOWED.test(p)) return new Response("Not found", { status: 404, headers: HDR });
  if (hotlink(request)) return new Response("Forbidden", { status: 403, headers: { ...HDR, "Cache-Control": "no-store" } });

  const upstream = `https://${UPSTREAM_HOST}/${p}`;
  const isList = /\.m3u8$/i.test(p);
  const headers: Record<string, string> = { "User-Agent": "Mozilla/5.0 (nieuwsinkort.nl)" };
  const range = request.headers.get("Range");
  if (range) headers["Range"] = range;

  const r = await haal(upstream, {
    method: request.method,
    headers,
    // Playlists kort (5 min), stukjes video veranderen nooit: een jaar aan de rand van Cloudflare.
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": isList ? 300 : 31536000, "404": 30, "500-599": 0 } },
  });
  if (!r) return new Response("Bad gateway", { status: 502, headers: { ...HDR, "Cache-Control": "no-store" } });
  const max = isList ? LIMIET.speellijst : LIMIET.media;
  const type = r.headers.get("content-type") || "";
  const typeOk = !type || TOEGESTAAN_TYPE.test(type) || (isList && /^text\/plain\b/i.test(type)); // sommige CDN's sturen een playlist als text/plain
  const lengte = Number(r.headers.get("content-length"));
  if (r.ok && (!typeOk || (Number.isFinite(lengte) && lengte > max))) {
    r.body?.cancel().catch(() => { /* afbreken is best effort */ });
    return new Response("Bad gateway", { status: 502, headers: { ...HDR, "Cache-Control": "no-store" } });
  }
  const out = new Headers(HDR);
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"]) {
    const v = r.headers.get(h);
    if (v) out.set(h, v);
  }
  if (r.ok) out.set("Cache-Control", isList ? "public, max-age=300, stale-while-revalidate=600" : "public, max-age=31536000, immutable");
  else out.set("Cache-Control", "no-store");
  // CORS alleen voor eigen origins (hls.js haalt same-origin op; een vreemde site mag niet meelezen).
  const origin = request.headers.get("Origin");
  const oh = hostVan(origin);
  if (origin && oh && eigen(oh, new URL(request.url).hostname)) out.set("Access-Control-Allow-Origin", origin);
  out.set("Vary", "Origin");
  return new Response(r.body && r.ok ? begrensStroom(r.body, max) : r.body, { status: r.status, headers: out });
};
