import { licentieBron, aparteKaart } from "./primaire-bronnen";
import { artikelPad } from "./artikelid";
import { openLicentie } from "./open-bronnen";
import { openKaart } from "./open-kaart";
import { ams } from "./tijd";
import { veiligeUrl } from "./url";

type Item = { id?: string; kop: string; bronnen?: { site?: string; href: string }[] };
type Data = { gegenereerd?: string; items?: Item[] };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const links = '<p><a href="/vandaag">Nieuws van vandaag</a> · <a href="/over">Over Nieuws in het kort</a></p>';

/** Actuele dagdata als inhoud van het noscript-blok. */
function bronVermelding(i: { bronnen?: { site?: string; href: string }[] }): string {
  const b = i.bronnen?.[0];
  if (!b || !aparteKaart(i)) return "";
  const l = licentieBron({ site: b.site || "", href: b.href });
  return " – " + esc(l.vermelding || "") + (l.licentieUrl ? ' <a href="' + esc(l.licentieUrl) + '" rel="license noopener">' + esc(l.licentie || "") + "</a>" : "");
}
export function homeNoscript(data?: Data | null): string {
  const tijd = Date.parse(data?.gegenereerd || "");
  const dag = Number.isFinite(tijd) ? ams(tijd).iso : "";
  const items = dag && Array.isArray(data?.items) ? data.items.filter((i) => typeof i?.kop === "string" && i.kop.trim()).slice(0, 10) : [];
  // Bronlink uit data.json (zoals in de app); zonder geldige bron de interne berichtpagina.
  const link = (i: Item) => { const bron = veiligeUrl(i.bronnen?.[0]?.href); if (bron) return `<a href="${esc(bron)}" rel="noopener">`; const pad = artikelPad(i, dag); return pad ? `<a href="${esc(pad)}">` : ""; };
  const koppen = items.length ? `<ul>${items.map((i) => `<li>${link(i)}${esc(i.kop)}${link(i) ? "</a>" : ""}${aparteKaart(i) ? bronVermelding(i) : ""}${openKaart(i) ? " – " + esc(openLicentie({ site: "", href: i.bronnen!.find((b) => openKaart({ bronnen: [b] }))!.href }).vermelding || "") : ""}</li>`).join("")}</ul>` : "";
  return `<main><h1>Nieuws in het kort</h1>${koppen}${links}</main>`;
}
