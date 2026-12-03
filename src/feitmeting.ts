type Oordeel = "goed" | "fout" | null;

/** Telt vastgelegde kritieke controles; onbekend is nooit automatisch goed. */
export function meetFeiten(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new Error("Beoordelingen moeten een lijst zijn");
  const ids = new Set<string>();
  let volledig = 0, onvolledig = 0, metKritiekeFout = 0, zonderKritiekeFout = 0, steekproefBeoordeeld = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object" || typeof rij.id !== "string" || !rij.id.trim() || ids.has(rij.id.trim())) throw new Error("Ongeldig of dubbel id");
    ids.add(rij.id.trim());
    const oordelen: Oordeel[] = [rij.getallen, rij.namen, rij.steekproef];
    if (oordelen.some((o) => o !== "goed" && o !== "fout" && o !== null)) throw new Error("Ongeldig oordeel");
    if (rij.steekproef !== null) steekproefBeoordeeld++;
    if (oordelen.includes("fout")) metKritiekeFout++;
    if (oordelen.includes(null)) onvolledig++;
    else {
      volledig++;
      if (!oordelen.includes("fout")) zonderKritiekeFout++;
    }
  }
  return { totaal: invoer.length, volledig, onvolledig, metKritiekeFout, zonderKritiekeFout, steekproefBeoordeeld, steekproefOmvangGehaald: steekproefBeoordeeld >= 30, doel: metKritiekeFout > 0 ? "niet gehaald" : steekproefBeoordeeld >= 30 && onvolledig === 0 ? "gehaald" : "onbekend" };
}
