import { meetDagdekkingBestand } from "./dagdekking-bestand";

/** Vat afzonderlijke momentopnamen samen; dit bewijst geen continue dekking. */
export function meetDagdekkingReeks(opnamen: { tijd: number; data: unknown }[]) {
  if (!Array.isArray(opnamen) || opnamen.length === 0) throw new TypeError("Geen meetmomenten");
  const gezien = new Set<number>();
  const telling = { gehaald: 0, nietGehaald: 0, onbekend: 0 };
  const metingen = opnamen.map(({ tijd, data }) => {
    if (!Number.isFinite(tijd) || gezien.has(tijd)) throw new TypeError("Ongeldig of dubbel meettijdstip");
    gezien.add(tijd);
    const meting = meetDagdekkingBestand(data, tijd);
    if (meting.dektVanafZes === true) telling.gehaald++;
    else if (meting.dektVanafZes === false) telling.nietGehaald++;
    else telling.onbekend++;
    return { tijd, ...meting };
  });
  return { telling, metingen };
}
