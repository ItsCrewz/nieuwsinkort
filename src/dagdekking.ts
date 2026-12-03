import { amsTijdstip, midnight } from "./tijd";

/** Meet beschikbare tijdsdekking; dit bewijst geen volledige nieuwsdekking. */
export function meetDagdekking(items: { t?: number | null }[], nu: number) {
  if (!Number.isFinite(nu)) throw new RangeError("Ongeldig meettijdstip");
  const doel = amsTijdstip(nu, 6, 0)!;
  const tijden = items.map((item) => item?.t).filter((t): t is number =>
    typeof t === "number" && Number.isFinite(t) && t >= midnight(nu) && t <= nu);
  const oudste = tijden.length ? Math.min(...tijden) : null;
  return { oudste, doel, dektVanafZes: nu < doel || oudste === null ? null : oudste <= doel };
}
