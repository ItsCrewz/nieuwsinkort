// Stabiele sleutel op basis van de genormaliseerde ankerlink.
import { normLink } from "./linknorm";
export const normArtikelLink = normLink;
export const oudeArtikelLink = (l: string) => l.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
function hashLink(link: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(link)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return (h & 0xffffffffffn).toString(36).padStart(8, "0");
}
export const linkId = (link: string) => hashLink(normArtikelLink(link));
export const oudeLinkId = (link: string) => hashLink(oudeArtikelLink(link));
// Zonder id en zonder bronlink bestaat er geen stabiele identiteit: dan "" (nooit de hash van een lege tekst, die voor alle bronloze berichten gelijk is).
export function artikelId(item: { id?: unknown; bronnen?: { href: string }[] }): string { const href = item.bronnen?.[0]?.href; return typeof item.id === "string" && /^[a-z0-9]{8}$/.test(item.id) ? item.id : (typeof href === "string" && href ? linkId(href) : ""); }
export const heeftArtikelId = (item: { id?: string; bronnen?: { href: string }[] }) => !!artikelId(item);
export function artikelSlug(s: string): string { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80); }
// Oude gedeelde adressen gebruikten ook het id van een afzonderlijke bron.
export function vindArtikel<T extends { id?: string; bronnen?: { href: string }[] }>(items: T[], id: string): T | undefined {
  if (!/^[a-z0-9]{8}$/.test(id)) return;
  const exact = items.filter((i) => artikelId(i) === id);
  const treffers = exact.length ? exact : items.filter((i) =>
    i.bronnen?.some(({ href }) => linkId(href) === id || oudeLinkId(href) === id));
  return treffers.length === 1 ? treffers[0] : undefined;
}

type ArtikelLink = { id?: string; kop: string; slug?: string; bronnen?: { href: string }[] };
export function artikelPad(item: ArtikelLink, dag: string): string {
  const id = artikelId(item);
  if (!id) return "";
  const slug = typeof item.slug === "string" && /^[a-z0-9-]{1,80}$/.test(item.slug) ? item.slug : artikelSlug(item.kop);
  return `/bericht/${dag}/${id}-${slug || "bericht"}`;
}
export function parsePad(pad: string) { const m = /^\/bericht\/(\d{4}-\d{2}-\d{2})\/([a-z0-9]{8})-([a-z0-9-]+)$/.exec(pad); return m ? { dag: m[1], id: m[2], slug: m[3] } : null; }
