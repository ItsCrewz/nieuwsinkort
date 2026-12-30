/** sleutel die alleen een rubriekstaart en ".nl" weghaalt ("AD Formule 1" = "AD", "NU.nl Voetbal" = "NU.nl"); "The Verge" en "The Decoder" blijven verschillend (anders dan uitgever()) */
export const bronSleutel = (site: string) => site.trim().toLowerCase().replace(/\s+(voetbal|football|formule 1|f1|auto|sport)$/, "").replace(/\.nl$/, "");

/** Feednamen die voor de offline bevestigingsscore dezelfde uitgever aanduiden. */
export function bevestigingsUitgever(site: string) {
  const sleutel = bronSleutel(site);
  if (/^nos (algemeen|binnenland|buitenland|politiek|economie|tech|cultuur & media)$/.test(sleutel)) return "nos";
  if (/^nu\.nl (algemeen|buitenland|economie|entertainment|media|achterklap|muziek|film)$/.test(sleutel)) return "nu";
  if (/^ad (nieuws|show|cultuur)$/.test(sleutel)) return "ad";
  if (sleutel === "telegraaf entertainment") return "telegraaf";
  if (/^tweakers (mixed|nieuws)$/.test(sleutel)) return "tweakers";
  return sleutel;
}
/** één bron per uitgever ("AD" = "AD Formule 1"): de eerste blijft, volgorde behouden (#443) */
export function eenPerUitgever<T extends { site: string }>(bronnen: T[]): T[] {
  const gezien = new Set<string>();
  return bronnen.filter((b) => { const u = bronSleutel(b.site); if (gezien.has(u)) return false; gezien.add(u); return true; });
}

