/** Beoordeelt vastgelegde HTTP-antwoorden tegen dezelfde HTTPS-locatie. */
export function meetRedirects(adres: unknown, invoer: unknown) {
  if (typeof adres !== "string") throw new Error("Ongeldig controleadres");
  let bron: URL;
  try { bron = new URL(adres); } catch { throw new Error("Ongeldig controleadres"); }
  if (bron.protocol !== "http:" || bron.username || bron.password || bron.hash) throw new Error("Ongeldig controleadres");
  const doel = new URL(bron.href);
  doel.protocol = "https:";
  if (!Array.isArray(invoer)) throw new Error("Meetpunten moeten een lijst zijn");
  let juist = 0, onjuist = 0, onbekend = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object" || (rij.status !== null && (!Number.isInteger(rij.status) || rij.status < 100 || rij.status > 599)) || (rij.locatie !== null && typeof rij.locatie !== "string")) throw new Error("Ongeldig meetpunt");
    let locatie: URL | null = null;
    if (rij.locatie !== null) {
      try { locatie = new URL(rij.locatie, bron); } catch { throw new Error("Ongeldige locatie"); }
    }
    if (rij.status === null || (rij.status === 301 && !locatie)) onbekend++;
    else if (rij.status === 301 && locatie?.href === doel.href) juist++;
    else onjuist++;
  }
  return { totaal: invoer.length, juist, onjuist, onbekend };
}
