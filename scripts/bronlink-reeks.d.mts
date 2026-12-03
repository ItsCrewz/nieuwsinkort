export function meetBronlinkReeks(reeks: { tijdstip: string; items: unknown[]; resultaten: string[] }[]): {
  metingen: number; totaalBerichten: number; werkend: number; nietWerkend: number; onbekend: number; percentageWerkend: number; grenzen: { onder: number; boven: number };
};
