import { maakControleTerugval } from "./controle-terugval";
import { voorwaardeFout } from "./feitcontrole";
import { normLink } from "./linknorm";
import { overzichtGecontroleerd } from "./overzicht-merk";

const obj = (x: any) => !!x && typeof x === "object";
const lijst = (x: any): any[] => Array.isArray(x) ? x : [];
const onveilig = (i: any) => obj(i) && i.geverifieerd !== true && i.alleenLink !== true;

/** Oude gepubliceerde data zonder verificatiemarkering wordt een verwijzing naar de uitgever. */
export function veiligGepubliceerdItem<T>(item: T): T {
  if (!obj(item)) return item;
  const i = item as any;
  const bronnen = lijst(i.bronnen).filter(obj);
  const vervuildeLink = i.alleenLink === true && (typeof i.ai !== "string" || !i.ai.startsWith("Lees bij ") ||
    !!i.samenvatting || !!i.meer || lijst(i.punten).length > 0 || lijst(i.aanvulling).length > 0);
  // Alleen expliciet bronbewijs kan aantonen dat een voorwaarde in de gepubliceerde tekst ontbreekt.
  const bron = bronnen.flatMap((b) => [b.ft, b.fd]).filter((s) => typeof s === "string" && s.trim()).join("\n");
  if (!onveilig(i) && !vervuildeLink && (i.alleenLink || !bron || !voorwaardeFout(i, bron))) return item;
  const titel = bronnen.find((b: any) => typeof b.ft === "string" && b.ft.trim())?.ft;
  const uit: any = maakControleTerugval({ ...i, bronnen }, titel);
  delete uit.meer;
  delete uit.aanvulling;
  delete uit.bijgewerkt;
  delete uit.dagDelen;
  delete uit.geverifieerd;
  return uit;
}

export function mistOorspronkelijkeKop(d: any): boolean {
  return lijst(d?.items).some((i) => onveilig(i) && !lijst(i.bronnen).some((b) => typeof b?.ft === "string" && b.ft.trim()));
}

/** Herstel oorspronkelijke artikelkoppen uit andere opgeslagen data (KV "uur" bewaart ft). */
export function metOorspronkelijkeKoppen<T>(d: T, ...brondata: any[]): T {
  const data: any = d;
  if (!obj(data) || !mistOorspronkelijkeKop(data)) return d;
  const koppen = new Map<string, string>();
  for (const bron of [data, ...brondata]) {
    for (const i of lijst(bron?.items)) {
      const bronnen = lijst(i?.bronnen);
      bronnen.forEach((b, n) => {
        if (!obj(b) || typeof b.href !== "string") return;
        const ft = typeof b.ft === "string" && b.ft.trim() ? b.ft.trim()
          : n === 0 && i.alleenLink === true && typeof i.kop === "string" && i.kop.trim() && !i.kop.startsWith("Lees bij ") ? i.kop.trim() : "";
        if (ft && !koppen.has(normLink(b.href))) koppen.set(normLink(b.href), ft);
      });
    }
  }
  if (!koppen.size) return d;
  let gewijzigd = false;
  const items = data.items.map((i: any) => {
    if (!onveilig(i) || lijst(i.bronnen).some((b) => typeof b?.ft === "string" && b.ft.trim())) return i;
    const bronnen = lijst(i.bronnen);
    const n = bronnen.findIndex((b) => obj(b) && typeof b.href === "string" && koppen.has(normLink(b.href)));
    if (n < 0) return i;
    gewijzigd = true;
    return { ...i, bronnen: bronnen.map((b: any, k: number) => k === n ? { ...b, ft: koppen.get(normLink(b.href)) } : b) };
  });
  return gewijzigd ? { ...data, items } : d;
}

/** Dag- en taboverzichten zonder geldige controlmarkering worden niet gepubliceerd. */
export function veiligeOverzichten<T>(data: T): T {
  const d: any = data;
  if (!obj(d)) return data;
  let uit = d;
  if (d.dag_samenvatting != null && d.dag_samenvatting !== "" && !overzichtGecontroleerd(d.dag_samenvatting, d.dag_samenvatting_geverifieerd)) {
    uit = { ...uit, dag_samenvatting: "" };
    delete uit.dag_samenvatting_geverifieerd;
  }
  if (obj(d.tab_samenvatting) && !Array.isArray(d.tab_samenvatting)) {
    const entries = Object.entries(d.tab_samenvatting);
    const veilig = entries.filter(([, v]: [string, any]) => obj(v) && overzichtGecontroleerd(v.tekst, v.geverifieerd));
    if (veilig.length !== entries.length) uit = { ...uit, tab_samenvatting: Object.fromEntries(veilig) };
  } else if (d.tab_samenvatting != null) {
    uit = { ...uit };
    delete uit.tab_samenvatting;
  }
  return uit;
}

export function veiligePublicatie<T>(data0: T): T {
  const d: any = metOorspronkelijkeKoppen(data0);
  if (!obj(d)) return data0;
  let uit = d;
  const teruggevallen = new Set<string>();
  if (Array.isArray(d.items)) {
    const items = d.items.map(veiligGepubliceerdItem);
    for (const [n, i] of items.entries()) {
      if (i !== d.items[n] && i?.alleenLink && typeof i.id === "string" && i.id) teruggevallen.add(i.id);
    }
    if (items.some((x: any, n: number) => x !== d.items[n])) uit = { ...uit, items };
  }
  if (d.hoofdselectie) {
    const veilig = (i: any) => i?.geverifieerd === true && !i?.alleenLink && !teruggevallen.has(i.id) && veiligGepubliceerdItem(i) === i;
    if (Array.isArray(d.hoofdselectie)) {
      const h = d.hoofdselectie.filter(veilig);
      if (h.length !== d.hoofdselectie.length) uit = { ...uit, hoofdselectie: h };
    } else if (Array.isArray(d.hoofdselectie.items)) {
      const h = d.hoofdselectie.items.filter(veilig);
      if (h.length !== d.hoofdselectie.items.length) uit = { ...uit, hoofdselectie: { ...d.hoofdselectie, items: h } };
    }
  }
  return veiligeOverzichten(uit);
}
