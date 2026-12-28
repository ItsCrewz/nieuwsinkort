// Eén strikte publicatievoorwaarde voor alle routes (#2512):
// Worker (items/fotos/routine/data-vooraf) én Pages Function (/data.json, merge, statische fallback).
// Sluit onsamengevatte kaarten (ruw: true, ontbrekende of lege samenvatting/ai), weigeringen, meta-zinnen en ai ≈ kop uit.
import { bevatMetaZin, bijnaGelijk } from "../worker/src/somcheck";
import { isWeigering } from "../worker/src/weigering";

export type PubItem = {
  kop?: string;
  ai?: string;
  samenvatting?: string;
  punten?: string[];
  ruw?: boolean;
  alleenLink?: boolean;
  bronnen?: { site?: string; href?: string }[];
};

/** Mag deze kaart op nieuwsinkort.nl gepubliceerd worden? */
export function magPubliceren(item: PubItem | null | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  if (item.ruw) return false;
  if (item.alleenLink) return Array.isArray(item.bronnen) && item.bronnen.length > 0 && typeof item.kop === "string" && !!item.kop.trim() && typeof item.ai === "string" && item.ai.startsWith("Lees bij ");
  if (isWeigering(item)) return false;
  const kop = typeof item.kop === "string" ? item.kop.trim() : "";
  const ai = typeof item.ai === "string" ? item.ai.trim() : "";
  const sam = typeof item.samenvatting === "string" ? item.samenvatting.trim() : "";
  // Vereis altijd daadwerkelijke samenvattingstekst (ook bij oudere of statische kaarten zonder ruw-vlag) (#2512).
  if (!ai && !sam) return false;
  if (ai && kop && bijnaGelijk(ai, kop, false)) return false;
  if (sam && kop && !ai && bijnaGelijk(sam, kop, false)) return false;
  if (kop && bevatMetaZin(kop)) return false;
  if (ai && bevatMetaZin(ai)) return false;
  if (sam && bevatMetaZin(sam)) return false;
  return true;
}

/** Filtert meta-punten uit een bestaand item (ook bij oudere caches of statische data.json). */
export function schoonPubItem<T extends PubItem>(item: T): T {
  if (!Array.isArray(item.punten) || !item.punten.some((p) => typeof p === "string" && bevatMetaZin(p))) return item;
  return { ...item, punten: item.punten.filter((p) => typeof p !== "string" || !bevatMetaZin(p)) };
}
