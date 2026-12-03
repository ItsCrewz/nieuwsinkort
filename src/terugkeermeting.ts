const MAX_DAGEN = 92;
const DAG_MS = 86_400_000;

function utcDag(waarde: unknown): number {
  if (typeof waarde !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(waarde)) throw new TypeError("Ongeldige dag");
  const tijd = Date.parse(`${waarde}T00:00:00.000Z`);
  if (!Number.isFinite(tijd) || new Date(tijd).toISOString().slice(0, 10) !== waarde) throw new TypeError("Ongeldige dag");
  return tijd;
}

/**
 * Aandeel bezoekers dat in een UTC-venster op minstens twee verschillende dagen kwam,
 * uit een aangeleverde lijst pseudonieme bezoeker-dagparen. Meerdere bezoeken op één dag
 * tellen als één. Zonder bezoeken is het aandeel onbekend (null).
 */
export function meetTerugkerendeBezoekers(invoer: unknown) {
  if (!invoer || typeof invoer !== "object" || Array.isArray(invoer)) throw new TypeError("Ongeldige invoer");
  const { venster, bezoeken } = invoer as { venster?: { van?: unknown; tot?: unknown } | null; bezoeken?: unknown };
  if (!venster || typeof venster !== "object" || !Array.isArray(bezoeken)) throw new TypeError("Ongeldige invoer");
  const van = utcDag(venster.van);
  const tot = utcDag(venster.tot);
  if (van > tot || (tot - van) / DAG_MS + 1 > MAX_DAGEN) throw new RangeError("Ongeldig venster");
  const dagen = new Map<string, Set<number>>();
  for (const bezoek of bezoeken) {
    if (!bezoek || typeof bezoek !== "object") throw new TypeError("Ongeldig bezoek");
    const { bezoeker, dag } = bezoek as { bezoeker?: unknown; dag?: unknown };
    if (typeof bezoeker !== "string" || !bezoeker || bezoeker.length > 128) throw new TypeError("Ongeldige bezoeker");
    const tijd = utcDag(dag);
    if (tijd < van || tijd > tot) throw new RangeError("Bezoek buiten venster");
    const set = dagen.get(bezoeker) ?? new Set<number>();
    set.add(tijd);
    dagen.set(bezoeker, set);
  }
  const terugkerend = [...dagen.values()].filter((set) => set.size >= 2).length;
  return {
    van: venster.van as string, tot: venster.tot as string,
    bezoekers: dagen.size, terugkerend, aandeel: dagen.size ? terugkerend / dagen.size : null,
  };
}
