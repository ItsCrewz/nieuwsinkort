import { normLink } from "./linknorm";

// #1615-bronnen ontdubbelen mee. Verschillende officiële stukken blijven apart.
const GEDEELD = /^https?:\/\/(?:[^/?#]*\.)?(?:tweedekamer\.nl|afm\.nl|autoriteitpersoonsgegevens\.nl|rechtspraak\.nl)(?::\d+)?(?:[/?#]|$)/i;
type Kaart = { bronnen?: { href?: string }[] };
const officieleLinks = (i: Kaart) => (i.bronnen || []).flatMap((b) => b.href && GEDEELD.test(b.href) ? [normLink(b.href)] : []);
export function tweeGedeeld(a: Kaart, b: Kaart): boolean {
  const links = officieleLinks(a);
  return links.length > 0 && officieleLinks(b).some((link) => links.some((andere) => andere !== link));
}

/** Houd de officiële bron binnen de linklimiet als haar tekst mee kan reizen. */
export function begrensBronnen<T extends { href: string }>(bronnen: T[]): T[] {
  const eerste = bronnen.slice(0, 6);
  const officieel = bronnen.find((b) => GEDEELD.test(b.href) && !/[?&]partij=/.test(b.href));
  return officieel && !eerste.includes(officieel) ? [...eerste.slice(0, 5), officieel] : eerste;
}
