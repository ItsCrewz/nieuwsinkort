// Voorkeuren van de rubriekenpagina (#2612 fase 5): eigen volgorde, favorieten en "gezien"-tijden per rubriek, alleen in localStorage.
// Alles is defensief: kapotte of ontbrekende opslag geeft de standaardvolgorde, nooit een fout.
export type RubriekPrefs = { volgorde: string[]; fav: string[] };
export type GezienMap = Record<string, number>;
type Opslag = Pick<Storage, "getItem" | "setItem">;
const SLEUTEL = "nieuwsinkort-rubrieken";
const GEZIEN = "nieuwsinkort-rubrieken-gezien";
const lijst = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.toLowerCase() !== "dumpert"))] : [];
const opslag = (): Opslag | null => { try { return window.localStorage; } catch { return null; } };

export function leesRubriekPrefs(o: Opslag | null = opslag()): RubriekPrefs {
  try {
    const v = JSON.parse(o?.getItem(SLEUTEL) ?? "null");
    return { volgorde: lijst(v?.volgorde), fav: lijst(v?.fav) };
  } catch { return { volgorde: [], fav: [] }; } // kapotte JSON: standaard
}
export function schrijfRubriekPrefs(p: RubriekPrefs, o: Opslag | null = opslag()): void {
  try { o?.setItem(SLEUTEL, JSON.stringify(p)); } catch { /* opslag vol of geblokkeerd: de keuze geldt dan alleen deze sessie */ }
}
/** Opgeslagen volgorde eerst (onbekende id's vallen weg), nieuwe rubrieken achteraan in standaardvolgorde. */
export function rubriekVolgorde(ids: string[], opgeslagen: string[]): string[] {
  const rest = new Set(ids);
  const eerst = opgeslagen.filter((id) => rest.delete(id));
  return [...eerst, ...ids.filter((id) => rest.has(id))];
}
/** Verplaats over het gevraagde aantal plaatsen; dezelfde array terug als de positie niet verandert. */
export function verplaats(l: string[], id: string, d: number): string[] {
  const i = l.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= l.length || !Number.isInteger(d) || d === 0) return l;
  const n = [...l];
  n.splice(i, 1);
  n.splice(j, 0, id);
  return n;
}
/** Verplaats binnen de zichtbare volgorde en bewaar de volledige opgeslagen lijst: tijdelijk lege rubrieken houden hun plek. */
export function verplaatsBewaard(opgeslagen: string[], zichtbaar: string[], id: string, d: number): string[] {
  const nieuw = verplaats(zichtbaar, id, d);
  if (nieuw === zichtbaar) return opgeslagen;
  const zicht = new Set(zichtbaar);
  const basis = [...new Set([...opgeslagen, ...zichtbaar])];
  let n = 0;
  return basis.map((x) => (zicht.has(x) ? nieuw[n++] : x));
}
export const wissel = (l: string[], id: string): string[] => l.includes(id) ? l.filter((x) => x !== id) : [...l, id];

export function leesGezien(o: Opslag | null = opslag()): GezienMap {
  try {
    const v = JSON.parse(o?.getItem(GEZIEN) ?? "null");
    return Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([k, t]) => k.toLowerCase() !== "dumpert" && typeof t === "number" && Number.isFinite(t))) as GezienMap;
  } catch { return {}; }
}
export function markeerGezien(id: string, nu = Date.now(), o: Opslag | null = opslag()): void {
  try { o?.setItem(GEZIEN, JSON.stringify({ ...leesGezien(o), [id]: nu })); } catch { /* geen opslag: "nieuw" blijft dan simpelweg weg */ }
}
