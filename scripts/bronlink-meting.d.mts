export type Uitslag = "werkend" | "niet-werkend" | "onbekend";
export function meetBronlinks(items: { bronnen?: { href?: unknown }[] }[], resultaten: Uitslag[]): ReturnType<typeof telBronlinkUitslagen>;
export function bronlinkUitslag(uitslagen: Uitslag[]): Uitslag;
export function telBronlinkUitslagen(kaarten: Uitslag[]): { totaal: number; werkend: number; nietWerkend: number; onbekend: number; percentageWerkend: number | null; grenzen: { onder: number; boven: number } | null };
