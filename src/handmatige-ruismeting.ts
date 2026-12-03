/** Telt handmatige oordelen; ontbrekende oordelen zijn geen bewijs van afwezigheid. */
export function meetHandmatigeRuis(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new Error("Beoordelingen moeten een lijst zijn");
  const ids = new Set<string>();
  let volledig = 0, onvolledig = 0, column = 0, social = 0, metRuis = 0, zonderRuis = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object" || typeof rij.id !== "string" || !rij.id.trim() || ids.has(rij.id.trim())) throw new Error("Ongeldig of dubbel id");
    ids.add(rij.id.trim());
    const oordelen = [rij.column, rij.social];
    if (oordelen.some((o) => o !== true && o !== false && o !== null)) throw new Error("Ongeldig oordeel");
    if (rij.column === true) column++;
    if (rij.social === true) social++;
    if (oordelen.includes(true)) metRuis++;
    if (oordelen.includes(null)) onvolledig++;
    else {
      volledig++;
      if (!oordelen.includes(true)) zonderRuis++;
    }
  }
  return { totaal: invoer.length, volledig, onvolledig, column, social, metRuis, zonderRuis, aandeel: invoer.length && !onvolledig ? metRuis / invoer.length : null,
    aandeelBereik: invoer.length ? { minimum: metRuis / invoer.length, maximum: (invoer.length - zonderRuis) / invoer.length } : null };
}
