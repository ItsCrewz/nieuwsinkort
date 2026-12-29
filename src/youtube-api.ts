// Artikelvideo's komen uitsluitend uit de officiële API, nooit uit de Filmpjes-RSS.
export const YOUTUBE_MAX_LEEFTIJD = 30 * 86400e3;
export type ArtikelYoutube = {
  api: "youtube-v3"; titel: string; href: string; kanaal: string; t: number; opgehaald: number;
};
/** `opgehaald` verandert bij elke ophaalronde en mag alleen geen extra KV-publicatie veroorzaken. */
export const zonderOphaaltijd = (json: string) => json.replace(/"opgehaald":\d+/g, "");
export function verseYoutube(lijst: unknown, nu = Date.now()): ArtikelYoutube[] {
  return Array.isArray(lijst) ? lijst.filter((v): v is ArtikelYoutube => v?.api === "youtube-v3" &&
    typeof v.titel === "string" && !!v.titel && typeof v.kanaal === "string" &&
    typeof v.href === "string" && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(v.href) &&
    Number.isFinite(v.t) && Number.isFinite(v.opgehaald) && v.opgehaald <= nu && nu - v.opgehaald < YOUTUBE_MAX_LEEFTIJD) : [];
}
