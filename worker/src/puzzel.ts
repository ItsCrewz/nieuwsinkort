// Dagpuzzels van NRC (/puzzels/…) staan in de feed maar zijn geen nieuws: ruis in de hoofdfeed (#1469).
export function isPuzzelLink(l: string): boolean {
  try {
    const u = new URL(l);
    const h = u.hostname.toLowerCase();
    return (h === "nrc.nl" || h.endsWith(".nrc.nl")) && /^\/puzzels(\/|$)/i.test(u.pathname);
  } catch { return false; } // geen geldige URL: geen puzzellink
}
