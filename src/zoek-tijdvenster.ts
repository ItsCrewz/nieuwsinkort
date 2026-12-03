import { tijdstip } from "./filters";
import { publicatieTijd } from "./vandaag";
import type { Item } from "./types";

// Staat van het tijdvenster; `pas` (de filterfunctie) komt uit de los geladen veldmodule, zodat de hoofdbundel klein blijft.
export type ZoekTijd = { begin?: string; einde?: string; pas?: (items: Item[], gegenereerd?: string) => Item[] };
export type ZoekTijdFout = "" | "ongeldig" | "omgekeerd";

export function valideerZoekTijd(begin: string, einde: string): ZoekTijdFout {
  const b = begin ? Date.parse(begin) : null, e = einde ? Date.parse(einde) : null;
  if ((b !== null && b !== b) || (e !== null && e !== e)) return "ongeldig";
  return b !== null && e !== null && b > e ? "omgekeerd" : "";
}

// Ongeldige of omgekeerde grenzen laten de uitkomst ongemoeid; items zonder betrouwbare tijd vallen bij een geldig venster weg.
export function filterZoekTijd(items: Item[], begin: string, einde: string, gen: number, nu: number): Item[] {
  if ((!begin && !einde) || valideerZoekTijd(begin, einde)) return items;
  const b = begin ? Date.parse(begin) : -Infinity, e = einde ? Date.parse(einde) : Infinity;
  return items.filter((item) => {
    const t = (item.t ? publicatieTijd(item.t, nu) : null) ?? tijdstip(item.tijd, gen);
    return t !== null && t >= b && t <= e;
  });
}
