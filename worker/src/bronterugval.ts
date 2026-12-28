import { bekendeBlokkade, isPrimair } from "../../src/brontoegang";
import { ams } from "../../src/tijd";
import type { Sum } from "./ai";
import { kortBronTekstAf } from "./artikel";
import { afstanden, normLink, sim, toks, type Cand, type Cluster } from "./cluster";
import { hash, type State } from "./state";
import { externeUrl } from "./url";
import { bruikbareInvoer } from "./weigering";

export function bronGeblokkeerd(st: State, url: string): boolean {
  return bekendeBlokkade(url) || !!st.bronGeblokkeerd?.[normLink(url)];
}

/** Alleen een geslaagde controle of een expliciet toegestane RSS-feed geldt als gecontroleerd. */
export function controleMislukt(r: { ok?: boolean; status?: number; geblokkeerd?: boolean; rssToegestaan?: boolean }): boolean {
  if (r.ok || r.geblokkeerd || r.rssToegestaan) return false;
  // Een bereikbaar antwoord dat geen HTML is (bijv. PDF): robots.txt stond toegang toe.
  if (typeof r.status === "number" && r.status >= 200 && r.status < 300) return false;
  return true;
}

export function markeerGeblokkeerd(st: State, url: string, reden: string) {
  const l = normLink(url);
  st.bronGeblokkeerd ||= {};
  if (!st.bronGeblokkeerd[l]) {
    // Geldt voor elke fase: dag- en rubriekoverzichten kunnen deze bron bevatten.
    st.overzichtIngetrokken = true;
    st.overzichtRevisie = Date.now() + "-" + l;
  }
  st.bronGeblokkeerd[l] = reden.slice(0, 100);
  if (st.art) st.art[l] = [];
}

/** Eenmalige overgang: oude artikelteksten kunnen via een leesdienst zijn verkregen. */
export function migreerBronnen(st: State) {
  st.bronGeblokkeerd ||= {};
  if (!st.broncontrole) {
    // Ook direct opgehaalde oude tekst en lege cache-entries zijn nog niet op toegangsrechten gecontroleerd.
    st.art = {};
    st.artJ = {};
    // Oude dagoverzichten kunnen op niet-toegestane bronnen berusten.
    st.overzichtIngetrokken = true;
    st.overzichtRevisie = Date.now() + "-migratie";
    delete st.kort;
    delete st.kortHash;
    delete st.kortAt;
    st.broncontrole = 1;
  }
  for (const l of Object.keys(st.art || {})) {
    if (st.bronGeblokkeerd[l] || bekendeBlokkade("https://" + l)) st.art![l] = [];
  }
}

const ALGEMEEN = new Set(["nieuws", "vandaag", "gisteren", "morgen", "jaar", "eerste", "laatste", "nieuwe", "nieuw", "gemeente", "haarlem", "nederland", "nederlandse", "politie", "kabinet", "minister", "mensen", "weer", "komt", "gaat", "zegt"]);
const kern = (s: Set<string>) => new Set([...s].filter((w) => w.length > 2 && !ALGEMEEN.has(w)));

/** Alleen lokaal zoeken naar hetzelfde nieuws; de titel van een geblokkeerde bron gaat nooit naar de AI. */
export function zoekScore(a: Cand, b: Cand): number {
  if (a.d && b.d && Math.abs(a.d - b.d) > 18 * 3600e3) return 0;
  const x = kern(toks(a.t || "")), y = kern(toks(b.t || ""));
  if (!x.size || !y.size) return 0;
  const t = sim(x, y);
  const da = afstanden(a.t || ""), db = afstanden(b.t || "");
  if (da?.length && db?.length && !da.some((d) => db.includes(d))) return 0;
  const klein = Math.min(x.size, y.size);
  if (t.n >= 2 && (t.j >= 0.3 || (t.n >= 3 && t.n / klein >= 0.6))) return 1 + t.j;
  // Primaire bronnen formuleren hun kop vaak anders: vergelijk dan met de toegestane beschrijving.
  if (isPrimair(b.href)) {
    const yb = kern(toks((b.t || "") + " " + (b.s || "").slice(0, 500)));
    const o = sim(x, yb);
    if (t.n >= 1 && o.n >= 3 && o.n / x.size >= 0.65) return 0.5 + o.j;
  }
  return 0;
}

export const heeftBlokkade = (st: State, k: Cluster) => k.c.some((b) => bronGeblokkeerd(st, b.href));

/** Zoek per geblokkeerd cluster hetzelfde nieuws in alle vandaag opgehaalde feeds. */
export function zoekAlternatieven(st: State, clusters: Cluster[], cands: Cand[] = []) {
  const pool = new Map<string, Cand>();
  for (const b of [...cands, ...clusters.flatMap((k) => k.c)]) if (b?.href && !pool.has(normLink(b.href))) pool.set(normLink(b.href), b);
  const beschikbaar = [...pool.values()].filter((b) => externeUrl(b.href) && !bronGeblokkeerd(st, b.href));
  // Omgekeerde index voorkomt dat elk geblokkeerd bericht met alle feeds vergeleken wordt.
  const index = new Map<string, Set<Cand>>();
  for (const b of beschikbaar) {
    const woorden = kern(toks((b.t || "") + (isPrimair(b.href) ? " " + (b.s || "").slice(0, 500) : "")));
    for (const w of woorden) { let s = index.get(w); if (!s) index.set(w, s = new Set()); s.add(b); }
  }
  for (const k of clusters) {
    k.alternatieven = [];
    if (!heeftBlokkade(st, k)) continue;
    const eigen = new Set(k.c.map((b) => normLink(b.href)));
    const scores = new Map<Cand, number>();
    for (const a of k.c) {
      if (!bronGeblokkeerd(st, a.href)) continue;
      const mogelijk = new Set<Cand>();
      for (const w of kern(toks(a.t || ""))) for (const b of index.get(w) || []) mogelijk.add(b);
      for (const b of mogelijk) {
        if (eigen.has(normLink(b.href))) continue;
        const score = zoekScore(a, b);
        if (score > 0) scores.set(b, Math.max(scores.get(b) || 0, score));
      }
    }
    k.alternatieven = [...scores.keys()].sort((a, b) => Number(isPrimair(b.href)) - Number(isPrimair(a.href)) || (scores.get(b)! - scores.get(a)!)).slice(0, 8);
  }
}

export function alleBronnen(k: Cluster): Cand[] {
  const gezien = new Set<string>();
  return [...k.c, ...(k.alternatieven || [])].filter((b) => {
    const l = normLink(b.href);
    if (gezien.has(l)) return false;
    gezien.add(l);
    return true;
  });
}

export function toegestaneBronnen(st: State, k: Cluster): Cand[] {
  return alleBronnen(k).filter((b) => !bronGeblokkeerd(st, b.href))
    .map((b, i) => ({ b, i }))
    .sort((a, b) => Number(isPrimair(b.b.href)) - Number(isPrimair(a.b.href)) || a.i - b.i)
    .map((x) => x.b);
}

export function tekstVan(st: State, b: Cand): string {
  if (bronGeblokkeerd(st, b.href)) return "";
  const art = (st.art?.[normLink(b.href)] || []).filter((x): x is string => typeof x === "string" && !!x.trim());
  const rss = (b.s || "").trim();
  if (art.length) {
    const tekst = kortBronTekstAf(art, 1500);
    return rss && !tekst.includes(rss) ? (tekst + " // " + rss).slice(0, 1500) : tekst;
  }
  return rss;
}

/** Primaire bronnen gaan voor; alleen als die geen bruikbare tekst hebben, andere toegestane bronnen. */
export function feitenBronnen(st: State, k: Cluster): Cand[] {
  const bruikbaar = toegestaneBronnen(st, k).filter((b) => bruikbareInvoer([{ t: b.t, s: tekstVan(st, b) }]));
  const primair = bruikbaar.filter((b) => isPrimair(b.href));
  return (primair.length ? primair : bruikbaar).slice(0, 3);
}

export function geldigeHerkomst(st: State, k: Cluster, s: (Sum & { at?: number }) | null | undefined): boolean {
  if (!s) return false;
  const herkomst = s.feiten;
  // Oude samenvattingen zonder herkomst kunnen via de titelhash uit een andere, geblokkeerde bron komen.
  if (!Array.isArray(herkomst) || !herkomst.length) return false;
  if (!heeftBlokkade(st, k)) {
    return herkomst.every((l) => !st.bronGeblokkeerd?.[l] && !bekendeBlokkade("https://" + l));
  }
  if (!Array.isArray(herkomst) || !herkomst.length) return false;
  const toegestaan = new Set(toegestaneBronnen(st, k).map((b) => normLink(b.href)));
  if (!herkomst.every((l) => toegestaan.has(l))) return false;
  // Een later gevonden primaire bron krijgt alsnog voorrang.
  const feiten = feitenBronnen(st, k);
  if (feiten.some((b) => isPrimair(b.href)) && !herkomst.some((l) => isPrimair("https://" + l))) return false;
  return true;
}

export type Uitkomst = "samenvatting" | "leesBij" | "wachtend";
export type BronMeting = Record<string, Record<string, Uitkomst>>;
export type DagMeting = { geblokkeerd: number; samenvatting: number; leesBij: number; wachtend: number; viaPrimair?: number };

/** Unieke geblokkeerde berichten per Amsterdamse dag; herhaalde runs tellen niet dubbel. */
export async function telBronnen(oud: BronMeting | undefined, now: number, huidig: { href: string; uitkomst: Uitkomst }[]): Promise<BronMeting> {
  const dag = ams(now).iso;
  const m: BronMeting = {};
  for (const [d, v] of Object.entries(oud || {})) {
    if (v && typeof v === "object" && Date.parse(dag) - Date.parse(d) < 7 * 86400e3) m[d] = { ...v };
  }
  const vandaag = m[dag] ||= {};
  for (const x of huidig) vandaag[await hash(normLink(x.href))] = x.uitkomst;
  return m;
}

export function meetOverzicht(m: BronMeting): { dagen: Record<string, DagMeting>; totaal: DagMeting } {
  const leeg = (): DagMeting => ({ geblokkeerd: 0, samenvatting: 0, leesBij: 0, wachtend: 0 });
  const dagen: Record<string, DagMeting> = {}, totaal = leeg();
  for (const d of Object.keys(m).sort()) {
    const t = dagen[d] = leeg();
    for (const u of Object.values(m[d])) {
      if (u !== "samenvatting" && u !== "leesBij" && u !== "wachtend") continue;
      t.geblokkeerd++; t[u]++;
      totaal.geblokkeerd++; totaal[u]++;
    }
  }
  return { dagen, totaal };
}
