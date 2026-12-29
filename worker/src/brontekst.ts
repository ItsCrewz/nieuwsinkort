// Artikeltekst als AI-invoer (#1604): vaste vingerafdruk, herkomstmerk, opslaggrens en tellers.
import { normLink } from "../../src/linknorm";
import { openBron } from "../../src/open-bronnen";
import { invoerBijKop } from "../../src/puntenrelevantie";
import { primairVan } from "../../src/primaire-bronnen";
import { ART_KERN, ART_MAX, begrensAlineas, kortBronTekstAf } from "./artikel";
import type { Cand } from "./cluster";
import type { Res } from "./ophalen";
import type { RunCtx } from "./run-ctx";
import type { State } from "./state";
import { bronTekstKern, tekstHash, type BronBewijs } from "./verificatie";

export const INVOER_RUIM = 2000;
export const ART_OPSLAG_MAX = 1e6;

/** Deel van de opgeslagen tekst dat telt als bronversie: de oude grens, zodat meer bewaren geen hersamenvatting geeft. */
export function artKern(href: string, al: string[]): string[] {
  // Wat al binnen de oude grens past blijft letterlijk gelijk (ook "…" en de Jina-lijstmarkering).
  const past = al.reduce((n, p) => n + p.length, 0) <= ART_KERN + (al.length === 1 ? 1 : 0);
  if (past || openBron(href) || primairVan(href) || al[al.length - 1]?.startsWith("[lijst ingekort")) return al;
  return begrensAlineas(al, ART_KERN);
}

/** Vingerafdruk van een opgeslagen artikeltekst; alle plekken die bronVersie.art zetten of vergelijken gebruiken deze. */
export function artVersie(href: string, al: string[]): string {
  return bronTekstKern(artKern(href, al.filter((x) => typeof x === "string" && x.trim())).join(" "));
}

export function opgeslagenArtVersie(st: State, l: string, href: string): string {
  const kern = openBron(href) || primairVan(href) ? undefined : st.artKernen?.[l];
  return kern ?? artVersie(href, st.art?.[l] || []);
}

export function wisUitleg(c: RunCtx, bronnen: { href: string }[]): void {
  for (const b of bronnen) delete c.st.diep?.[normLink(b.href)];
}

export function markeerUitlegbron(c: RunCtx, l: string): void {
  (c.uitlegGewijzigdeArtikels ||= new Set()).add(l);
  delete c.st.diep?.[l];
}

/** -1 = beperking vastgesteld, 0 = onbekend, 1 = rechtstreeks als vrij gecontroleerd. */
export function trekArtVrijIn(c: RunCtx, l: string, r: Res, jina = false): boolean {
  const { st } = c;
  // Een fout van de Reader zegt alleen bij HTTP 410 dat het artikel is ingetrokken.
  if (jina && r.status !== 410) return false;
  const id = tekstHash(l);
  const sommen = () => Object.values(st.sums || {});
  const wasVrij = () => st.artVrij?.[l] === 1 || sommen().some((s) => s.bronBewijs?.vrij?.includes(id));
  if (r.status !== 404 && r.status !== 410 && r.vrij !== false && !r.geblokkeerd && !(r.status === 403 && wasVrij())) return false;
  (st.artVrij ||= {})[l] = -1;
  (st.art ||= {})[l] = [];
  delete st.artKernen?.[l];
  c.artVooraf?.delete(l);
  markeerUitlegbron(c, l);
  if (st.artJ) delete st.artJ[l];
  for (const s of sommen()) {
    if (s.bronBewijs?.artikel.includes(id)) {
      s.bronBewijs.ingetrokken = true;
      wisUitleg(c, s.bronBewijs.bronnen);
    }
  }
  return true;
}

export function merkArt(c: RunCtx, l: string, r: Res, jina = false): void {
  const { st } = c;
  if (!jina || st.artVrij?.[l] !== -1) (st.artVrij ||= {})[l] = !jina && r.ok && r.vrij === true ? 1 : 0;
  const al = st.art?.[l];
  if (al?.length && !openBron(r.url) && !primairVan(r.url)) (st.artKernen ||= {})[l] = artVersie(r.url, al);
  else delete st.artKernen?.[l];
  if (!r.ok) return;
  const id = tekstHash(l);
  for (const { bronBewijs: bewijs } of Object.values(st.sums || {})) {
    if (!bewijs?.artikel.includes(id)) continue;
    if (bewijs.delen?.some((d) => d.id === id && d.soort.startsWith("artikel") && anderDeel(d, undefined, al))) {
      bewijs.ingetrokken = true;
      markeerUitlegbron(c, l);
      wisUitleg(c, bewijs.bronnen);
      const gewijzigd = (bewijs.gewijzigdArt ||= []);
      if (!gewijzigd.includes(id)) gewijzigd.push(id);
    }
  }
}

/** De oude extractie levert nog dezelfde tekst op: schuif de bestaande vingerafdrukken mee. */
export function verschuifVersie(st: State, l: string, van: string, naar: string): void {
  const id = tekstHash(l);
  for (const v of [...Object.values(st.sums || {}).map((s) => s.bronVersie), ...Object.values(st.routineBron || {}).map((r) => r.bronVersie), ...Object.values(st.somAfgekeurdBron || {})]) {
    if (v?.art[id] === van) v.art[id] = naar;
  }
}

/** state.art blijft ruim onder de DO-grens: boven het plafond gaan de langste teksten terug naar de oude grens. */
export function begrensArtOpslag(st: State, max = ART_OPSLAG_MAX): void {
  const lengtes = Object.entries(st.art || {}).map(([l, al]) => [l, al.join(" ").length] as const);
  let totaal = lengtes.reduce((n, [, x]) => n + x, 0);
  for (const [l, lengte] of lengtes.sort((a, b) => b[1] - a[1])) {
    if (totaal <= max || lengte <= ART_KERN) break;
    // veel grotere teksten komen niet van de ruimere extractie: die vangt schrijfState af
    if (lengte > 2 * ART_MAX) continue;
    // open en primaire bronnen hebben hun eigen grens; l is een genormaliseerde link zonder protocol
    if (openBron(`https://${l}`) || primairVan(`https://${l}`)) continue;
    (st.artKernen ||= {})[l] ??= artVersie(`https://${l}`, st.art![l]);
    st.art![l] = begrensAlineas(st.art![l], ART_KERN);
    totaal -= lengte - st.art![l].join(" ").length;
  }
}

export type BronDeel = {
  id: string;
  soort: "titel" | "rss" | "lang" | "artikelZinnen" | "artikelAlineas" | "artikelPlat";
  grens: number;
  hash: string;
};

export function tekstVoorDeel(soort: BronDeel["soort"], grens: number, b?: Cand, al: string[] = []): string {
  switch (soort) {
    case "titel": return b?.t || "";
    case "rss": return invoerBijKop(b?.s || "", b?.href || "").trim().slice(0, grens);
    case "lang": return kapZinnen(b?.lang?.split("\n") || [], grens);
    case "artikelZinnen": return kapZinnen(al, grens);
    case "artikelAlineas": return kortBronTekstAf(al, grens);
    case "artikelPlat": return kortBronTekstAf(al.length ? [al.join(" ")] : [], grens);
  }
}

function anderDeel(d: BronDeel, b?: Cand, al?: string[]): boolean {
  const tekst = tekstVoorDeel(d.soort, d.grens, b, al);
  const kern = bronTekstKern(tekst);
  if (d.hash === kern) return false;
  // Zet eerder opgeslagen letterlijke hashes om zodra dezelfde invoer weer beschikbaar is.
  if (d.hash.startsWith("v2|") || d.hash !== tekstHash(tekst)) return true;
  d.hash = kern;
  return false;
}

/** Een aanwezige feed-entry is ook bewijs als de eerder gebruikte lange tekst ontbreekt. */
export function vergelijkFeedBewijs(bewijs: BronBewijs, feeds: Map<string, Cand>): void {
  if (bewijs.delen?.some((d) => {
    const b = feeds.get(d.id);
    return b && !d.soort.startsWith("artikel") && anderDeel(d, b);
  })) bewijs.ingetrokken = true;
}

/** Kap op zinsgrens. */
export function kapZinnen(alineas: string[], max: number): string {
  return max > 0 ? kortBronTekstAf(alineas.flatMap((p) => p.split(/\n|(?<=[^\d\s][.!?]["”’)]?)\s+(?=[\p{Lu}"“‘])/u)).filter(Boolean), max) : "";
}

export type InvoerTellers = { feed: Set<string>; vooraf: number; voorafTekst: number; leeg: Record<string, number> };
export const nieuweTellers = (): InvoerTellers => ({ feed: new Set(), vooraf: 0, voorafTekst: 0, leeg: {} });

/** Per host en uitkomst tellen waar een ophaalpoging geen bruikbare tekst gaf. */
export function telLeeg(t: InvoerTellers, r: Res): void {
  if (Array.isArray(r.json) && r.json.join(" ").length >= 300) return;
  let host = "onbekend";
  try { host = new URL(r.url).hostname.replace(/^www\./, ""); } catch { /* geen geldige URL */ }
  const k = `${host} ${r.ok ? "leeg" : r.status || "fout"}`;
  t.leeg[k] = (t.leeg[k] || 0) + 1;
}
