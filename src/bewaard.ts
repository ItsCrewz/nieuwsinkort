// Bewaar de inhoud lokaal, zodat een bericht na een dagwissel leesbaar blijft.
import type { Item } from "./types";
import { artikelId } from "./artikelid";
import { valideer } from "./valideer";
import { itemKey } from "./nieuws-hulp";
import { herstelItemTekst } from "./schoon";
import { corrigeerItem } from "./correcties";

export const BEWAARD_SLEUTEL = "nieuwsinkort-bewaard-v3";
export const bewaarId = (item: Item) => artikelId(item) || itemKey(item);
export type BewaardBericht = { item: Item; dag: string };
/** Eerder bewaarde berichten tonen met dezelfde tekstregels als verse data (#2612): afgebroken ai/samenvatting/kernpunten worden hersteld. Blijft er
 *  niets heel over, dan houdt het bericht alleen zijn kop en bronlinks (nooit een afgebroken zin); het blijft bewaard, zodat de gebruiker het kan verwijderen. */
export const herstelBewaard = (b: BewaardBericht): BewaardBericht => {
  const item: any = { ...corrigeerItem(b.item) };
  herstelItemTekst(item);
  return { ...b, item };
};
export function leesBewaard(storage?: Pick<Storage, "getItem"> | null): BewaardBericht[] {
  try {
    const waarde: unknown = JSON.parse(storage?.getItem(BEWAARD_SLEUTEL) || "[]");
    if (!Array.isArray(waarde)) return [];
    return waarde.filter((b): b is BewaardBericht => {
      if (!b || typeof b.dag !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.dag)) return false;
      try { return valideer({ gegenereerd: `${b.dag}T12:00:00Z`, datum: b.dag, dag_samenvatting: "", items: [b.item], filmpjes: [], dumpert: [] }).data.items.length === 1; } catch { return false; }
    }).slice(0, 100).map(herstelBewaard);
  } catch { return []; } // Geblokkeerde of beschadigde opslag mag lezen niet verhinderen.
}
export function wisselBewaard(lijst: BewaardBericht[], item: Item, dag: string): BewaardBericht[] {
  const id = bewaarId(item);
  return lijst.some((b) => bewaarId(b.item) === id) ? lijst.filter((b) => bewaarId(b.item) !== id) : [{ item, dag }, ...lijst].slice(0, 100);
}
