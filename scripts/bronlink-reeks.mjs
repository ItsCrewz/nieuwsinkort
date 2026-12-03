import { meetBronlinks } from "./bronlink-meting.mjs";

// Iedere momentopname telt afzonderlijk; dezelfde berichten kunnen vaker voorkomen.
export function meetBronlinkReeks(reeks) {
  if (!Array.isArray(reeks) || reeks.length === 0) throw new Error("Geen metingen");
  let vorig = -Infinity, totaalBerichten = 0, werkend = 0, nietWerkend = 0, onbekend = 0;
  for (const meting of reeks) {
    const tijdstip = meting?.tijdstip;
    if (typeof tijdstip !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(tijdstip)) throw new Error("Ongeldig tijdstip");
    const tijd = Date.parse(tijdstip);
    if (!Number.isFinite(tijd) || tijd <= vorig) throw new Error("Tijdstippen moeten oplopen");
    vorig = tijd;
    const resultaat = meetBronlinks(meting.items, meting.resultaten);
    if (!resultaat.totaal) throw new Error("Lege selectie");
    totaalBerichten += resultaat.totaal;
    werkend += resultaat.werkend;
    nietWerkend += resultaat.nietWerkend;
    onbekend += resultaat.onbekend;
  }
  return { metingen: reeks.length, totaalBerichten, werkend, nietWerkend, onbekend, percentageWerkend: werkend / totaalBerichten * 100, grenzen: { onder: werkend / totaalBerichten * 100, boven: (werkend + onbekend) / totaalBerichten * 100 } };
}
