import { tijdstip } from "./filters";
import { publicatieTijd } from "./vandaag";
import type { Item } from "./types";

export function valideerZoekTijd(begin: string, einde: string): string {
  const b = begin ? Date.parse(begin) : null, e = einde ? Date.parse(einde) : null;
  if ((b !== null && !Number.isFinite(b)) || (e !== null && !Number.isFinite(e))) return "Vul een geldige begin- en eindtijd in.";
  if (b !== null && e !== null && b > e) return "De begintijd moet vóór of gelijk aan de eindtijd zijn.";
  return "";
}

export function filterZoekTijd(items: Item[], begin: string, einde: string, gen: number, nu: number): Item[] {
  if ((!begin && !einde) || valideerZoekTijd(begin, einde)) return items;
  const b = begin ? Date.parse(begin) : -Infinity, e = einde ? Date.parse(einde) : Infinity;
  return items.filter((item) => {
    const t = (typeof item.t === "number" && item.t > 0 ? publicatieTijd(item.t, nu) : null) ?? tijdstip(item.tijd, gen);
    return t !== null && t >= b && t <= e;
  });
}
