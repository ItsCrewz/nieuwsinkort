// Middleware voor alle Pages Functions-routes: www.nieuwsinkort.nl en het productie-pages.dev-adres → nieuwsinkort.nl (pad + query behouden);
// previews (*.nieuwsinkort.pages.dev) blijven bruikbaar maar krijgen X-Robots-Tag: noindex (geen duplicaat in de index).
// Via code omdat de Cloudflare-login geen Redirect Rules op de zone mag schrijven; www is custom domain van het Pages-project.
interface Ctx { request: Request; next: () => Promise<Response> }
const WWW = "www.nieuwsinkort.nl";
const APEX = "nieuwsinkort.nl";
const PAGES = "nieuwsinkort.pages.dev";

// Pure keuze: doeladres bij www of productie-pages.dev, anders null (apex, previews en andere hosts blijven ongemoeid).
// Op pages.dev alleen HTML-paginaverzoeken (GET/HEAD): de uur-Worker POST naar /samenvatting en haalt /data.json op via dit adres; een 301 zou de body wissen en een hop kosten.
export const isPaginaVerzoek = (method: string, pad: string): boolean => {
  if (method !== "GET" && method !== "HEAD") return false;
  if (/^\/(samenvatting|meer|media|data\.json|version\.json)(\/|$)/i.test(pad)) return false;
  const laatste = pad.split("/").pop() || "";
  return !laatste.includes(".") || /\.html?$/i.test(laatste);
};

export const wwwDoel = (rawUrl: string, method = "GET"): string | null => {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; } // ongeldige URL: niet herschrijven
  const h = u.hostname.toLowerCase();
  if (h !== WWW && !(h === PAGES && isPaginaVerzoek(method.toUpperCase(), u.pathname))) return null;
  return `https://${APEX}${u.pathname}${u.search}`;
};

// Pure keuze: preview-host (subdomein van pages.dev-project) of productie-pages.dev (niet-paginaverzoeken) → noindex.
export const isPreview = (rawUrl: string): boolean => {
  try { const h = new URL(rawUrl).hostname.toLowerCase(); return h === PAGES || h.endsWith("." + PAGES); } catch { return false; } // ongeldige URL: niet de Pages-host
};

// Basisheaders (M5, #2712): `public/_headers` geldt niet voor Function-responses. Alleen aanvullen wat ontbreekt, nooit overschrijven
// (strengere CSP's, zoals de sandbox van de beeldproxy, blijven staan). HSTS gelijk aan `_headers` (7 dagen, zonder includeSubDomains:
// andere subdomeinen van nieuwsinkort.nl worden mogelijk niet door dit project bediend; langer of preload is een bewuste keuze voor later).
export const BASIS_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=604800",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};
export const metBasisHeaders = (r: Response, extra: Record<string, string> = {}): Response => {
  const wens = { ...BASIS_HEADERS, ...extra };
  const mist = Object.keys(wens).filter((k) => !r.headers.has(k));
  if (!mist.length) return r;
  const h = new Headers(r.headers);
  for (const k of mist) h.set(k, wens[k]);
  // body ongemoeid doorgeven (geen buffering); 101/websocket-antwoorden hebben geen kopieerbare status
  if (r.status === 101) return r;
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};

export const onRequest = async ({ request, next }: Ctx): Promise<Response> => {
  const doel = wwwDoel(request.url, request.method);
  if (!doel) {
    const r = await next();
    return metBasisHeaders(r, isPreview(request.url) ? { "X-Robots-Tag": "noindex" } : {});
  }
  const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
  return new Response(null, { status, headers: { Location: doel, "X-Content-Type-Options": "nosniff", "Strict-Transport-Security": BASIS_HEADERS["Strict-Transport-Security"] } });
};
