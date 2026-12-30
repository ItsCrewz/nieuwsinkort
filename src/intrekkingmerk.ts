import { tekstHash } from "./teksthash";

/** Alleen gewijzigde intrekkingen gaan buiten de gewone publicatiecadans om. */
export function intrekkingMerk(uur: { ingetrokken?: string[]; ingetrokkenBronmerken?: string[]; ingetrokkenBronIds?: string[] }): string | undefined {
  const lijsten = [uur.ingetrokken, uur.ingetrokkenBronmerken, uur.ingetrokkenBronIds].map((lijst) => Array.isArray(lijst) ? lijst : []);
  if (lijsten.some((lijst) => lijst.length)) return tekstHash(JSON.stringify(lijsten.map((lijst) => [...new Set(lijst)].sort())));
}
