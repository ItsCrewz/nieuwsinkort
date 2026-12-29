import { aparteKaart } from "./aparte-kaart";
// Door Joey goedgekeurde primaire bronnen (28-12-2026): alleen tekst, altijd met bronvermelding.
export type PrimairId = "haarlem" | "rijksoverheid" | "cbs" | "knmi" | "om" | "nvwa" | "igj" | "ilt";
export type Primair = { id: PrimairId; naam: string; domein: string; volgens: string; alias: RegExp; licentie: string; dagMax: number };

export const CC_BY = "https://creativecommons.org/licenses/by/4.0/";
export const PRIMAIRE_BRONNEN: Primair[] = [
  { id: "haarlem", naam: "Gemeente Haarlem", domein: "haarlem.nl", volgens: "de gemeente Haarlem", alias: /\bhaarlem\b/i, licentie: "CC0", dagMax: 4 },
  { id: "rijksoverheid", naam: "Rijksoverheid", domein: "rijksoverheid.nl", volgens: "de Rijksoverheid", alias: /rijksoverheid|\bkabinet\b|\bregering\b/i, licentie: "CC0 1.0", dagMax: 5 },
  { id: "cbs", naam: "CBS", domein: "cbs.nl", volgens: "het CBS", alias: /\bCBS\b|Centraal Bureau voor de Statistiek/i, licentie: "CC BY 4.0", dagMax: 3 },
  { id: "knmi", naam: "KNMI", domein: "knmi.nl", volgens: "het KNMI", alias: /\bKNMI\b|Koninklijk Nederlands Meteorologisch Instituut/i, licentie: "CC0", dagMax: 3 },
  { id: "om", naam: "Openbaar Ministerie", domein: "om.nl", volgens: "het Openbaar Ministerie", alias: /\bOM\b|Openbaar Ministerie|officier van justitie/i, licentie: "CC0 1.0", dagMax: 3 },
  { id: "nvwa", naam: "NVWA", domein: "nvwa.nl", volgens: "de NVWA", alias: /\bNVWA\b|Nederlandse Voedsel- en Warenautoriteit/i, licentie: "CC0", dagMax: 4 },
  { id: "igj", naam: "Inspectie Gezondheidszorg en Jeugd", domein: "igj.nl", volgens: "de Inspectie Gezondheidszorg en Jeugd", alias: /\bIGJ\b|Inspectie Gezondheidszorg en Jeugd/i, licentie: "CC0", dagMax: 3 },
  { id: "ilt", naam: "Inspectie Leefomgeving en Transport", domein: "ilent.nl", volgens: "de Inspectie Leefomgeving en Transport", alias: /\bILT\b|Inspectie Leefomgeving en Transport/i, licentie: "CC0 1.0", dagMax: 3 },
];

export function hostVan(url: unknown): string {
  try { return typeof url === "string" ? new URL(url).hostname.toLowerCase() : ""; } catch { return ""; }
}
const opDomein = (h: string, d: string) => h === d || h.endsWith("." + d);

export function primairVan(url: unknown): Primair | undefined {
  const h = hostVan(url);
  if (!h) return undefined;
  return PRIMAIRE_BRONNEN.find((p) => opDomein(h, p.domein));
}

export const PRIMAIR_UA = "NieuwsInKort/1.0 (+https://nieuwsinkort.nl/over)";
export const alleenTekst = (url: unknown): boolean => !!primairVan(url);

export type LicentieBron = { site: string; href: string; licentie?: string; licentieUrl?: string; vermelding?: string };

export function licentieBron<T extends LicentieBron>(b: T): T & LicentieBron {
  const p = primairVan(b?.href);
  if (p) {
    if (p.id === "cbs") return { ...b, licentie: "CC BY 4.0", licentieUrl: CC_BY, vermelding: "Bron: CBS (Centraal Bureau voor de Statistiek), CC BY 4.0. De tekst is bewerkt door Nieuws in het kort." };
    return { ...b, licentie: p.licentie, vermelding: "Bron: " + p.naam + ", " + p.licentie + "." };
  }
  return b;
}

export { aparteKaart } from "./aparte-kaart";

/** Serverkant: licentie en bronvermelding toevoegen en foto's verwijderen. */
export function publiekePrimaireKaart<T extends { bronnen?: LicentieBron[]; beeld?: string; beelden?: string[] }>(item: T): T | null {
  if (!item || typeof item !== "object" || !aparteKaart(item)) return item;
  const bronnen = item.bronnen || [];
  const nieuw = bronnen.map((b) => b && typeof b === "object" ? licentieBron(b) : b);
  const gelijk = nieuw.every((b, i) => {
    const o = bronnen[i];
    return b === o || (b.licentie === o.licentie && b.licentieUrl === o.licentieUrl && b.vermelding === o.vermelding);
  });
  const uit = zonderVerbodenBeeld(item);
  return gelijk ? uit : { ...uit, bronnen: nieuw };
}

/** Verwijder foto's van tekstbronnen; andere kaarten blijven hetzelfde object. */
export function zonderVerbodenBeeld<T extends { bronnen?: { site?: string; href?: string }[]; beeld?: string; beelden?: string[] }>(item: T): T {
  if (!item || typeof item !== "object") return item;
  const bronnen = Array.isArray(item.bronnen) ? item.bronnen : [];
  const tekstbron = bronnen.some((b) => alleenTekst(b?.href));
  const alleenDeze = tekstbron && bronnen.every((b) => alleenTekst(b?.href));
  const verboden = (u: string) => alleenDeze || alleenTekst(u);
  const beelden = Array.isArray(item.beelden) ? item.beelden : undefined;
  const weg = (typeof item.beeld === "string" && !!item.beeld && verboden(item.beeld)) || !!beelden?.some((u) => typeof u === "string" && verboden(u));
  if (!weg) return item;
  const uit = { ...item };
  if (typeof uit.beeld === "string" && verboden(uit.beeld)) delete uit.beeld;
  if (beelden) {
    const rest = beelden.filter((u) => !(typeof u === "string" && verboden(u)));
    if (rest.length) uit.beelden = rest; else delete uit.beelden;
  }
  return uit;
}
