/** Telt vastgelegde meetpunten; onbekende uitslagen blijven buiten de noemer. */
export function meetBeschikbaarheid(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new Error("Meetpunten moeten een lijst zijn");
  const tijden = new Set<number>();
  let httpsBereikbaar = 0, httpsOnbereikbaar = 0, httpsOnbekend = 0;
  let http301 = 0, httpAnders = 0, httpOnbekend = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object" || typeof rij.tijd !== "number" || !Number.isFinite(rij.tijd) || tijden.has(rij.tijd)) throw new Error("Ongeldig of dubbel meettijdstip");
    tijden.add(rij.tijd);
    for (const status of [rij.https, rij.http]) {
      if (status !== null && (!Number.isInteger(status) || status < 100 || status > 599)) throw new Error("Ongeldige status");
    }
    if (rij.https === null) httpsOnbekend++;
    else if (rij.https >= 200 && rij.https < 400) httpsBereikbaar++;
    else httpsOnbereikbaar++;
    if (rij.http === null) httpOnbekend++;
    else if (rij.http === 301) http301++;
    else httpAnders++;
  }
  const bekend = httpsBereikbaar + httpsOnbereikbaar;
  const grenzen = invoer.length ? { onder: 100 * httpsBereikbaar / invoer.length, boven: 100 * (httpsBereikbaar + httpsOnbekend) / invoer.length } : null;
  return { grenzen, totaal: invoer.length, httpsBereikbaar, httpsOnbereikbaar, httpsOnbekend, http301, httpAnders, httpOnbekend, percentage: bekend ? 100 * httpsBereikbaar / bekend : null };
}
