import type { Bron } from "./types";

// #1464: bij meerdere verwijzingen van dezelfde bron ("2 van 3") een volgnummer voor de toegankelijke naam.
// Alleen uit bestaande gegevens (sitenaam, volgorde); een enkele of lege sitenaam krijgt niets.
export function bronVolgnummers(bronnen: Bron[]): (string | null)[] {
  const sleutel = (b: Bron) => (b.site ?? "").trim().toLowerCase();
  const totaal = new Map<string, number>();
  for (const b of bronnen) if (sleutel(b)) totaal.set(sleutel(b), (totaal.get(sleutel(b)) ?? 0) + 1);
  const geteld = new Map<string, number>();
  return bronnen.map((b) => {
    const k = sleutel(b);
    const n = totaal.get(k) ?? 0;
    if (n < 2) return null;
    const nr = (geteld.get(k) ?? 0) + 1;
    geteld.set(k, nr);
    return `${nr} van ${n}`;
  });
}
