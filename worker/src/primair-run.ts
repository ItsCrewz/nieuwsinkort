import type { RunCtx } from "./run-ctx";
import type { Cand, Cluster } from "./cluster";
import { normLink } from "../../src/linknorm";
import { alleenTekst, dagSleutel, gedeeldeUrl, primairVan } from "../../src/primaire-bronnen";
import { tekstHash } from "./verificatie";
import { haalArtikelBatches } from "./ophalen";
import { auteursrechtUitzondering, heeftNieuwswaarde, ONVOLLEDIG, volledigeOfficieleTekst, regelVoor, verdachtenNamen } from "./primair-regels";

/** Oude tekstcaches kunnen ingekorte officiële artikelen of enkel Kamermetadata bevatten. */
export function vervangIngekorteCaches(st: RunCtx["st"]) {
  if (st.officieleTekstVolledig) return;
  const links = new Set([...Object.keys(st.art || {}), ...Object.keys(st.links), ...Object.keys(st.sums)]
    .filter((l) => gedeeldeUrl("https://" + l)));
  if (!links.size && !Object.values(st.sums).some((som) => som.officieelGeverifieerd)) return;
  const ids = new Set([...links].map(tekstHash));
  const oudeSommen = new Set([...links].map((l) => st.links[l]).filter(Boolean));
  for (const [k, som] of Object.entries(st.sums)) {
    const versie = som.bronVersie;
    if (links.has(k) || som.officieelGeverifieerd ||
        (som.officieelGeverifieerd !== "" && oudeSommen.has(k)) ||
        (versie && [...Object.keys(versie.rss), ...Object.keys(versie.art)].some((id) => ids.has(id)))) delete st.sums[k];
  }
  for (const l of links) {
    delete st.art?.[l];
    delete st.artJ?.[l];
    delete st.artAt?.[l];
    if (!st.primairPoging?.[l]?.auteursrecht) delete st.primairPoging?.[l];
  }
  for (const [l, k] of Object.entries(st.links)) if (!st.sums[k] && (links.has(l) || oudeSommen.has(k))) delete st.links[l];
  for (const [hash, k] of Object.entries(st.hashes || {})) if (!st.sums[k] && (links.has(k) || oudeSommen.has(k))) delete st.hashes![hash];
  for (const [k, versie] of Object.entries(st.somAfgekeurdBron || {})) {
    if (!links.has(k) && ![...Object.keys(versie.rss), ...Object.keys(versie.art)].some((id) => ids.has(id))) continue;
    delete st.somAfgekeurdBron![k];
    delete st.somAfgekeurd?.[k];
  }
  st.officieleTekstVolledig = true;
}

export type PrimairCand = Cand & { volledig?: string[]; feed?: string };

/** De officiële bron achter nieuws in een gemengd cluster; een partijstandpunt telt niet (#1615). */
export function officieelLid(k: Cluster): PrimairCand | undefined {
  if (primairVan(k.c[0]?.href)) return undefined;
  return k.c.find((b) => gedeeldeUrl(b.href) && !primairVan(b.href)!.partij);
}

export function bruikbaarOfficieel(c: RunCtx, b: PrimairCand): boolean {
  const link = normLink(b.href);
  const artikel = c.st.art?.[link] || [];
  return !c.st.primairPoging?.[link]?.auteursrecht && volledigeOfficieleTekst(artikel) &&
    !auteursrechtUitzondering([b.t, b.s, ...(b.volledig || []), ...artikel].join(" "));
}

export function verwijderOnbruikbaarOfficieel(c: RunCtx) {
  c.clusters = c.clusters.filter((k) => {
    const b = k.c[0];
    return !b || (!c.st.primairPoging?.[normLink(b.href)]?.auteursrecht && (!gedeeldeUrl(b.href) || bruikbaarOfficieel(c, b)));
  });
  for (const k of c.clusters) {
    const off = officieelLid(k);
    if (off && !bruikbaarOfficieel(c, off)) k.c = k.c.filter((b) => b !== off);
  }
}

/** Trek bij een expliciete weigering alleen tekst in die op dit stuk rust. */
export function trekOfficieelIn(c: RunCtx, url: string) {
  if (!gedeeldeUrl(url)) return;
  const { st, now } = c, link = normLink(url), vingerafdruk = tekstHash(link);
  const pogingen = st.primairPoging ||= {};
  pogingen[link] = { at: now, n: (pogingen[link]?.n || 0) + 1, auteursrecht: true };
  delete st.art?.[link];
  delete st.artAt?.[link];
  delete st.artJ?.[link];
  c.artVooraf?.delete(link);
  const gebruiktStuk = (versie: { rss: Record<string, string>; art: Record<string, string> } | undefined) =>
    !!versie && (vingerafdruk in versie.rss || vingerafdruk in versie.art);
  for (const [id, som] of Object.entries(st.sums)) {
    if (id === link || som.officieelGeverifieerd === link || gebruiktStuk(som.bronVersie) ||
        (id === st.links[link] && !som.bronVersie)) delete st.sums[id];
  }
  for (const [bron, id] of Object.entries(st.links)) if (bron === link || !st.sums[id]) delete st.links[bron];
  for (const [hash, id] of Object.entries(st.hashes || {})) if (!st.sums[id]) delete st.hashes![hash];
  for (const [id, versie] of Object.entries(st.somAfgekeurdBron || {})) {
    if (!gebruiktStuk(versie)) continue;
    delete st.somAfgekeurdBron![id];
    delete st.somAfgekeurd?.[id];
  }
  for (const k of [...c.clusters, ...(c.routineClusters || []).map((r) => r.k)]) {
    if (k.c.some((b) => normLink(b.href) === link)) for (const b of k.c) delete st.diep?.[normLink(b.href)];
  }
}

export function gemengdeBron(c: RunCtx, k: Cluster, b: PrimairCand): string {
  return [...k.c.filter((x) => !primairVan(x.href)?.partij).flatMap((x) => [x.t || "", x.s || ""]), ...(b.volledig || []), ...(c.st.art?.[normLink(b.href)] || [])].join("\n");
}

/** Dagmaximum: alleen berichten met een goedgekeurde samenvatting tellen mee. */
export function dagLijst(c: RunCtx, bron: string): string[] {
  c.st.primairDag ||= {};
  return (c.st.primairDag[bron] ||= []);
}

export function registreerDag(c: RunCtx, k: Cluster) {
  const b = k.c[0];
  const p = b && primairVan(b.href);
  if (!p) return;
  const lijst = dagLijst(c, dagSleutel(p)), l = normLink(b.href);
  if (!lijst.includes(l)) lijst.push(l);
}

/** Beperk nieuwe kandidaten per bron tot de resterende plaatsen van vandaag. */
export function binnenDagmaximum(c: RunCtx, clusters: Cluster[]): Cluster[] {
  const gebruikt = new Map<string, number>();
  const gekozen = new Set<Cluster>();
  const volgorde = [...clusters].sort((a, b) => {
    const wa = /waarschuw|terugroep|code (?:rood|oranje)/i.test(a.c[0]?.t || "") ? 1 : 0;
    const wb = /waarschuw|terugroep|code (?:rood|oranje)/i.test(b.c[0]?.t || "") ? 1 : 0;
    return wb - wa || (b.c[0]?.d || 0) - (a.c[0]?.d || 0);
  });
  for (const k of volgorde) {
    const b = k.c[0], p = b && primairVan(b.href);
    if (!p) { gekozen.add(k); continue; }
    const id = dagSleutel(p), lijst = dagLijst(c, id);
    if (lijst.includes(normLink(b.href))) { gekozen.add(k); continue; }
    const n = gebruikt.get(id) || 0;
    if (lijst.length + n < p.dagMax) { gebruikt.set(id, n + 1); gekozen.add(k); }
  }
  return clusters.filter((k) => gekozen.has(k));
}

/** Haal volledige officiële artikelen direct op, vóór de AI. */
export async function haalPrimaireArtikelen(c: RunCtx) {
  const { st, env, since, now } = c;
  if (![...(c.clusters || []), ...(c.todo || [])].some((k) => k.c.some((b) => alleenTekst(b.href)))) return;
  st.art ||= {};
  const nodig: string[] = [];
  // Iets meer artikelen ophalen dan het dagmaximum, zodat afgevallen berichten vervangen kunnen worden.
  const perBron = new Map<string, number>();
  const kandidaten = [...new Set([...c.todo, ...c.clusters.filter((k) => gedeeldeUrl(k.c[0]?.href))])].filter((k) => primairVan(k.c[0]?.href)).sort((a, b) => {
    const wa = /waarschuw|terugroep|code (?:rood|oranje)/i.test(a.c[0].t || "") ? 1 : 0;
    const wb = /waarschuw|terugroep|code (?:rood|oranje)/i.test(b.c[0].t || "") ? 1 : 0;
    // Standpunten komen na gewone berichten.
    return Number(!!primairVan(a.c[0].href)!.partij) - Number(!!primairVan(b.c[0].href)!.partij) || wb - wa || b.c[0].d - a.c[0].d;
  });
  // Gemengde clusters: het officiële artikel is nodig voor de regels van die bron (geen dagmaximum).
  for (const k of c.clusters || c.todo) {
    const b = officieelLid(k);
    if (!b) continue;
    const l = normLink(b.href), poging = st.primairPoging?.[l];
    if (!st.art[l]?.length && !(poging && (poging.n >= 3 || now - poging.at < 30 * 60e3))) nodig.push(b.href);
  }
  for (const k of kandidaten) {
    const b = k.c[0] as PrimairCand, p = primairVan(b.href)!, l = normLink(b.href);
    if (st.art[l]?.length) continue;
    if (b.volledig?.length && b.volledig.join(" ").length >= 300 && p.id === "haarlem") {
      st.art[l] = b.volledig;
      continue;
    }
    const id = dagSleutel(p), lijst = dagLijst(c, id);
    const rest = p.dagMax - lijst.length;
    if (rest <= 0 && !lijst.includes(l)) continue;
    const n = perBron.get(id) || 0;
    if (n >= Math.max(1, rest) + 2) continue;
    const poging = st.primairPoging?.[l];
    if (poging && (poging.n >= 3 || now - poging.at < 30 * 60e3)) continue;
    perBron.set(id, n + 1);
    if (!nodig.includes(b.href)) nodig.push(b.href);
  }
  const urls = nodig.slice(0, 20);
  if (urls.length) {
    const { uit } = await haalArtikelBatches(env, "art", [urls.map((url) => ({ url, kind: "art" as const }))], since);
    for (const url of urls) {
      const l = normLink(url);
      const r = uit.find((x) => x?.url === url);
      if (r?.auteursrecht) {
        trekOfficieelIn(c, url);
        continue;
      }
      const al = r?.ok && Array.isArray(r.json) ? r.json.filter((x: unknown): x is string => typeof x === "string" && !!x.trim()) : [];
      if (al.length && (!gedeeldeUrl(url) || volledigeOfficieleTekst(al))) {
        if (gedeeldeUrl(url)) st.officieleTekstVolledig = true;
        st.art[l] = al;
        (st.artAt ||= {})[l] = now;
        if (st.primairPoging) delete st.primairPoging[l];
      } else {
        const oud = (st.primairPoging ||= {})[l];
        st.primairPoging[l] = { ...oud, at: now, n: (oud?.n || 0) + 1 };
      }
    }
  }
  // Artikelen die na het lezen geen nieuwswaarde hebben of apart auteursrecht dragen, vallen af.
  verwijderOnbruikbaarOfficieel(c);
  const weg = new Set<Cluster>();
  for (const k of c.clusters) {
    const b = k.c[0], p = b && primairVan(b.href);
    if (!p) continue;
    const al = st.art[normLink(b.href)] || [];
    if (al.length && !p.partij && (auteursrechtUitzondering(al.join(" ")) || !heeftNieuwswaarde(b.t, al.join(" ")))) weg.add(k);
  }
  if (weg.size) c.clusters = c.clusters.filter((k) => !weg.has(k));
  c.todo = binnenDagmaximum(c, c.todo.filter((k) => {
    if (weg.has(k) || st.primairPoging?.[normLink(k.c[0]?.href)]?.auteursrecht) return false;
    const b = k.c[0];
    if (!b || !regelVoor(b.href)) return true;
    const al = st.art![normLink(b.href)] || [];
    return al.length > 0 && !al.includes(ONVOLLEDIG);
  }));
}

export function bronVanCluster(c: RunCtx, k: Cluster): string {
  const b = k.c[0] as PrimairCand;
  return [b.t || "", b.s || "", ...(b.volledig || []), ...(c.st.art?.[normLink(b.href)] || [])].join("\n");
}

export function namenVanCluster(c: RunCtx, k: Cluster): string[] {
  const b = k.c[0];
  const r = b && regelVoor(b.href);
  if (!r?.straf) return [];
  return verdachtenNamen(bronVanCluster(c, k));
}
