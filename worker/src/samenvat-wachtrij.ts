import { linkId } from "../../src/artikelid";
import { ams } from "../../src/tijd";
import type { Bron, Item } from "../../src/types";
import { dataVerouderd } from "../../src/vandaag";
import { normLink, type Cluster } from "./cluster";
import type { State } from "./state";
import type { BronVersie } from "./verificatie";

export const AFKEUR_WACHT_MS = 24 * 3600e3;
const HERKANS_NA_MS = 6 * 3600e3;

type Linkkaart = Omit<Item, "bronnen"> & { bronnen: (Bron & { fd?: string })[] };
export type Uur = { gegenereerd: string; items: Linkkaart[]; filmpjes: unknown[]; meta?: Record<string, unknown>; linkkaartRss?: Record<string, BronVersie["rss"]> };

export function linkkaarten(uur: Uur | null, nu: number) {
  const kaarten = !dataVerouderd(uur, nu) && Array.isArray(uur?.items)
    ? uur.items.filter((i) => i?.alleenLink === true && !i.officieel && !i.ingetrokken && i.cat !== "politiek" && i.bronnen?.[0]?.href)
    : [];
  const ids = new Set(kaarten.map((i) => i.id));
  const links = new Set(kaarten.flatMap((i) => i.bronnen.map((b) => normLink(b.href))));
  return { kaarten, heeft: (k: Cluster) => ids.has(linkId(k.key)) || k.c.some((b) => links.has(normLink(b.href))) };
}
export type Linkkaarten = ReturnType<typeof linkkaarten>;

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
