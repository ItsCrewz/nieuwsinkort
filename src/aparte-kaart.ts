// Primaire bronnen blijven eigen kaarten, zodat bronvermelding en redactionele regels behouden blijven.
const PRIMAIR = /^https?:\/\/(?:[a-z0-9.-]*\.)?(?:haarlem\.nl|rijksoverheid\.nl|cbs\.nl|knmi\.nl|om\.nl|nvwa\.nl|igj\.nl|ilent\.nl)(?::\d+)?(?:[/?#]|$)/i;
const OFFICIEEL = /^https?:\/\/(?:[a-z0-9.-]*\.)?(?:tweedekamer\.nl|afm\.nl|autoriteitpersoonsgegevens\.nl|rechtspraak\.nl)\.?(?::\d+)?(?:[/?#]|$)/i;
type Bron = { href?: string };
type Kaart = { bronnen?: Bron[] };
export const officieleUrl = (u: unknown): boolean => typeof u === "string" && OFFICIEEL.test(u);
export const aparteUrl = (u: unknown): boolean => officieleUrl(u) || (typeof u === "string" && PRIMAIR.test(u));
export const aparteKaart = (i: Kaart | null | undefined): boolean => Array.isArray(i?.bronnen) && i.bronnen.some((b) => aparteUrl(b?.href));
export const officieleKaart = (i: Kaart | null | undefined): boolean => Array.isArray(i?.bronnen) && i.bronnen.some((b) => officieleUrl(b?.href));

export function officieelToegelaten(i: Kaart & { officieel?: boolean; geverifieerd?: boolean; alleenLink?: boolean }): boolean {
  const officieel = officieleKaart(i);
  return officieel === (i.officieel === true) && (!officieel || (i.bronnen?.length === 1 && i.geverifieerd === true && !i.alleenLink));
}
