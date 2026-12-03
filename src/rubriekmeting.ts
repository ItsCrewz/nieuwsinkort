/** Vergelijkt onafhankelijke rubriekoordelen; verschillen blijven buiten de juistheidsscore. */
export function meetRubrieken(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new TypeError("Verwacht een lijst beoordelingen");
  const ids = new Set<string>();
  let overeenstemming = 0, verschil = 0, onvolledig = 0, juist = 0, onjuist = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object") throw new TypeError("Ongeldige beoordeling");
    const { id, rubriek, beoordelaar1, beoordelaar2 } = rij;
    const tekst = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
    if (!tekst(id) || ids.has(id) || !tekst(rubriek) || !(beoordelaar1 === null || tekst(beoordelaar1)) || !(beoordelaar2 === null || tekst(beoordelaar2))) throw new TypeError("Ongeldige of dubbele beoordeling");
    ids.add(id);
    if (beoordelaar1 === null || beoordelaar2 === null) onvolledig++;
    else if (beoordelaar1 !== beoordelaar2) verschil++;
    else {
      overeenstemming++;
      if (rubriek === beoordelaar1) juist++; else onjuist++;
    }
  }
  return { totaal: invoer.length, overeenstemming, verschil, onvolledig, juist, onjuist,
    aandeelOvereenstemming: overeenstemming + verschil ? overeenstemming / (overeenstemming + verschil) : null,
    aandeelJuist: juist + onjuist ? juist / (juist + onjuist) : null,
    ondergrensJuist: invoer.length ? juist / invoer.length : null,
    bovengrensJuist: invoer.length ? (invoer.length - onjuist) / invoer.length : null };
}
