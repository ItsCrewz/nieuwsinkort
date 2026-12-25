// Eén strikte publicatievoorwaarde voor alle routes (#2512):
// Worker (items/fotos/routine/data-vooraf) én Pages Function (/data.json, merge, statische fallback).
// Sluit onsamengevatte kaarten (ruw: true, lege samenvatting/ai), weigeringen, meta-zinnen en ai ≈ kop uit.
import { bevatMetaZin, bijnaGelijk } from "../worker/src/somcheck";
import { isWeigering } from "../worker/src/weigering";

export type PubItem = {
  kop?: string;
  ai?: string;
  samenvatting?: string;
  punten?: string[];
  ruw?: boolean;
};

/** Mag deze kaart op nieuwsinkort.nl gepubliceerd worden? */
export function magPubliceren(item: PubItem | null | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  if (item.ruw) return false;
  if (isWeigering(item)) return false;
  const kop = typeof item.kop === "string" ? item.kop.trim() : "";
  const heeftAiVeld = typeof item.ai === "string" || item.ai === null;
  const heeftSamVeld = typeof item.samenvatting === "string" || item.samenvatting === null;
  const ai = typeof item.ai === "string" ? item.ai.trim() : "";
  const sam = typeof item.samenvatting === "string" ? item.samenvatting.trim() : "";
  // Kaarten met lege samenvattingsvelden (bv. { kop: "...", ai: "", samenvatting: "" }) nooit publiceren (#2512).
  if ((heeftAiVeld || heeftSamVeld) && !ai && !sam) return false;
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
