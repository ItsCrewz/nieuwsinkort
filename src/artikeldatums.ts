// De artikelpagina en sitemaps lezen dezelfde, bij publicatie vastgelegde tijden.
export type ArtikelDatums = { t?: number | string; gepubliceerd?: number; gewijzigd?: number | string | null };

export const artikelTijd = (waarde?: number | string | null) => waarde ? new Date(waarde).getTime() : NaN;

export function artikelDatums(item: ArtikelDatums, nu = Date.now()) {
  const vast = artikelTijd(item.gepubliceerd);
  const publicatie = Number.isFinite(vast) ? vast : artikelTijd(item.t);
  const wijziging = artikelTijd(item.gewijzigd);
  return {
    gepubliceerd: Number.isFinite(publicatie) ? new Date(publicatie).toISOString() : undefined,
    gewijzigd: Number.isFinite(publicatie) && wijziging >= publicatie && wijziging <= nu + 20 * 60000
      ? new Date(wijziging).toISOString() : undefined,
  };
}
