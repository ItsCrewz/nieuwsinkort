// Door Joey gekozen open bronnen (28-12-2026): alleen tekst, altijd met bronvermelding.
export type OpenId = "eu" | "prorail" | "cpb" | "cbg" | "rdi" | "onderwijsinspectie" | "surf" | "koninklijkhuis" | "nctv" | "rekenkamer";
export type OpenBron = { id: OpenId; naam: string; domein: string; volgens: string; alias: RegExp; licentie: string; licentieUrl: string; dagMax: number };

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const CC4 = "https://creativecommons.org/licenses/by/4.0/";
export const OPEN_UA = "NieuwsInKort/1.0 (+https://nieuwsinkort.nl/over)";
export const OPEN_INTERVAL_MS = 60 * 60e3;
export const PRORAIL_SITEMAP = "https://www.prorail.nl/nieuws-Sitemap.xml";

export const OPEN_BRONNEN: OpenBron[] = [
  { id: "eu", naam: "Europese Commissie in Nederland", domein: "netherlands.representation.ec.europa.eu", volgens: "de Europese Commissie", alias: /Europese Commissie|\bEurocommissaris|\bde Commissie\b/i, licentie: "CC BY 4.0", licentieUrl: CC4, dagMax: 3 },
  { id: "prorail", naam: "ProRail", domein: "prorail.nl", volgens: "ProRail", alias: /\bProRail\b/i, licentie: "Hergebruik met naamsvermelding", licentieUrl: "https://www.prorail.nl/copyright", dagMax: 3 },
  { id: "cpb", naam: "CPB", domein: "cpb.nl", volgens: "het CPB", alias: /\bCPB\b|Centraal Planbureau/i, licentie: "CC BY 3.0 NL", licentieUrl: "https://creativecommons.org/licenses/by/3.0/nl/", dagMax: 3 },
  { id: "cbg", naam: "CBG", domein: "cbg-meb.nl", volgens: "het CBG", alias: /\bCBG\b|College ter Beoordeling van Geneesmiddelen/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 3 },
  { id: "rdi", naam: "RDI", domein: "rdi.nl", volgens: "de RDI", alias: /\bRDI\b|Rijksinspectie Digitale Infrastructuur/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 3 },
  { id: "onderwijsinspectie", naam: "Inspectie van het Onderwijs", domein: "onderwijsinspectie.nl", volgens: "de Inspectie van het Onderwijs", alias: /Inspectie van het Onderwijs|\bonderwijsinspectie\b/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 2 },
  { id: "surf", naam: "SURF", domein: "surf.nl", volgens: "SURF", alias: /\bSURF(?:cert)?\b/i, licentie: "CC BY 4.0", licentieUrl: CC4, dagMax: 2 },
  { id: "koninklijkhuis", naam: "Koninklijk Huis", domein: "koninklijkhuis.nl", volgens: "het Koninklijk Huis", alias: /Koninklijk(?:e)? Huis|\bRijksvoorlichtingsdienst\b|\bRVD\b/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 2 },
  { id: "nctv", naam: "NCTV", domein: "nctv.nl", volgens: "de NCTV", alias: /\bNCTV\b|Nationaal Coördinator Terrorismebestrijding en Veiligheid/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 2 },
  { id: "rekenkamer", naam: "Algemene Rekenkamer", domein: "rekenkamer.nl", volgens: "de Algemene Rekenkamer", alias: /\b(?:Algemene )?Rekenkamer\b/i, licentie: "CC0 1.0", licentieUrl: CC0, dagMax: 2 },
];

export function openBron(url: unknown): OpenBron | undefined {
  if (typeof url !== "string" || !url) return undefined;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return OPEN_BRONNEN.find((b) => h === b.domein || h.endsWith("." + b.domein));
  } catch { return undefined; }
}

export type OpenLink = { site: string; href: string; licentie?: string; licentieUrl?: string; vermelding?: string };

export function openLicentie<T extends OpenLink>(b: T): T & OpenLink {
  const p = openBron(b?.href);
  if (!p) return b;
  const bewerkt = p.licentie.startsWith("CC BY") || p.id === "prorail" ? " De tekst is bewerkt door Nieuws in het kort." : "";
  const vermelding = "Bron: " + (p.id === "cpb" ? "CPB (Centraal Planbureau)" : p.naam) + ", " + p.licentie + "." + bewerkt;
  if (b.licentie === p.licentie && b.licentieUrl === p.licentieUrl && b.vermelding === vermelding) return b;
  return { ...b, licentie: p.licentie, licentieUrl: p.licentieUrl, vermelding };
}

export function isOpenKaart(item: { bronnen?: { href?: string }[] } | null | undefined): boolean {
  return Array.isArray(item?.bronnen) && item!.bronnen!.some((b) => !!openBron(b?.href));
}

/** Publieke kaart: licentie en bronvermelding toevoegen en alle beelden van deze tekstbronnen verwijderen. */
export function openPubliekeKaart<T>(item: T): T {
  const i: any = item;
  if (!i || typeof i !== "object") return item;
  const kaart = isOpenKaart(i);
  let uit = i;
  const zet = () => { if (uit === i) uit = { ...i }; };
  if (Array.isArray(i.bronnen) && kaart) {
    const bronnen = i.bronnen.map((b: any) => b && typeof b === "object" ? openLicentie(b) : b);
    if (bronnen.some((b: any, n: number) => b !== i.bronnen[n])) { zet(); uit.bronnen = bronnen; }
  }
  if (kaart) {
    for (const k of ["beeld", "beelden", "video", "videos"]) if (k in i) { zet(); delete uit[k]; }
  } else {
    if (openBron(i.beeld)) { zet(); delete uit.beeld; }
    if (Array.isArray(i.beelden) && i.beelden.some((u: unknown) => openBron(u))) {
      zet();
      const rest = i.beelden.filter((u: unknown) => !openBron(u));
      if (rest.length) uit.beelden = rest; else delete uit.beelden;
    }
  }
  return uit as T;
}
