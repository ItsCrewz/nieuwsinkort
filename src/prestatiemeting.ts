type Oordeel = "gehaald" | "niet gehaald" | "onbekend";

/** Beoordeelt vastgelegde mobiele p75-waarden, in milliseconden en CLS-eenheden. */
export function beoordeelMobielePrestaties(invoer: unknown) {
  if (!invoer || typeof invoer !== "object" || Array.isArray(invoer)) throw new Error("Ongeldige meting");
  const waarden = invoer as Record<string, unknown>;
  function oordeel(waarde: unknown, grens: number): Oordeel {
    if (waarde === null) return "onbekend";
    if (typeof waarde !== "number" || !Number.isFinite(waarde) || waarde < 0) throw new Error("Ongeldige meetwaarde");
    return waarde <= grens ? "gehaald" : "niet gehaald";
  }
  const lcp = oordeel(waarden.lcpMs, 2500);
  const inp = oordeel(waarden.inpMs, 200);
  const cls = oordeel(waarden.cls, 0.1);
  const oordelen = [lcp, inp, cls];
  const totaal: Oordeel = oordelen.includes("niet gehaald") ? "niet gehaald" : oordelen.includes("onbekend") ? "onbekend" : "gehaald";
  return { lcp, inp, cls, totaal };
}

/** Berekent per metriek de nearest-rank p75 van afzonderlijke waarnemingen. */
export function berekenMobieleP75(invoer: unknown) {
  if (!invoer || typeof invoer !== "object" || Array.isArray(invoer)) throw new Error("Ongeldige waarnemingen");
  const waarden = invoer as Record<string, unknown>;
  function p75(reeks: unknown): number | null {
    if (!Array.isArray(reeks) || reeks.some((waarde) => typeof waarde !== "number" || !Number.isFinite(waarde) || waarde < 0)) {
      throw new Error("Ongeldige waarnemingen");
    }
    if (!reeks.length) return null;
    const gesorteerd = [...reeks].sort((a, b) => a - b);
    return gesorteerd[Math.ceil(0.75 * gesorteerd.length) - 1];
  }
  return { lcpMs: p75(waarden.lcpMs), inpMs: p75(waarden.inpMs), cls: p75(waarden.cls) };
}
