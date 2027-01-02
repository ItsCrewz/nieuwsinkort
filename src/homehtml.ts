import { licentieBron, aparteKaart } from "./primaire-bronnen";
import { artikelId, artikelPad } from "./artikelid";
import { openLicentie } from "./open-bronnen";
import { openKaart } from "./open-kaart";
import { ams } from "./tijd";

type Item = { id?: string; slug?: string; kop: string; bronnen?: { site?: string; href: string }[] };
type Data = { gegenereerd?: string; items?: Item[] };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const links = '<p><a href="/vandaag">Nieuws van vandaag</a> · <a href="/over">Over Nieuws in Kort</a></p>';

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
  const items = dag && Array.isArray(data?.items) ? data.items.filter((i) => typeof i?.kop === "string" && i.kop.trim()) : [];
  const aantallen = new Map<string, number>();
  for (const item of items) {
    const id = artikelId(item);
    aantallen.set(id, (aantallen.get(id) || 0) + 1);
  }
  const koppen = items.slice(0, 10).map((i) => {
    const pad = aantallen.get(artikelId(i)) === 1 ? artikelPad(i, dag) : "";
    const kop = pad ? `<a href="${esc(pad)}">${esc(i.kop)}</a>` : esc(i.kop);
    const openBron = i.bronnen?.find((b) => openKaart({ bronnen: [b] }));
    const bron = openBron ? " – " + esc(openLicentie({ site: "", href: openBron.href }).vermelding || "") : "";
    return `<li>${kop}${bronVermelding(i)}${bron}</li>`;
  }).join("");
  return `<main><h1>Nieuws in Kort</h1>${koppen ? `<ul>${koppen}</ul>` : ""}${links}</main>`;
}
