import { officieelToegelaten } from "./aparte-kaart";
import { licentieBron, tekstKaart } from "./primaire-bronnen";
import { openLicentie } from "./open-bronnen";
import { openKaart } from "./open-kaart";
// Serverpagina /bericht/…: de echte app-HTML (index.html) met per bericht eigen title/description/OG/JSON-LD in de head,
// zodat de gedeelde link exact dezelfde weergave opent als in de app. Binnen #root staat tekst voor crawlers; React vervangt die bij het starten.
import { artikelPad } from "./artikelid";
import { indexeerbaar } from "./indexeerbaar";
import { LINKKAART_MELDING } from "./leesverder";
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
export function berichtHtml(sjabloon: string, item: Bericht, dag: string, verwant: Verwant[] = []): string {
  const url = `https://nieuwsinkort.nl${artikelPad(item, dag)}`, title = item.kop, indexeer = indexeerbaar(item);
  const toonTekst = !item.ruw && !item.alleenLink && (item.geverifieerd === true || (item.officieel === true && officieelToegelaten(item)));
  const tekst = toonTekst ? item.ai || "" : "", desc = beschrijving((indexeer && toonTekst ? tekst : "") || (indexeer && toonTekst ? item.samenvatting || item.punten?.join(". ") || title : "")) || "Het nieuws van vandaag in het kort."; // indexeerbaar: altijd uniek (kop als laatste terugval)
  const open = openKaart(item);
  // Eigen kaart per bericht (#1611), zonder foto van de uitgever; de generator valt zelf terug op og-image.png.
  const beeld = `${url}/og.png`;
  const bronnen: { site: string; href: string; vermelding?: string; licentie?: string; licentieUrl?: string }[] = (item.bronnen || []).filter((b) => veiligeUrl(b.href)).map((b) => licentieBron(openLicentie(b)));
  const tms = item.t ? new Date(item.t).getTime() : NaN, datum = Number.isFinite(tms) ? new Date(tms).toISOString() : `${dag}T00:00:00+01:00`; // ongeldige t mag de pagina niet breken
  // dateModified alleen bij een echte wijzigingstijd (niet vóór publicatie, hooguit 20 minuten vooruit); nooit afgeleid van de publicatietijd
  const gms = item.gewijzigd ? new Date(item.gewijzigd).getTime() : NaN, gewijzigd = Number.isFinite(gms) && Number.isFinite(tms) && gms >= tms && gms <= Date.now() + 20 * 60000 ? new Date(gms).toISOString() : "";
  const json = JSON.stringify({ "@context": "https://schema.org", "@type": "NewsArticle", headline: veiligKnippen(title, 110), datePublished: datum, ...(gewijzigd ? { dateModified: gewijzigd } : {}), inLanguage: "nl-NL", description: desc, mainEntityOfPage: url, author: { "@type": "Organization", name: "Nieuws in Kort", url: BASIS }, publisher: { "@type": "NewsMediaOrganization", name: "Nieuws in Kort", url: `${BASIS}/`, logo: { "@type": "ImageObject", url: `${BASIS}/icon-512.png`, width: 512, height: 512 } }, image: [beeld], isBasedOn: bronnen.map((b) => b.href), citation: bronnen.map((b) => b.href) }).replace(/</g, "\\u003c");
  let h = sjabloon.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)} – Nieuws in Kort</title>`)
    .replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${esc(url)}" />`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => item.alleenLink ? "" : `<script type="application/ld+json">${json}</script>`);
  h = zetMeta(h, "name", "description", desc);
  h = zetMeta(h, "name", "robots", indexeer ? "max-image-preview:large" : "noindex");
  h = zetMeta(h, "property", "og:type", item.alleenLink ? "website" : "article");
  h = zetMeta(h, "property", "og:title", title);
  h = zetMeta(h, "property", "og:description", desc);
  h = zetMeta(h, "property", "og:url", url);
  h = zetMeta(h, "property", "og:image", beeld);
  h = zetMeta(h, "property", "og:site_name", "Nieuws in Kort");
  h = zetMeta(h, "property", "og:image:width", "1200");
  h = zetMeta(h, "property", "og:image:height", "630");
  h = zetMeta(h, "property", "og:image:type", "image/png");
  h = zetMeta(h, "property", "og:image:alt", title);
  h = zetMeta(h, "name", "twitter:card", "summary_large_image");
  h = zetMeta(h, "name", "twitter:image", beeld);
  h = h.replace(/<meta\b(?=[^>]*\bproperty\s*=\s*["']article:published_time["'])[^>]*>/gi, "");
  if (!item.alleenLink && Number.isFinite(tms)) h = zetMeta(h, "property", "article:published_time", new Date(tms).toISOString());
  h = zetMeta(h, "name", "twitter:title", title);
  h = zetMeta(h, "name", "twitter:description", desc);
  const bij = item.bijgewerkt ? `<p>Bijgewerkt om ${esc(item.bijgewerkt)}</p>` : "";
  const element = item.alleenLink ? "section" : "article";
  const melding = item.alleenLink ? `<p>${LINKKAART_MELDING}</p>` : "";
  const body = `<${element}><h1>${esc(title)}</h1>${bij}${melding}${tekst ? `<p>${esc(tekst)}</p>` : ""}${toonTekst && item.samenvatting ? `<p>${esc(item.samenvatting)}</p>` : ""}${toonTekst && item.punten?.length ? `<ul>${item.punten.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}${!item.alleenLink && (open || tekstKaart(item)) && Array.isArray(item.aanvulling) && item.aanvulling.length ? `<h2>Belangrijke details van de bron</h2><ul>${item.aanvulling.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}<h2>Bronnen</h2><ul>${bronnen.map((b) => `<li><a href="${esc(b.href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(b.site)}</a>${b.vermelding ? ` – ${esc(b.vermelding)}` : ""}${b.licentieUrl ? ` <a href="${esc(b.licentieUrl)}" target="_blank" rel="license noopener noreferrer">${esc(b.licentie || "")}</a>` : ""}</li>`).join("")}</ul>${verwant.length ? `<h2>Meer nieuws</h2><ul>${verwant.map((v) => `<li><a href="${esc(artikelPad(v, dag))}">${esc(v.kop)}</a></li>`).join("")}</ul>` : ""}<p><a href="/vandaag">Al het nieuws van vandaag</a> · <a href="/">Naar Nieuws in Kort</a></p></${element}>`;
  return h.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
}
