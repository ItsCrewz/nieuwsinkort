import { registreer410 } from "./dagkaarten";
import type { RunCtx } from "./run-ctx";
import { sim, toks, type Cand, type Cluster } from "./cluster";
import { normLink } from "../../src/linknorm";
import { OPEN_INTERVAL_MS, openBron } from "../../src/open-bronnen";
import { vanVandaag } from "../../src/vandaag";
import { type Job } from "./ophalen";
import { OPEN_ONVOLLEDIG, OPEN_UITGESLOTEN, OPEN_WAARSCHUWING, PRORAIL_MAX_ARTIKELEN, openNieuwswaardig, prorailPublicatie } from "./open-regels";

export const OPEN_MAX_ARTIKELEN = 20;

export function openDag(c: RunCtx, id: string): string[] {
  c.st.openDag ||= {};
  return (c.st.openDag[id] ||= []);
}

export function registreerOpenDag(c: RunCtx, k: Cluster): boolean {
  const b = k.c[0], p = b && openBron(b.href);
  if (!p) return true;
  const lijst = openDag(c, p.id), l = normLink(b.href);
  if (lijst.includes(l)) return true;
  if (lijst.length >= p.dagMax) return false;
  lijst.push(l);
  return true;
}

const prioriteit = (a: Cluster, b: Cluster) => {
  const wa = OPEN_WAARSCHUWING.test(a.c[0]?.t || "") ? 1 : 0;
  const wb = OPEN_WAARSCHUWING.test(b.c[0]?.t || "") ? 1 : 0;
  return wb - wa || (b.c[0]?.d || 0) - (a.c[0]?.d || 0);
};

/** Beperk nieuwe kandidaten per bron tot de resterende plaatsen van vandaag. */
export function openBinnenDagmaximum(c: RunCtx, clusters: Cluster[]): Cluster[] {
  const gebruikt = new Map<string, number>();
  const gekozen = new Set<Cluster>();
  for (const k of [...clusters].sort(prioriteit)) {
    const b = k.c[0], p = b && openBron(b.href);
    if (!p) { gekozen.add(k); continue; }
    const lijst = openDag(c, p.id);
    if (lijst.includes(normLink(b.href))) { gekozen.add(k); continue; }
    const n = gebruikt.get(p.id) || 0;
    if (lijst.length + n < p.dagMax) { gebruikt.set(p.id, n + 1); gekozen.add(k); }
  }
  return clusters.filter((k) => gekozen.has(k));
}

const normTekst = (s: string) => (s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const officieel = (url: string) => {
  try { return /(^|\.)(rijksoverheid\.nl|government\.nl)$/.test(new URL(url).hostname.toLowerCase()); } catch { return false; }
};

export function openDubbel(a: Cand, b: Cand): boolean {
  const ta = normTekst(a.t), tb = normTekst(b.t);
  if (ta && ta === tb) return true;
  const sa = normTekst(a.s), sb = normTekst(b.s);
  if (sa.length >= 60 && sa === sb) return true;
  const x = sim(toks(a.t || ""), toks(b.t || ""));
  if (x.n >= 4 && x.j >= 0.75) return true;
  // Hetzelfde persbericht op Rijksoverheid kan een iets andere kop hebben.
  if (officieel(a.href) || officieel(b.href)) {
    const y = sim(toks((a.t || "") + " " + (a.s || "")), toks((b.t || "") + " " + (b.s || "")));
    return y.n >= 8 && y.j >= 0.6;
  }
  return false;
}

/** Verwijder alleen dubbele berichten van de nieuwe bronnen; bestaande bronnen blijven staan. */
export function ontdubbelOpen(c: RunCtx) {
  const alle = c.cands || [];
  const officiele = alle.filter((b) => !openBron(b.href) && officieel(b.href));
  const nieuw = (c.clusters || []).filter((k) => openBron(k.c[0]?.href));
  if (!nieuw.length) return;
  const gepubliceerd = (k: Cluster) => {
    const b = k.c[0], p = openBron(b.href)!;
    return (c.st.openDag?.[p.id] || []).includes(normLink(b.href));
  };
  const volgorde = [...nieuw].sort((a, b) => Number(gepubliceerd(b)) - Number(gepubliceerd(a))
    || Number(officieel(b.c[0].href)) - Number(officieel(a.c[0].href))
    || Number(b.c[0].href.includes("/persbericht/")) - Number(a.c[0].href.includes("/persbericht/"))
    || a.c[0].d - b.c[0].d);
  const behouden: Cand[] = [];
  const weg = new Set<Cluster>();
  for (const k of volgorde) {
    const b = k.c[0];
    // Alle tien nieuwe bronnen worden onderling en met officiële berichten vergeleken.
    const previous = officiele.concat(behouden);
    if (previous.some((a) => openDubbel(a, b))) {
      weg.add(k);
    } else {
      behouden.push(b);
    }
  }
  c.clusters = c.clusters.filter((k) => !weg.has(k));
  if (c.todo) c.todo = c.todo.filter((k) => !weg.has(k));
}

function bruikbaar(al: string[] | undefined): boolean {
  return !!al?.length && !al.includes(OPEN_ONVOLLEDIG) && !al.includes(OPEN_UITGESLOTEN) && al.join(" ").length >= 80;
}

/** Zet bij ProRail de echte kop en oorspronkelijke publicatiedatum uit het artikel. */
export function pasProRailToe(c: RunCtx): Set<Cluster> {
  const weg = new Set<Cluster>();
  for (const k of c.clusters || []) {
    const b = k.c[0];
    if (!b || openBron(b.href)?.id !== "prorail") continue;
    const meta = c.st.openProRail?.[normLink(b.href)];
    if (!meta) continue;
    const d = prorailPublicatie(meta.datum, meta.lastmod, c.now);
    if (d == null || !vanVandaag(d, c.now)) { weg.add(k); continue; }
    b.t = meta.titel;
    b.d = d;
    const al = c.st.art?.[normLink(b.href)] || [];
    if (bruikbaar(al)) b.s = al[0].slice(0, 600);
    if (/\bhaarlem(?:se|mer)?\b/i.test(b.t)) k.cat = "haarlem";
  }
  return weg;
}

/** Een wachttijd die de uitgever vraagt blijft ook over middernacht gelden. */
export function bewaarOpenWachttijden(vorig: RunCtx["st"] | null, nieuw: RunCtx["st"], now: number) {
  if (!vorig || vorig === nieuw) return;
  const wachtend = Object.entries(vorig.openPoging || {}).filter(([, p]) => p.wachtTot && p.wachtTot > now);
  if (wachtend.length) nieuw.openPoging = Object.fromEntries(wachtend.map(([l, p]) => [l, { ...p, n: 0 }]));
}

/** Haal de artikelen van de nieuwe bronnen rustig en begrensd op. */
export async function haalOpenArtikelen(c: RunCtx) {
  const { st, env, since, now } = c;
  if (![...(c.clusters || []), ...(c.routineClusters || []).map((r) => r.k)].some((k) => k.c.some((b) => openBron(b.href)))) return;
  st.art ||= {};
  st.openPoging ||= {};
  const nodig: string[] = [];
  const perBron = new Map<string, number>();
  // Nieuwe en gecachete artikelen delen één budget en hetzelfde gecontroleerde ophaalpad.
  const clusters = [...new Set([...(c.clusters || []), ...(c.routineClusters || []).map((r) => r.k)])];
  const verversen = clusters.flatMap((k) => k.c.slice(0, 3)
    .filter((b) => openBron(b.href) && b.href && normLink(b.href) in st.art!)
    .map((b) => ({ ...k, c: [b] })));
  const kandidaten = [...(c.todo || []), ...verversen].filter((k) => openBron(k.c[0]?.href)).sort(prioriteit);
  const gezien = new Set<string>();
  for (const k of kandidaten) {
    if (nodig.length >= OPEN_MAX_ARTIKELEN) break;
    const b = k.c[0], p = openBron(b.href)!, l = normLink(b.href);
    if (gezien.has(l)) continue;
    gezien.add(l);
    const cache = l in st.art;
    // Een lege cache is een definitieve weigering voor vandaag.
    if (cache && !st.art[l]?.length) continue;
    const at = st.artAt?.[l];
    if (cache && typeof at === "number" && now - at < OPEN_INTERVAL_MS) continue;
    const lijst = openDag(c, p.id);
    const rest = p.dagMax - lijst.length;
    if (!cache && rest <= 0 && !lijst.includes(l)) continue;
    const n = perBron.get(p.id) || 0;
    const max = p.id === "prorail" ? PRORAIL_MAX_ARTIKELEN : Math.max(1, rest) + 2;
    if (n >= max) continue;
    const poging = st.openPoging[l];
    if (poging && (poging.n >= 2 || now - poging.at < 60 * 60e3 || (poging.wachtTot && now < poging.wachtTot))) continue;
    perBron.set(p.id, n + 1);
    if (!nodig.includes(b.href)) nodig.push(b.href);
  }
  if (nodig.length && env.FETCHER) {
    // Eigen Fetcher-aanroep, zodat bestaande bronnen hun batchverdeling houden.
    let uit: import("./ophalen").Res[] = [];
    try {
      const jobs: Job[] = nodig.map((url) => ({ url, kind: "art" as const }));
      const r = await env.FETCHER.get(env.FETCHER.idFromName("open-art")).fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs, since }) });
      if (r.ok) {
        const data: unknown = await r.json();
        if (Array.isArray(data)) uit = data;
      }
    } catch (e: any) { console.error("open bronnen: artikelen ophalen mislukt:", String(e?.message || e).slice(0, 80)); }
    for (const url of nodig) {
      const l = normLink(url);
      const r = uit.find((x) => x?.url === url);
      registreer410(c, r);
      if (r?.uitgesteld) continue;
      (st.artAt ||= {})[l] = now;
      if (r?.geblokkeerd) { st.art[l] = []; continue; }
      const al = r?.ok && Array.isArray(r.json) ? r.json.filter((x: unknown): x is string => typeof x === "string" && !!x.trim()) : [];
      if (r?.ok && openBron(url)?.id === "prorail") {
        if (r.openMeta) (st.openProRail ||= {})[l] = { ...r.openMeta, lastmod: (c.cands || []).find((b) => normLink(b.href) === l)?.d ?? null };
        else { st.art[l] = []; continue; }
      }
      if (al.length) {
        if (st.art[l]?.join(" ") !== al.join(" ") && st.diep) {
          for (const k of clusters) if (k.c.some((b) => normLink(b.href) === l)) {
            for (const b of k.c) delete st.diep[normLink(b.href)];
          }
        }
        st.art[l] = al;
        delete st.openPoging[l];
      } else if (r?.ok || r?.status === 404 || r?.status === 410 || r?.rssToegestaan) {
        // Leeg of niet toegestaan: vandaag niet opnieuw ophalen.
        st.art[l] = [];
      } else {
        const oud = st.openPoging[l];
        const wacht = r?.openWachtTot;
        st.openPoging[l] = { at: now, n: (oud?.n || 0) + 1, ...(typeof wacht === "number" && Number.isFinite(wacht) && wacht > now ? { wachtTot: wacht } : {}) };
      }
    }
  }

  const weg = pasProRailToe(c);
  for (const k of c.clusters) {
    const b = k.c[0];
    if (!b || !openBron(b.href)) continue;
    const l = normLink(b.href), al = st.art[l];
    if (al && (!bruikbaar(al) || !openNieuwswaardig(b.t, al.join(" "), b.href))) weg.add(k);
    if (openBron(b.href)?.id === "prorail" && al?.length && !st.openProRail?.[l]) weg.add(k);
  }
  c.clusters = c.clusters.filter((k) => !weg.has(k));
  c.todo = c.todo.filter((k) => !weg.has(k));
  ontdubbelOpen(c);
  c.todo = openBinnenDagmaximum(c, c.todo.filter((k) => {
    const b = k.c[0];
    if (!b || !openBron(b.href)) return true;
    return bruikbaar(st.art![normLink(b.href)]);
  }));
}
