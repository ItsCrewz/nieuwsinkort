import type { Soort, Video } from "./types";
import { oudeSlug, videoSlug, vindSlug } from "./slug";

export type FeedStatus = { cat: "filmpjes" | "dumpert"; slug: string; soort: Soort; positie: number; speelt: boolean; lijst: Video[] };
const KEY = "nieuwsinkort-feedstatus";

export function herstelFeed(status: FeedStatus | null, cat: FeedStatus["cat"], slug: string, lijst: Video[] | null): { lijst: Video[]; slug: string | null } {
  // null = data nog aan het laden: voorlopig de opgeslagen lijst. Een array is actuele data (ook leeg = definitief leeg):
  // de opgeslagen lijst dient dan alleen voor de positie, nooit als bron van items (#659).
  if (lijst && !lijst.length) return { lijst: [], slug: null };
  const opgeslagen = status?.cat === cat ? status.lijst : [];
  const bron = lijst ?? opgeslagen;
  const gevonden = vindSlug(bron, slug);
  const oud = status?.cat === cat ? status.lijst.findIndex((v) => videoSlug(v) === slug) : -1;
  const dubbel = bron.filter((v) => oudeSlug(v) === slug).length > 1;
  // Een dubbelzinnige oude titelroute opent geen willekeurige video (zonder bekende positie).
  const gekozen = gevonden || (dubbel && oud < 0 ? undefined : bron[Math.min(Math.max(oud, 0), bron.length - 1)]);
  // null = dubbelzinnige oude route: de aanroeper opent geen video.
  if (dubbel && !gevonden && oud < 0) return { lijst: bron, slug: null };
  return { lijst: bron, slug: gekozen ? videoSlug(gekozen) : slug };
}
// Beginpositie van de feed: een onbekende slug opent nooit "toevallig" de eerste video.
export function startIndex(items: Video[], start: string | null): number {
  return Math.max(0, items.findIndex((v) => videoSlug(v) === start));
}
export function leesFeed(): FeedStatus | null {
  const geldig = (waarde: unknown): waarde is FeedStatus => {
    if (!waarde || typeof waarde !== "object") return false;
    const s = waarde as Partial<FeedStatus>;
    return (s.cat === "dumpert" || s.cat === "filmpjes") && typeof s.slug === "string"
      && (s.soort === "short" || s.soort === "journaal") && typeof s.positie === "number" && Number.isFinite(s.positie) && s.positie >= 0
      && typeof s.speelt === "boolean" && Array.isArray(s.lijst)
      && s.lijst.every((v) => v && typeof v === "object" && typeof v.titel === "string" && typeof v.href === "string");
  };
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (geldig(s)) return s;
  } catch { /* opslag kan uitstaan of ongeldige JSON bevatten */ }
  try { const s = history.state?.feed; return geldig(s) ? s : null; } catch { return null; }
}
export function bewaarFeed(s: FeedStatus) {
  try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* opslag kan uitstaan */ }
  try { history.replaceState({ ...history.state, feed: s }, ""); } catch { /* geschiedenis kan niet beschikbaar zijn */ }
}
export function wisFeed() {
  try { sessionStorage.removeItem(KEY); } catch { /* opslag kan uitstaan */ }
  // Ook uit de geschiedenis, anders leest leesFeed de oude status daar weer terug; andere velden blijven.
  try {
    const st = history.state;
    if (st && typeof st === "object" && "feed" in st) { const { feed: _weg, ...rest } = st; history.replaceState(rest, ""); }
  } catch { /* geschiedenis kan niet beschikbaar zijn */ }
}
