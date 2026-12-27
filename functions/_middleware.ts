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

// Basisheaders (M5, #2712): `public/_headers` geldt niet voor Function-responses. Ontbrekende headers worden aangevuld en nooit overschreven
// (strengere CSP's, zoals de sandbox van de beeldproxy, blijven staan). Uitzondering: HSTS is overal gelijk aan `_headers` (7 dagen, zonder
// includeSubDomains: andere subdomeinen van nieuwsinkort.nl worden mogelijk niet door dit project bediend; langer of preload is een bewuste keuze voor later),
// ook wanneer een Function of een gecachte respons een andere waarde meegaf.
export const HSTS = "max-age=604800";
export const BASIS_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};
// Alleen data-antwoorden (JSON/XML) krijgen een strenge CSP: ze renderen niets. HTML en media blijven buiten schot (eigen beleid / geen risico op gebroken weergave).
const DATA_TYPE = /^(application\/(json|[\w.+-]*\+json|xml|[\w.+-]*\+xml)|text\/xml)\b/i;
export const metBasisHeaders = (r: Response, extra: Record<string, string> = {}): Response => {
  const wens: Record<string, string> = { ...BASIS_HEADERS, ...extra };
  if (DATA_TYPE.test(r.headers.get("Content-Type") || "")) wens["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
  const mist = Object.keys(wens).filter((k) => !r.headers.has(k));
  const hstsFout = r.headers.get("Strict-Transport-Security") !== HSTS;
  if (!mist.length && !hstsFout) return r;
  // 101/websocket-antwoorden hebben geen kopieerbare status
  if (r.status === 101) return r;
  const h = new Headers(r.headers);
  for (const k of mist) h.set(k, wens[k]);
  h.set("Strict-Transport-Security", HSTS);
  // body ongemoeid doorgeven (geen buffering)
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};

export const onRequest = async ({ request, next }: Ctx): Promise<Response> => {
  const doel = wwwDoel(request.url, request.method);
  if (!doel) {
    const r = await next();
    return metBasisHeaders(r, isPreview(request.url) ? { "X-Robots-Tag": "noindex" } : {});
  }
  const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
  return new Response(null, { status, headers: { Location: doel, "X-Content-Type-Options": "nosniff", "Strict-Transport-Security": HSTS } });
};
