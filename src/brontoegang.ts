import { normLink } from "./linknorm";
// Uitgevers die directe toegang weigeren of AI-gebruik/scraping niet toestaan (controle 28-12-2026).
// Hun links blijven staan; hun tekst is geen feitenbron.
export const GEEN_TEKST = [
  "tweakers.net", "ad.nl", "fd.nl", "nrc.nl", "nu.nl", "parool.nl", "rtl.nl", "telegraaf.nl", "trouw.nl", "volkskrant.nl",
  "haarlemsdagblad.nl", "ijmuidercourant.nl", "indebuurt.nl", "autovisie.nl", "autoweek.nl", "bnr.nl", "linda.nl",
];

export function hostVan(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/\.$/, ""); } catch { return ""; }
}
export const opDomein = (host: string, domein: string) => host === domein || host.endsWith("." + domein);

export function bekendeBlokkade(url: string): boolean {
  const h = hostVan(url || "");
  return !!h && GEEN_TEKST.some((d) => opDomein(h, d));
}

const PRIMAIR = [
  "rijksoverheid.nl", "government.nl", "overheid.nl", "officielebekendmakingen.nl", "politie.nl", "rechtspraak.nl", "cbs.nl", "knmi.nl",
  "ncsc.nl", "cisa.gov", "om.nl", "dnb.nl", "acm.nl", "rivm.nl", "eerstekamer.nl", "tweedekamer.nl",
  "haarlem.nl", "heemstede.nl", "haarlemmermeer.nl", "zandvoort.nl", "bloemendaal.nl", "velsen.nl", "beverwijk.nl", "heemskerk.nl", "uitgeest.nl",
  "amsterdam.nl", "rotterdam.nl", "denhaag.nl", "utrecht.nl", "noord-holland.nl",
  "vrk.nl", "vrzw.nl", "vrr.nl", "vrhm.nl", "vru.nl", "vrbn.nl", "vrzl.nl", "vggm.nl", "vrfr.nl", "vrdrenthe.nl", "vrgt.nl",
  "openai.com", "anthropic.com", "blog.google", "deepmind.google",
];

export function isPrimair(url: string): boolean {
  try {
    const u = new URL(url), h = u.hostname.toLowerCase().replace(/\.$/, "");
    if (PRIMAIR.some((d) => opDomein(h, d))) return true;
    if (/(^|[.-])(veiligheidsregio|veiligheids-regio|brandweer|gemeente)[a-z-]*\./.test(h + ".") || h.endsWith(".gov")) return true;
    return /\/(persberichten?|persbericht|press-releases?|pressreleases?|nieuwsberichten-pers)(\/|$)/i.test(u.pathname);
  } catch { return false; }
}

export function uitgeverNaam(b: { site?: string; href?: string } | undefined): string {
  return (typeof b?.site === "string" && b.site.trim()) || hostVan(b?.href || "").replace(/^www\./, "") || "de uitgever";
}

/** Neutrale verwijzing: geen tekst of beeld van de geblokkeerde uitgever. */
export function neutraleInhoud(b: { site?: string; href?: string } | undefined) {
  const naam = uitgeverNaam(b);
  return { kop: `Nieuwsbericht van ${naam}`, ai: `Lees bij ${naam}`, samenvatting: "", punten: [] as string[], alleenLink: true as const, broncontrole: 1 as const };
}

export function maakAlleenLink<T>(item: T): T {
  const i: any = item;
  const bronnen = Array.isArray(i?.bronnen) ? i.bronnen.filter((b: any) => b && typeof b === "object") : [];
  const eerste = bronnen.find((b: any) => bekendeBlokkade(b.href)) || bronnen[0];
  const uit: any = { ...i, ...neutraleInhoud(eerste), bronnen: bronnen.map((b: any) => ({ site: b.site, href: b.href, ...(bekendeBlokkade(b.href) || b.alleenLink ? { alleenLink: true } : {}) })) };
  for (const k of ["meer", "beelden", "beeld", "dagDelen", "feitContext", "video", "videos"]) delete uit[k];
  return uit as T;
}

/** Pas later ontdekte blokkades ook toe op statische routinekaarten. */
export function trekBronnenIn<T>(data: T, links: string[]): T {
  const d: any = data;
  if (!d || !Array.isArray(d.items) || !links.length) return data;
  const geblokkeerd = new Set(links);
  let veranderd = false;
  const items = d.items.map((i: any) => {
    if (!i || i.alleenLink || !Array.isArray(i.bronnen)) return i;
    const nieuw = i.bronnen.filter((b: any) => b && typeof b.href === "string" && !b.alleenLink && geblokkeerd.has(normLink(b.href)));
    if (!nieuw.length) return i;
    veranderd = true;
    const geraakt = !Array.isArray(i.feiten) || i.feiten.some((l: string) => geblokkeerd.has(l));
    const bronnen = i.bronnen.map((b: any) => nieuw.includes(b) ? { site: b.site, href: b.href, alleenLink: true } : b);
    if (geraakt) return maakAlleenLink({ ...i, bronnen: [...bronnen.filter((b: any) => b?.alleenLink), ...bronnen.filter((b: any) => !b?.alleenLink)] });
    return { ...i, broncontrole: 1, bronnen };
  });
  if (!veranderd) return data;
  const veilig = items.filter((i: any) => i && !i.alleenLink && !i.ruw && typeof i.ai === "string" && i.ai);
  return { ...d, items, dag_samenvatting: veilig.slice(0, 3).map((i: any) => i.ai).join(" "), tab_samenvatting: {} };
}

/** Oude opgeslagen kaarten zonder broncontrole niet meer met mogelijk niet-toegestane tekst serveren. */
export function beveiligItem<T>(item: T): T {
  const i: any = item;
  if (!i || typeof i !== "object" || !Array.isArray(i.bronnen)) return item;
  if (i.alleenLink) {
    const b = i.bronnen.find((x: any) => x?.alleenLink) || i.bronnen[0];
    const n = neutraleInhoud(b);
    if (i.kop === n.kop && i.ai === n.ai && !i.samenvatting && (!i.punten || !i.punten.length) && !i.meer && !i.beelden && !i.beeld && !i.dagDelen && !i.feitContext && !i.bronnen.some((x: any) => x && ("ft" in x || "fd" in x))) return item;
    return maakAlleenLink(item);
  }
  const geblokkeerd = i.bronnen.some((b: any) => b && (b.alleenLink || bekendeBlokkade(b.href)));
  if (!geblokkeerd) return item;
  if (i.broncontrole === 1) {
    const vuil = i.bronnen.some((b: any) => b && (b.alleenLink || bekendeBlokkade(b.href)) && ("ft" in b || "fd" in b || !b.alleenLink));
    if (!vuil) return item;
    return { ...i, bronnen: i.bronnen.map((b: any) => b && (b.alleenLink || bekendeBlokkade(b.href)) ? { site: b.site, href: b.href, alleenLink: true } : b) };
  }
  return maakAlleenLink(item);
}

export function beveiligData<T>(data: T): T {
  const d: any = data;
  if (!d || typeof d !== "object") return data;
  let uit = d;
  const lijst = (l: any) => {
    if (!Array.isArray(l)) return l;
    const n = l.map(beveiligItem);
    return n.some((v, k) => v !== l[k]) ? n : l;
  };
  const items = lijst(d.items);
  if (items !== d.items) uit = { ...uit, items };
  if (d.hoofdselectie && Array.isArray(d.hoofdselectie.items)) {
    const h = lijst(d.hoofdselectie.items);
    if (h !== d.hoofdselectie.items) uit = { ...uit, hoofdselectie: { ...d.hoofdselectie, items: h } };
  }
  // Oude dag- en rubriekoverzichten kunnen feiten uit dezelfde oude kaarten bevatten.
  if (uit !== d && d.broncontrole !== 1) {
    const veilig = (Array.isArray(items) ? items : []).filter((i: any) => i && !i.alleenLink && !i.ruw && typeof i.ai === "string" && i.ai);
    uit = { ...uit, dag_samenvatting: veilig.slice(0, 3).map((i: any) => i.ai).join(" "), tab_samenvatting: {}, broncontrole: 1 };
  }
  return uit as T;
}
