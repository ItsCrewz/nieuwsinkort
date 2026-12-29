import { normLink } from "./linknorm";

// #1615-bronnen ontdubbelen mee. Verschillende officiële stukken blijven apart.
const GEDEELD = /^https?:\/\/(?:[^/?#]*\.)?(?:tweedekamer\.nl|afm\.nl|autoriteitpersoonsgegevens\.nl|rechtspraak\.nl)(?::\d+)?(?:[/?#]|$)/i;
type Kaart = { bronnen?: { href?: string }[] };
export const officieleKaart = (i: Kaart) => Array.isArray(i?.bronnen) && i.bronnen.some((b) => GEDEELD.test(b?.href || ""));

function documentLink(href: string): string {
  const link = normLink(href);
  if (!link.startsWith("tweedekamer.nl/kamerstukken/")) return link;
  const params = new URLSearchParams(link.split("?")[1]);
  const nummer = params.get("did") || params.get("id");
  return nummer ? "tweedekamer.nl/kamerstukken/" + nummer.toLowerCase() : link;
}

/** 1 = hetzelfde document, -1 = verschillende stukken, 0 = geen documentpaar. */
export function vergelijkOfficieel(a: Kaart, b: Kaart): number {
  const links = (i: Kaart) => new Set(i.bronnen!.flatMap((b) => b?.href && GEDEELD.test(b.href) ? [documentLink(b.href)] : []));
  if (!officieleKaart(a) || !officieleKaart(b)) return 0;
  const la = links(a), lb = links(b);
  return la.size === lb.size && [...la].every((l) => lb.has(l)) ? 1 : -1;
}

export const tweeGedeeld = (a: Kaart, b: Kaart) => vergelijkOfficieel(a, b) < 0;

/** Houd de officiële bron binnen de linklimiet als haar tekst mee kan reizen. */
export function begrensBronnen<T extends { href: string }>(bronnen: T[]): T[] {
  const eerste = bronnen.slice(0, 6);
  const officieel = bronnen.find((b) => GEDEELD.test(b.href) && !/[?&]partij=/.test(b.href));
  return officieel && !eerste.includes(officieel) ? [...eerste.slice(0, 5), officieel] : eerste;
}

export function zonderOfficieleUitleg<T extends Kaart & { meer?: string }>(kaart: T): T {
  if (!kaart.meer || !officieleKaart(kaart)) return kaart;
  const uit = { ...kaart };
  delete uit.meer;
  return uit;
}
