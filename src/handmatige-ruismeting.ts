import { ruisredenen, type Ruisreden } from "./ruis";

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

/** Controleert alle geselecteerde ID's op herkenbare ruis. Ongemarkeerde vormen blijven onbekend. */
export function meetAutomatischeSelectieruis(data: unknown) {
  const selectie = (data as { hoofdselectie?: { items?: unknown } } | null)?.hoofdselectie?.items;
  if (!Array.isArray(selectie)) throw new Error("Respons bevat geen hoofdselectie");
  const kaarten = new Map<string, Set<Ruisreden>>();
  for (const kaart of selectie) {
    if (typeof kaart?.id !== "string" || !kaart.id.trim()) throw new Error("Hoofdselectie bevat een kaart zonder id");
    const id = kaart.id.trim();
    const redenen = kaarten.get(id) ?? new Set<Ruisreden>();
    for (const reden of ruisredenen(kaart)) redenen.add(reden);
    kaarten.set(id, redenen);
  }
  const oordelen = Array.from(kaarten, ([id, redenen]) => ({ id, redenen: [...redenen], ruis: redenen.size > 0 ? true : null }));
  const metRuis = oordelen.filter((o) => o.ruis === true).length;
  return {
    methode: "automatisch",
    totaal: oordelen.length,
    dubbeleIds: selectie.length - oordelen.length,
    metRuis,
    onbekend: oordelen.length - metRuis,
    aandeelHerkend: oordelen.length ? metRuis / oordelen.length : null,
    oordelen,
  };
}
