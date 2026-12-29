import { officieelToegelaten } from "./aparte-kaart";
import { licentieBron, tekstKaart } from "./primaire-bronnen";
import { rechtVoorHost } from "./bronrechten";
import { openLicentie } from "./open-bronnen";
import { openKaart } from "./open-kaart";
// Serverpagina /bericht/…: de echte app-HTML (index.html) met per bericht eigen title/description/OG/JSON-LD in de head,
// zodat de gedeelde link exact dezelfde weergave opent als in de app. Binnen #root staat tekst voor crawlers; React vervangt die bij het starten.
import { artikelPad } from "./artikelid";
import { indexeerbaar } from "./indexeerbaar";
import { beeldProxyPad } from "./beeldhost";
import { veiligeUrl } from "./url";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
type Bericht = { officieel?: true; aanvulling?: string[]; alleenLink?: boolean; geverifieerd?: boolean; bijgewerkt?: string; id?: string; kop: string; ai?: string; samenvatting?: string; punten?: string[]; bronnen?: { site: string; href: string }[]; ruw?: boolean; cat?: string; t?: number | string; gewijzigd?: number | string; beeld?: string; beelden?: string[] };
type Verwant = { id?: string; kop: string; bronnen?: { href: string }[] };
const BASIS = "https://nieuwsinkort.nl";
// Laat een aanvullend Unicode-teken heel als de grens tussen zijn surrogaten valt.
function veiligKnippen(tekst: string, grens: number): string {
  if (grens > 0 && /[\uD800-\uDBFF]/.test(tekst[grens - 1]) && /[\uDC00-\uDFFF]/.test(tekst[grens] || "")) grens--;
  return tekst.slice(0, grens);
}
// Beschrijving op een woordgrens (inclusief "…" hooguit 155 tekens); alleen een eerste woord > 154 tekens wordt hard geknipt.
export function beschrijving(tekst: string): string {
  const t = tekst.replace(/\s+/g, " ").trim();
  if (t.length <= 155) return t;
  const knip = veiligKnippen(t, 154), i = knip.lastIndexOf(" ");
  return `${(i > 0 ? knip.slice(0, i) : knip).replace(/[\s,;:.-]+$/, "")}…`;
}
// Vervang de content van één meta-tag (op name of property); bestaat hij niet, dan wordt hij vlak voor </head> toegevoegd.
function zetMeta(html: string, attr: "name" | "property", sleutel: string, waarde: string): string {
  const tag = `<meta ${attr}="${sleutel}" content="${esc(waarde)}" />`;
  const re = new RegExp(`<meta\\s+${attr}="${sleutel}"[^>]*>`, "i");
  return re.test(html) ? html.replace(re, () => tag) : html.replace("</head>", () => `${tag}</head>`);
}
// Alleen formaten waarvan de breedte uit de URL volgt; de proxy schaalt zelf niet.
function deelbeeld(item: Bericht): string {
  for (const bron of [...(item.beelden || []), item.beeld]) {
    if (!bron || !rechtVoorHost(bron, "beeld") || !beeldProxyPad(bron)) continue;
    const u = new URL(bron);
    if (u.hostname === "images.pubble.cloud") u.pathname = u.pathname.replace(/^(\/worker\/\w+\/\w+\/)\d+\//, "$11200/");
    else if (u.hostname === "images.nu.nl" && /_wd1280\.jpg$/i.test(u.pathname)) { /* 1280 is ongeveer 1200 pixels */ }
    else if (/^(redactie\.rtl\.nl|webp\.[a-z]{2}\.cdn\.pxr\.nl)$/.test(u.hostname) && /^\d+$/.test(u.searchParams.get("width") || "")) {
      if (Number(u.searchParams.get("width")) > 1200) { u.searchParams.set("width", "1200"); u.searchParams.delete("height"); }
    } else continue;
    const pad = beeldProxyPad(u.toString(), false); // social cards houden de gekozen 1200 px
    if (pad) return `https://nieuwsinkort.nl${pad}`;
  }
  return "https://nieuwsinkort.nl/og-image.png";
}
export function berichtHtml(sjabloon: string, item: Bericht, dag: string, verwant: Verwant[] = []): string {
  const url = `https://nieuwsinkort.nl${artikelPad(item, dag)}`, title = item.kop, indexeer = indexeerbaar(item);
  const toonTekst = indexeer || (item.officieel === true && officieelToegelaten(item));
  const tekst = toonTekst ? item.ai || "" : "", desc = beschrijving((indexeer ? tekst : "") || (indexeer ? item.samenvatting || item.punten?.join(". ") || title : "")) || "Het nieuws van vandaag in het kort."; // indexeerbaar: altijd uniek (kop als laatste terugval)
  const open = openKaart(item);
  const beeld = open || tekstKaart(item) ? BASIS + "/og-image.png" : deelbeeld(item);
  const bronnen: { site: string; href: string; vermelding?: string; licentie?: string; licentieUrl?: string }[] = (item.bronnen || []).filter((b) => veiligeUrl(b.href)).map((b) => licentieBron(openLicentie(b)));
  const tms = item.t ? new Date(item.t).getTime() : NaN, datum = Number.isFinite(tms) ? new Date(tms).toISOString() : `${dag}T00:00:00+01:00`; // ongeldige t mag de pagina niet breken
  // dateModified alleen bij een echte wijzigingstijd (niet vóór publicatie, hooguit 20 minuten vooruit); nooit afgeleid van de publicatietijd
  const gms = item.gewijzigd ? new Date(item.gewijzigd).getTime() : NaN, gewijzigd = Number.isFinite(gms) && Number.isFinite(tms) && gms >= tms && gms <= Date.now() + 20 * 60000 ? new Date(gms).toISOString() : "";
  const json = JSON.stringify({ "@context": "https://schema.org", "@type": "NewsArticle", headline: veiligKnippen(title, 110), datePublished: datum, ...(gewijzigd ? { dateModified: gewijzigd } : {}), inLanguage: "nl-NL", description: desc, mainEntityOfPage: url, author: { "@type": "Organization", name: "Nieuws in het kort", url: BASIS }, publisher: { "@type": "NewsMediaOrganization", name: "Nieuws in het kort", url: `${BASIS}/`, logo: { "@type": "ImageObject", url: `${BASIS}/icon-512.png`, width: 512, height: 512 } }, image: [beeld], isBasedOn: bronnen.map((b) => b.href), citation: bronnen.map((b) => b.href) }).replace(/</g, "\\u003c");
  let h = sjabloon.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)} – Nieuws in het kort</title>`)
    .replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${esc(url)}" />`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => `<script type="application/ld+json">${json}</script>`);
  h = zetMeta(h, "name", "description", desc);
  h = zetMeta(h, "name", "robots", indexeer ? "max-image-preview:large" : "noindex");
  h = zetMeta(h, "property", "og:type", "article");
  h = zetMeta(h, "property", "og:title", title);
  h = zetMeta(h, "property", "og:description", desc);
  h = zetMeta(h, "property", "og:url", url);
  h = zetMeta(h, "property", "og:image", beeld);
  h = zetMeta(h, "property", "og:site_name", "Nieuws in het kort");
  h = h.replace(/<meta\s+property="og:image:(?:width|height)"[^>]*>\s*/gi, "");
  h = zetMeta(h, "name", "twitter:card", "summary_large_image");
  h = zetMeta(h, "name", "twitter:image", beeld);
  h = h.replace(/<meta\b(?=[^>]*\bproperty\s*=\s*["']article:published_time["'])[^>]*>/gi, "");
  if (Number.isFinite(tms)) h = zetMeta(h, "property", "article:published_time", new Date(tms).toISOString());
  h = zetMeta(h, "name", "twitter:title", title);
  h = zetMeta(h, "name", "twitter:description", desc);
  const bij = item.bijgewerkt ? `<p>Bijgewerkt om ${esc(item.bijgewerkt)}</p>` : "";
  const body = `<article><h1>${esc(title)}</h1>${bij}${item.alleenLink ? bronnen.map((b) => `<p>${esc(b.site)} — <a href="${esc(b.href)}" rel="noopener nofollow">Lees bij ${esc(b.site)}</a></p>`).join("") : ""}${tekst ? `<p>${esc(tekst)}</p>` : ""}${toonTekst && item.samenvatting ? `<p>${esc(item.samenvatting)}</p>` : ""}${toonTekst && item.punten?.length ? `<ul>${item.punten.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}${!item.alleenLink && (open || tekstKaart(item)) && Array.isArray(item.aanvulling) && item.aanvulling.length ? `<h2>Belangrijke details van de bron</h2><ul>${item.aanvulling.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}<h2>Bronnen</h2><ul>${bronnen.map((b) => `<li><a href="${esc(b.href)}" rel="noopener nofollow">${esc(b.site)}</a>${b.vermelding ? ` – ${esc(b.vermelding)}` : ""}${b.licentieUrl ? ` <a href="${esc(b.licentieUrl)}" rel="license noopener">${esc(b.licentie || "")}</a>` : ""}</li>`).join("")}</ul>${verwant.length ? `<h2>Meer nieuws</h2><ul>${verwant.map((v) => `<li><a href="${esc(artikelPad(v, dag))}">${esc(v.kop)}</a></li>`).join("")}</ul>` : ""}<p><a href="/vandaag">Al het nieuws van vandaag</a> · <a href="/">Naar Nieuws in het kort</a></p></article>`;
  return h.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
}
