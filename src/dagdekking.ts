import { amsTijdstip, midnight } from "./tijd";

/** Meet beschikbare tijdsdekking; dit bewijst geen volledige nieuwsdekking. */
export function meetDagdekking(items: { t?: number | null }[], nu: number) {
  if (!Number.isFinite(nu)) throw new RangeError("Ongeldig meettijdstip");
  const doel = amsTijdstip(nu, 6, 0)!;
  const begin = midnight(nu);
  let oudste: number | null = null;
  for (const item of items) {
    const t = item?.t;
    if (typeof t === "number" && Number.isFinite(t) && t >= begin && t <= nu && (oudste === null || t < oudste)) oudste = t;
  }
  return { oudste, doel, dektVanafZes: nu < doel || oudste === null ? null : oudste <= doel };
}
