import { artikelId, artikelPad } from "../src/artikelid";
import type { Bericht } from "../src/berichthtml";
import { esc, zetMeta } from "../src/htmlmeta";
import { dagdataEdge } from "../src/dagdata";
import { alsHead } from "../src/head";
import { indexeerbaar } from "../src/indexeerbaar";
import { datasetVerlopen } from "../src/overzichtcache";
import { heeftBerichtpagina, magPubliceren } from "../src/publicatie";
import { rubriekOpPad } from "../src/rubrieken-config";
import { viewTitel } from "../src/route";
import { ams } from "../src/tijd";
import { veiligeUrl } from "../src/url";

type Ctx = Parameters<typeof dagdataEdge>[0] & { next: () => Promise<Response> };
const htmlHeaders = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const tijdelijk = () => new Response("Data tijdelijk niet beschikbaar", {
  status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60", "X-Content-Type-Options": "nosniff" },
});

export async function onRequestGet(ctx: Ctx): Promise<Response> {
  const u = new URL(ctx.request.url);
  const pad = u.pathname.replace(/\/$/, "");
  const rubriek = rubriekOpPad(pad);
  if (!rubriek) return ctx.next();
  if (u.pathname !== pad) return new Response(null, { status: 301, headers: { Location: pad + u.search, "X-Content-Type-Options": "nosniff" } });

  let sjabloon: string, dagBody: string, gegenereerd: string, items: Bericht[], headers: Headers;
  try {
    const [pagina, data] = await Promise.all([
      ctx.env.ASSETS.fetch(new Request(`${u.origin}/`)),
      dagdataEdge({ ...ctx, request: new Request(`${u.origin}/data.json`) }),
    ]);
    if (!pagina.ok || !pagina.headers.get("Content-Type")?.includes("text/html") || !data.ok) return tijdelijk();
    headers = new Headers(pagina.headers);
    [sjabloon, dagBody] = await Promise.all([pagina.text(), data.text()]);
    const dag = JSON.parse(dagBody) as { gegenereerd?: string; items?: Bericht[] } | null;
    if (typeof dag?.gegenereerd !== "string" || !Number.isFinite(Date.parse(dag.gegenereerd)) || !Array.isArray(dag.items)) return tijdelijk();
    gegenereerd = dag.gegenereerd;
    items = datasetVerlopen(gegenereerd, Date.now()) ? [] : dag.items;
  } catch {
    console.error("rubriek: pagina of dagdata laden mislukt");
    return tijdelijk();
  }

  const dag = ams(Date.parse(gegenereerd)).iso;
  const ids = new Map<string, number>();
  for (const i of items) {
    const id = artikelId(i);
    ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  let indexeer = false;
  const regels = items.filter((i) => i.cat === rubriek.id && i.kop && magPubliceren(i)).map((i) => {
    const intern = heeftBerichtpagina(i) && ids.get(artikelId(i)) === 1 ? artikelPad(i, dag) : "";
    if (intern && indexeerbaar(i)) indexeer = true;
    const extern = !intern && veiligeUrl(i.bronnen?.[0]?.href);
    return intern ? `<li><a href="${esc(intern)}">${esc(i.kop)}</a></li>`
      : extern ? `<li><a href="${esc(extern)}" rel="noopener nofollow">${esc(i.kop)}</a></li>`
      : `<li>${esc(i.kop)}</li>`;
  }).join("");
  const titel = viewTitel(rubriek.id);
  const desc = `Het laatste nieuws in de rubriek ${rubriek.label}, in het kort.`;
  const url = `https://nieuwsinkort.nl${pad}`;
  const inhoud = `<main class="rubriek-server"><h1>${esc(rubriek.label)}</h1>${regels ? `<ul>${regels}</ul>` : "<p>Er zijn nog geen berichten in deze rubriek.</p>"}<p><a href="/vandaag">Alle rubrieken</a> · <a href="/">Naar Nieuws in Kort</a></p></main>`;
  let html = sjabloon.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(titel)}</title>`)
    .replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${url}" />`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace(/<noscript>[\s\S]*?<\/noscript>/, "")
    .replace("</head>", '<style>.rubriek-server{max-width:45rem;margin:2rem auto;padding:0 1rem;overflow-wrap:anywhere;line-height:1.6}.rubriek-server h1{font-size:2rem;font-weight:700}.rubriek-server ul{list-style:disc;padding:0 0 0 1.5rem}.rubriek-server a{text-decoration:underline}</style></head>')
    .replace('<div id="root"></div>', () => `<div id="root">${inhoud}</div>`);
  if (items.length) html = html.replace('<script type="application/json" id="dagdata-start"></script>',
    () => `<script type="application/json" id="dagdata-start">${dagBody.replace(/</g, "\\u003c")}</script>`);
  html = zetMeta(html, "name", "robots", indexeer ? "max-image-preview:large" : "noindex");
  html = zetMeta(html, "name", "description", desc);
  html = zetMeta(html, "property", "og:url", url);
  html = zetMeta(html, "property", "og:title", titel);
  html = zetMeta(html, "property", "og:description", desc);
  html = zetMeta(html, "name", "twitter:title", titel);
  html = zetMeta(html, "name", "twitter:description", desc);
  for (const naam of ["Content-Length", "Content-Encoding", "ETag", "Last-Modified", "Expires", "CDN-Cache-Control", "Cloudflare-CDN-Cache-Control"]) headers.delete(naam);
  for (const [k, v] of Object.entries(htmlHeaders)) headers.set(k, v);
  return new Response(html, { headers });
}

export const onRequestHead = (ctx: Ctx) => alsHead(onRequestGet, ctx);
