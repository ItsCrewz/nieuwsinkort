import { aparteUrl, officieleUrl } from "./aparte-kaart";
import { artikelSlug } from "./artikelid";
import type { Bron, Item } from "./types";

// ---------------------------------------------------------------- helpers
export const slugify = artikelSlug;

export const itemKey = (i: Item) => slugify(i.kop) || i.bronnen?.[0]?.href || i.kop;

export const bronNaam = (b: Bron) => officieleUrl(b.href) ? b.site + " (bewerkt)"
  : b.vermelding ? (aparteUrl(b.href) ? (b.licentie === "CC BY 4.0" ? b.site + " (CC BY 4.0, bewerkt)" : b.site) : `${b.site} (${b.licentie}, bewerkt)`) : b.site;

export function bronLabel(bronnen: Bron[]) {
  const names: string[] = [];
  for (const b of bronnen ?? []) {
    const naam = bronNaam(b);
    if (!names.includes(naam)) names.push(naam);
  }
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names[0]} + ${names.length - 1}`;
}

export function amsterdamTime(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }).format(d);
}

export const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------------------------------------------------------------- nieuws
export function sortItems(items: Item[]) {
  return items.slice().sort((a, b) => {
    if (!a.tijd !== !b.tijd) return a.tijd ? -1 : 1;
    return a.tijd < b.tijd ? 1 : a.tijd > b.tijd ? -1 : 0;
  });
}

// Belangrijkste eerst (Home): meeste verschillende bronnen, bij gelijk aantal het nieuwste.
const sites = (i: Item) => new Set((i.bronnen ?? []).map((b) => b.site)).size;
export function sortBelang(items: Item[]) {
  return sortItems(items).sort((a, b) => sites(b) - sites(a));
}

// Openingsverhaal: het bericht met de meeste bronnen (meest gedekt), bij gelijkspel het nieuwste.
export function pickLead(sorted: Item[]) {
  let best = -1;
  let n = -1;
  sorted.forEach((it, i) => {
    const c = new Set((it.bronnen ?? []).map((b) => b.site)).size;
    if (c > n) {
      n = c;
      best = i;
    }
  });
  return best;
}
