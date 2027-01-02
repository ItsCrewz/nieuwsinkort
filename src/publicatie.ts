import { officieelToegelaten } from "./aparte-kaart";
// Eén strikte publicatievoorwaarde voor alle routes (#2512):
// Worker (items/fotos/routine/data-vooraf) én Pages Function (/data.json, merge, statische fallback).
// Sluit onsamengevatte kaarten (ruw: true, ontbrekende of lege samenvatting/ai), weigeringen, meta-zinnen en ai ≈ kop uit.
import { bevatMetaZin, bijnaGelijk } from "../worker/src/somcheck";
import { isWeigering } from "../worker/src/weigering";
import { isPromotieItem } from "../worker/src/puzzel";

export type PubItem = {
  kop?: string;
  ai?: string;
  samenvatting?: string;
  punten?: string[];
  ruw?: boolean;
  officieel?: boolean;
  geverifieerd?: boolean;
  alleenLink?: boolean;
  bronnen?: { site?: string; href?: string }[];
};

// Eenmalige compatibiliteit met oude caches van de op 29-12-2026 verwijderde nieuwsbron.
export function verwijderdeBron(url: unknown): boolean {
  return typeof url === "string" && /^(?:https?:\/\/)?(?:[^/?#]*\.)?politie\.nl\.?(?::\d+)?(?:[/?#]|$)/i.test(url);
}
export function verwijderdeBronNaam(naam: unknown, href?: unknown): boolean {
  return verwijderdeBron(href) || (typeof naam === "string" && /^politie(?:\s+rss(?:\s+.*)?|\s+haarlem(?:\s+\(x\))?|\.nl)?$/i.test(naam.trim()));
}

/** Mag deze kaart op nieuwsinkort.nl gepubliceerd worden? */
export function magPubliceren(item: PubItem | null | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  if (item.ruw || !officieelToegelaten(item)) return false;
  if (isPromotieItem(item)) return false;
  if (Array.isArray(item.bronnen) && item.bronnen.length) {
    const b = item.bronnen[0];
    if (b && verwijderdeBronNaam(b.site, b.href)) return false;
  }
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

/** De gedeelde artikelpagina is alleen beschikbaar voor gecontroleerde samenvattingen. */
export function heeftBerichtpagina<T extends PubItem>(item: T | undefined): item is T & { geverifieerd: true; alleenLink?: false } {
  return item?.geverifieerd === true && !item.alleenLink && magPubliceren(item);
}

/** Filtert meta-punten uit een bestaand item (ook bij oudere caches of statische data.json). */
export function schoonPubItem<T extends PubItem>(item: T): T {
  if (Array.isArray(item.bronnen) && item.bronnen.some((b) => b && verwijderdeBronNaam(b.site, b.href))) {
    item = { ...item, bronnen: item.bronnen.filter((b) => !b || !verwijderdeBronNaam(b.site, b.href)) };
  }
  if (!Array.isArray(item.punten) || !item.punten.some((p) => typeof p === "string" && bevatMetaZin(p))) return item;
  return { ...item, punten: item.punten.filter((p) => typeof p !== "string" || !bevatMetaZin(p)) };
}
