import { ruisredenen, type RuisKaart } from "./ruis";
import { vanVandaag } from "./vandaag";
import { ontdubbelVerhalen } from "./verhaaldubbel";

type Kandidaat = RuisKaart & {
  id?: string; kop: string; bronnen?: { site: string; href: string }[];
};

/** Selectie uit de beschikbare dagberichten; bronbereikbaarheid en inhoud vergen aparte controle. */
export function hoofdselectie<T extends Kandidaat>(items: T[], nu: number) {
  const geschikt = items.filter((i) => i && vanVandaag(i.t, nu) && ruisredenen(i).length === 0)
    .map((i) => ({ ...i, bronnen: i.bronnen?.filter((b) => typeof b?.site === "string" && typeof b.href === "string") }));
  const gekozen: T[] = [];
  let woorden = 0;
  for (const item of ontdubbelVerhalen(geschikt).sort((a, b) => (b.t || 0) - (a.t || 0))) {
    if (gekozen.length === 15) break;
    // Samenvoegen kan de bronlijst inkorten en daarmee het oordeel veranderen.
    if (ruisredenen(item).length) continue;
    const aantal = `${item.kop} ${item.ai} ${item.samenvatting}`.trim().split(/\s+/u).length;
    if (woorden + aantal > 1150) continue;
    gekozen.push(item); woorden += aantal;
  }
  return { items: gekozen, tekort: Math.max(0, 10 - gekozen.length), woorden, leestijd: woorden / 230 };
}
