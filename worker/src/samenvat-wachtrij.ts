import { linkId } from "../../src/artikelid";
import { magPubliceren, verwijderdeBronNaam } from "../../src/publicatie";
import { ams } from "../../src/tijd";
import type { Item } from "../../src/types";
import { dataVerouderd } from "../../src/vandaag";
import { normLink, type Cand, type Cluster } from "./cluster";
import type { State } from "./state";
import { externeUrl } from "./url";

export const AFKEUR_WACHT_MS = 24 * 3600e3;
const HERKANS_NA_MS = 6 * 3600e3;

export type LinkkaartBron = Pick<Cand, "href" | "site" | "t" | "s" | "d" | "img">;
export type Uur = { gegenereerd: string; items: Item[]; filmpjes: unknown[]; meta?: Record<string, unknown>; linkkaartBronnen?: Record<string, LinkkaartBron[]> };
export type WachtrijBericht = {
  sleutel: string;
  bronnen: (Cand & { buitenFeed?: true })[];
  wachtend: boolean;
  storing?: { pogingen: number; overgeslagenTot: number };
};

export function nieuweStoring(vorige: WachtrijBericht["storing"], run: number) {
  const pogingen = (vorige?.pogingen ?? 0) + 1;
  // Eén directe herkansing. Daarna krijgt ander nieuws minimaal één run voorrang.
  const pauze = pogingen === 1 ? 0 : 2 ** Math.min(pogingen - 2, 3);
  return { pogingen, overgeslagenTot: run + pauze };
}

export function linkkaarten(uur: Uur | null, nu: number) {
  const kaarten = !dataVerouderd(uur, nu) && Array.isArray(uur?.items)
    ? uur.items.filter((i) => i?.alleenLink === true && !i.ingetrokken && i.cat !== "politiek" && magPubliceren(i) && typeof i.bronnen[0]?.href === "string")
    : [];
  const ids = new Set(kaarten.map((i) => i.id));
  const links = new Set(kaarten.flatMap((i) => i.bronnen.flatMap((b) => typeof b?.href === "string" ? [normLink(b.href)] : [])));
  return { kaarten, invoer: uur?.linkkaartBronnen, heeft: (k: Cluster) => ids.has(linkId(k.key)) || k.c.some((b) => links.has(normLink(b.href))) };
}
export type Linkkaarten = ReturnType<typeof linkkaarten>;

/** Bouw een kandidaat uit de eerder bewaarde RSS-invoer. */
export function wachtrijClusters(wachtrij: Linkkaarten, st: State) {
  const sleutels = new Map([...Object.keys(st.somAfgekeurd || {}), ...Object.keys(st.herzien || {})].map((k) => [linkId(k), k]));
  const clusters = new Map<Cluster, Item>();
  for (const i of wachtrij.kaarten) {
    if (!i.id) continue;
    const cat = i.cat === "buitenland" ? "nl" : i.cat;
    const opgeslagen = wachtrij.invoer?.[i.id];
    if (!Array.isArray(opgeslagen)) continue;
    const bronnen = opgeslagen.filter((b) => typeof b?.href === "string" && externeUrl(b.href) && !verwijderdeBronNaam(b.site, b.href)).map((b) => ({ ...b, cat }));
    if (!bronnen.length || bronnen[0].href !== i.bronnen[0].href) continue;
    const key = sleutels.get(i.id) || normLink(bronnen[0].href);
    clusters.set({ key, cat, c: bronnen, tok: new Set<string>(), tokS: new Set<string>(), leden: [] }, i);
  }
  return clusters;
}

export function magHerkansen(st: State, sleutel: string, alleenLink: boolean | undefined, nu: number): boolean {
  const at = st.somAfgekeurd?.[sleutel];
  // Technische uitval krijgt geen afkeuringsmarkering en is via de gewone planning meteen opnieuw aan de beurt.
  return !!(alleenLink && at && !st.somHerkansd?.[sleutel] && nu - at > HERKANS_NA_MS && nu - at < AFKEUR_WACHT_MS);
}

export function cronSoort(gepland: number): "nacht" | "dag" | "pauze" {
  const { h } = ams(gepland);
  if (h >= 6) return "dag";
  return h >= 1 && new Date(gepland).getUTCHours() < 6 ? "nacht" : "pauze";
}
