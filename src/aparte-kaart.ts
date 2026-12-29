// Primaire bronnen blijven eigen kaarten, zodat bronvermelding en redactionele regels behouden blijven.
const RE = /^https?:\/\/(?:[^/?#]*\.)?(?:haarlem\.nl|rijksoverheid\.nl|cbs\.nl|knmi\.nl|om\.nl|nvwa\.nl|igj\.nl|ilent\.nl)(?::\d+)?(?:[/?#]|$)/i;
export const aparteUrl = (u: unknown): boolean => typeof u === "string" && RE.test(u);
export const aparteKaart = (item: { bronnen?: { href?: string }[] } | null | undefined): boolean =>
  Array.isArray(item?.bronnen) && item!.bronnen!.some((b) => aparteUrl(b?.href));
// #1615-bronnen ontdubbelen wél mee, maar twee officiële stukken zijn nooit hetzelfde bericht.
const GEDEELD = /^https?:\/\/(?:[^/?#]*\.)?(?:tweedekamer\.nl|afm\.nl|autoriteitpersoonsgegevens\.nl|rechtspraak\.nl)(?::\d+)?(?:[/?#]|$)/i;
export const tweeGedeeld = (a: { bronnen?: { href?: string }[] }, b: { bronnen?: { href?: string }[] }): boolean =>
  [a, b].every((i) => !!i.bronnen?.some((x) => GEDEELD.test(x.href || "")));
export const standpuntKaart = (i: { bronnen?: { href?: string }[] }): boolean => !!i.bronnen?.length && i.bronnen.every((x) => /[?&]partij=/.test(x.href || ""));
