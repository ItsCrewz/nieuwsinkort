/** Meet handmatig beoordeelde clusters met minstens twee bronnen. */
export function meetSamenvoegingen(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new TypeError("Verwacht een lijst clusters");
  const ids = new Set<string>();
  let onterecht = 0, terecht = 0, onbekend = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object") throw new TypeError("Ongeldig cluster");
    const { id, bronnen, onterecht: oordeel } = rij;
    if (typeof id !== "string" || !id.trim() || id !== id.trim() || ids.has(id) ||
        !Number.isSafeInteger(bronnen) || bronnen < 2 ||
        !(oordeel === true || oordeel === false || oordeel === null)) {
      throw new TypeError("Ongeldig of dubbel cluster");
    }
    ids.add(id);
    if (oordeel === null) onbekend++;
    else if (oordeel) onterecht++;
    else terecht++;
  }
  return { totaal: invoer.length, onterecht, terecht, onbekend,
    aandeelOnterecht: onterecht + terecht ? onterecht / (onterecht + terecht) : null,
    ondergrens: invoer.length ? onterecht / invoer.length : null,
    bovengrens: invoer.length ? (onterecht + onbekend) / invoer.length : null };
}
