import { officieleUrl, officieelToegelaten } from "./aparte-kaart";
// Bronnenfilter: welke bronnen je wilt zien. Opgeslagen in localStorage, puur client-side.
// Een bericht verdwijnt pas als AL zijn bronnen uit staan; anders tonen we alleen de bronnen die aan staan.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { artikelId } from "./artikelid";
import type { Bron, Data, Item, Video } from "./types";

export type GroupId = "nl" | "tech" | "haarlem" | "showbizz" | "politiek" | "voetbal" | "f1" | "auto" | "filmpjes";
export type CatSource = { id: string; naam: string; alias?: string[]; hosts?: string[]; info?: string };
export type Catalog = { gegenereerd?: string; groepen: { id: GroupId; label: string; bronnen: CatSource[] }[] };
export type SourceRow = CatSource & {
  key: string;
  /** aantal verhalen in het overzicht (data.items/filmpjes) dat deze bron noemt */
  count: number;
  fromData: boolean;
  /** door de pipeline geteld uit de feed zelf; undefined = geen bronstats in data.json */
  stat?: import("./types").BronStat;
};
/** Alleen een eindig getal ≥ 0 is een echte telling (0 blijft 0); NaN, tekst of negatief is onbekend. */
export function telling(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

export type SourceGroup = { id: GroupId; label: string; sources: SourceRow[]; total: number; published: number | null; /** minstens één bron zonder bekende telling of deels mislukt: published is een ondergrens */ onvolledig: boolean };

export const GROUP_ORDER: { id: GroupId; label: string }[] = [
  { id: "nl", label: "Nederland" },
  { id: "politiek", label: "Politiek" },
  { id: "voetbal", label: "Voetbal" },
  { id: "f1", label: "Formule 1" },
  { id: "auto", label: "Auto" },
  { id: "tech", label: "Tech & AI" },
  { id: "haarlem", label: "Haarlem" },
  { id: "showbizz", label: "Showbizz" },
  { id: "filmpjes", label: "Filmpjes" },
];
const FILTER_KEY = "nieuwsinkort-bronnen-uit";
// Oude opgeslagen keuzes en catalogi kunnen de verwijderde bron nog bevatten.
const oudePolitieBron = (s: unknown): boolean => /^politie(?:rss(?:haarlem|heemstede|bloemendaal|zandvoort|velsen)|haarlem(?:x)?|nl)?$/.test(
  typeof s === "string" ? s.toLowerCase().replace(/[^a-z0-9]/g, "") : ""
);
// Buitenland en Sport zijn rubrieken, maar geen bronnengroepen: die bronnen staan onder "nl".
const groepVan = (it: Item): GroupId => (it.cat === "buitenland" || it.cat === "sport" ? "nl" : it.cat);

// Gelijk aan norm() in scripts/build-bronnen.mjs
export const norm = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/^de\s+/, "")
    .replace(/[^a-z0-9]+/g, "");

function hostOf(href: string) {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Na een fout hooguit drie nieuwe pogingen (met uitstel), of eerder zodra de verbinding terug is; daarna niet meer.
export const CATALOG_RETRY_MS = [3000, 10000, 30000];

export type CatalogStatus = "laden" | "fout" | "klaar";

/** `status` scheidt laden en fout van een echt lege lijst; `opnieuw` start (op klik) een nieuwe begrensde reeks pogingen. */
export function useCatalog() {
  const [staat, setStaat] = useState<{ cat: Catalog | null; status: CatalogStatus }>({ cat: null, status: "laden" });
  const opnieuwRef = useRef<() => void>(() => {});
  useEffect(() => {
    let weg = false;
    let klaar = false;
    let poging = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let bezig = false;
    let gestart = 0;
    const ctrl = new AbortController();
    const leeg: Catalog = { groepen: [] };
    const laad = () => {
      if (weg || klaar || bezig) return;
      // eerste poging + de retries; ook online-events tellen mee
      if (gestart > CATALOG_RETRY_MS.length) return void window.removeEventListener("online", laad);
      gestart++;
      bezig = true;
      clearTimeout(timer);
      fetch("/bronnen.json", { cache: "no-cache", signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http"))))
        .then((c: Catalog) => {
          if (!(c && Array.isArray(c.groepen))) throw new Error("vorm");
          bezig = false;
          // geladen: niet opnieuw proberen
          klaar = true;
          window.removeEventListener("online", laad);
          if (!weg) setStaat({ cat: c, status: "klaar" });
        })
        .catch(() => {
          bezig = false;
          if (weg || klaar) return;
          // eerder geladen gegevens blijven staan; anders leeg tot het lukt
          setStaat((v) => ({ cat: v.cat ?? leeg, status: "fout" }));
          if (poging < CATALOG_RETRY_MS.length) timer = setTimeout(laad, CATALOG_RETRY_MS[poging++]);
          else window.removeEventListener("online", laad);
        });
    };
    opnieuwRef.current = () => {
      // alleen na een fout en niet tijdens een lopend verzoek; elke extra reeks vraagt een klik
      if (weg || klaar || bezig) return;
      clearTimeout(timer);
      poging = 0;
      gestart = 0;
      setStaat((v) => ({ ...v, status: "laden" }));
      window.addEventListener("online", laad);
      laad();
    };
    window.addEventListener("online", laad);
    laad();
    return () => {
      weg = true;
      ctrl.abort();
      clearTimeout(timer);
      window.removeEventListener("online", laad);
    };
  }, []);
  const opnieuw = useCallback(() => opnieuwRef.current(), []);
  return { cat: staat.cat, status: staat.status, opnieuw };
}

type Index = Map<GroupId, { byName: Map<string, string>; byHost: Map<string, string>; rows: Map<string, SourceRow> }>;

/** Catalogus + namen uit data.json samenvoegen tot groepen met tellingen. */
export function buildSources(catalog: Catalog | null, data: Data | null): { groups: SourceGroup[]; index: Index } {
  const index: Index = new Map();
  for (const g of GROUP_ORDER) index.set(g.id, { byName: new Map(), byHost: new Map(), rows: new Map() });
  for (const g of catalog?.groepen ?? []) {
    const ix = index.get(g.id);
    if (!ix) continue;
    for (const s of g.bronnen ?? []) {
      if (oudePolitieBron(s.id) || oudePolitieBron(s.naam)) continue;
      const row: SourceRow = { ...s, key: `${g.id}|${s.id}`, count: 0, fromData: false };
      ix.rows.set(s.id, row);
      ix.byName.set(s.id, s.id);
      ix.byName.set(norm(s.naam), s.id);
      for (const a of s.alias ?? []) if (!ix.byName.has(a)) ix.byName.set(a, s.id);
      for (const h of s.hosts ?? []) if (!ix.byHost.has(h)) ix.byHost.set(h, s.id);
    }
  }
  const add = (gid: GroupId, site: string, href: string) => {
    if (oudePolitieBron(site) || oudePolitieBron(norm(hostOf(href)).replace(/^(?:rss|www)/, ""))) return;
    const ix = index.get(gid)!;
    const id = resolveIn(ix, site, href);
    let row = ix.rows.get(id);
    if (!row) {
      row = { id, naam: site || hostOf(href) || "Onbekend", key: `${gid}|${id}`, count: 0, fromData: true };
      ix.rows.set(id, row);
      ix.byName.set(id, id);
    }
    row.count++;
  };
  for (const it of data?.items ?? []) {
    if (!index.has(groepVan(it))) continue;
    // per bericht één keer tellen per bron
    const seen = new Set<string>();
    for (const b of it.bronnen ?? []) {
      const id = resolveIn(index.get(groepVan(it))!, b.site, b.href);
      if (seen.has(id)) continue;
      seen.add(id);
      add(groepVan(it), b.site, b.href);
    }
  }
  for (const v of data?.filmpjes ?? []) add("filmpjes", v.bron, v.href);
  const stats = data?.bronstats;
  if (stats) for (const ix of index.values()) for (const row of ix.rows.values()) if (stats[row.key]) row.stat = stats[row.key];
  const pub = (s: SourceRow) => telling(s.stat?.vandaag) ?? -1;
  const groups: SourceGroup[] = GROUP_ORDER.map((g) => {
    const sources = [...index.get(g.id)!.rows.values()].sort(
      (a, b) => b.count - a.count || pub(b) - pub(a) || a.naam.localeCompare(b.naam, "nl", { sensitivity: "base" })
    );
    return {
      ...g,
      sources,
      total: sources.reduce((n, s) => n + s.count, 0),
      // Ontbrekende of mislukte tellingen zijn onbekend, geen nul: dan is het totaal een ondergrens.
      published: stats && sources.some((s) => telling(s.stat?.vandaag) != null) ? sources.reduce((n, s) => n + (telling(s.stat?.vandaag) ?? 0), 0) : null,
      onvolledig: !!stats && sources.some((s) => telling(s.stat?.vandaag) == null || s.stat?.fout || s.stat?.storing),
    };
  }).filter((g) => g.sources.length > 0);
  return { groups, index };
}

function resolveIn(ix: { byName: Map<string, string>; byHost: Map<string, string> }, site: string, href: string) {
  const n = norm(site);
  const byName = n ? ix.byName.get(n) : undefined;
  if (byName) return byName;
  // "X (@NHNieuws)" -> NH Nieuws: probeer de handle als naam
  const xh = /^x\s*\(@([a-z0-9_]+)\)$/i.exec(String(site || "").trim());
  const byHandle = xh ? ix.byName.get(norm(xh[1])) : undefined;
  if (byHandle) return byHandle;
  const h = hostOf(href);
  // Een catalogushost mag een subdomein omvatten, maar geen gedeeld landsuffix.
  const kandidaten = [...ix.byHost.keys()].filter((host) =>
    !/^(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(host) && (h === host || h.endsWith(`.${host}`))
  ).sort((a, b) => b.length - a.length);
  const catalogusHost = kandidaten[0];
  const byHost = catalogusHost ? ix.byHost.get(catalogusHost) : undefined;
  // Partijstandpunten horen bij de bron Tweede Kamer.
  if (byHost && (!n || officieleUrl(href))) return byHost;
  // Onbekende naam: alleen naar host terugvallen als de naam op die host lijkt (bijv. "NOS" ~ nos.nl)
  if (byHost && catalogusHost.replace(/\.[a-z]+$/, "").replace(/[^a-z0-9]/g, "") === n) return byHost;
  return n || h || "onbekend";
}

export function sourceKey(index: Index, gid: GroupId, site: string, href: string) {
  const ix = index.get(gid);
  return `${gid}|${ix ? resolveIn(ix, site, href) : norm(site)}`;
}

// Sleutel van één bronvermelding van een bericht, voor de bronkeuze in het zoeken (#1364).
export const itemBronSleutel = (index: Index, it: Item, b: Bron) => sourceKey(index, groepVan(it), b.site, b.href);

export function filterArtikelBronnen(it: Item, index: Index, off: Set<string>): Item | null {
  if (!officieelToegelaten(it)) return null;
  const bronnen = it.bronnen ?? [];
  if (!bronnen.length || !index.has(groepVan(it))) return it;
  const active = actieveBronnen(it, index, off);
  if (!active.length) return null;
  return active.length === bronnen.length ? it : { ...it, id: artikelId(it), bronnen: active };
}

export function readOff(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FILTER_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && !x.startsWith("dumpert|") && !oudePolitieBron(x.includes("|") ? x.slice(x.indexOf("|") + 1) : x)) : []);
  } catch {
    return new Set();
  }
}

export function useSourceFilter() {
  const [off, setOff] = useState<Set<string>>(readOff);
  const persist = (s: Set<string>) => {
    try {
      if (s.size) localStorage.setItem(FILTER_KEY, JSON.stringify([...s]));
      else localStorage.removeItem(FILTER_KEY);
    } catch {
      /* negeer */
    }
  };
  const setMany = useCallback((keys: string[], on: boolean) => {
    setOff((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.delete(k);
        else next.add(k);
      }
      persist(next);
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    setOff(new Set());
    persist(new Set());
  }, []);
  // andere tabbladen bijhouden
  useEffect(() => {
    // key === null: localStorage.clear() in een ander tabblad
    const on = (e: StorageEvent) => (e.key === FILTER_KEY || e.key === null) && setOff(readOff());
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  return { off, setMany, reset };
}

export function actieveBronnen(item: Item, index: Index, off: Set<string>): Bron[] {
  return (item.bronnen ?? []).filter((b) => !off.has(sourceKey(index, groepVan(item), b.site, b.href)));
}

/** Data met de filter toegepast. Berichten zonder bronnen blijven altijd zichtbaar. */
export function useFiltered(data: Data | null, index: Index, off: Set<string>) {
  return useMemo(() => {
    if (!data) return null;
    if (off.size === 0) return { data, hidden: 0 };
    let hidden = 0;
    const items: Item[] = [];
    for (const it of data.items) {
      const actief = filterArtikelBronnen(it, index, off);
      if (actief) items.push(actief);
      else hidden++;
    }
    const vid = (list: Video[], gid: GroupId) =>
      list.filter((v) => {
        const keep = !off.has(sourceKey(index, gid, v.bron || "", v.href));
        if (!keep) hidden++;
        return keep;
      });
    return { data: { ...data, items, filmpjes: vid(data.filmpjes, "filmpjes") }, hidden };
  }, [data, index, off]);
}

/** Keuzes die tijdens een catalogusstoring onder een naamsleutel zijn opgeslagen, na herstel naar de catalogussleutel vertalen. */
export function migreerBronKeuzes(off: Set<string>, data: Data | null, catalog: Catalog | null): { uit: string[]; weg: string[] } {
  const uit: string[] = [];
  const weg: string[] = [];
  if (!data || !catalog || off.size === 0) return { uit, weg };
  const oud = buildSources(null, data).index;
  const nieuw = buildSources(catalog, data).index;
  const paren = new Map<string, string>();
  const noteer = (gid: GroupId, site: string, href: string) => {
    const o = sourceKey(oud, gid, site, href);
    const n = sourceKey(nieuw, gid, site, href);
    if (o !== n) paren.set(o, n);
  };
  for (const it of data.items ?? []) for (const b of it.bronnen ?? []) noteer(groepVan(it), b.site, b.href);
  for (const v of data.filmpjes ?? []) noteer("filmpjes", v.bron, v.href);
  const nieuweSleutels = new Set(paren.values());
  for (const [o, n] of paren) {
    if (!off.has(o)) continue;
    if (!off.has(n)) uit.push(n);
    // blijft staan als de oude sleutel zelf de catalogussleutel van een andere bron is
    if (!nieuweSleutels.has(o)) weg.push(o);
  }
  return { uit, weg };
}
