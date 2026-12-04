// Showbizzverhalen uit algemene feeds (nl/buitenland) naar Showbizz verplaatsen; eigen bestand naast sportcat.ts.
// Social-feeds (YouTube, Instagram, Kittygram) tellen per feed-URL niet als nieuws.
const SHOW_PAD_PER_HOST: [RegExp, RegExp][] = [
  [/(^|\.)rtl\.nl$/, /^\/boulevard\//i],
  [/(^|\.)nu\.nl$/, /^\/(?:achterklap|entertainment|media|muziek|film)\//i],
  [/(^|\.)telegraaf\.nl$/, /^\/entertainment\//i],
  [/(^|\.)ad\.nl$/, /^\/(?:show|cultuur)\//i],
  [/(^|\.)volkskrant\.nl$/, /^\/cultuur-media\//i],
  [/(^|\.)linda\.nl$/, /./],
];
export function isShowLink(href: string): boolean {
  try {
    const u = new URL(href);
    return SHOW_PAD_PER_HOST.some(([h, p]) => h.test(u.hostname.toLowerCase()) && p.test(u.pathname));
  } catch { return false; } // geen geldige URL: geen showlink
}
export const SOCIAL_URL = /youtube\.com|instagram\.com|kg\.meowing\.de/i;
// Social-feeds en podcasts zijn geen nieuws, behalve bij politiek.
export function nietAlsNieuws(g: string, info: string, url: string): boolean {
  return g !== "politiek" && (/Podcast/.test(info) || SOCIAL_URL.test(url));
}
// Misdaad en justitie gaan voor: zo'n bericht blijft Nederland/Buitenland, ook met showbizzpad of -bron (#110, 'Bolle Jos').
// "OM" alleen in hoofdletters: het voorzetsel "om" ("aangeklaagd om een optreden") is geen Openbaar Ministerie (#1469). "Politie-serie" is tv, geen misdaadbericht.
export const MISDAAD = /\b(?:politie(?!-(?:serie|programma|documentaire|film))|opsporing|openbaar ministerie|rechtbank|rechter|officier van justitie|aangehouden|aanhouding|arrestatie|gearresteerd|verdacht\w*|liquidatie\w*|crimineel|criminele|criminelen|misdaad\w*|moord\w*|doodgeschoten|schietpartij|drugs\w*|witwas\w*|veroordeeld|celstraf|gevangenisstraf|opgepakt)\b/i;
// Satelliet-/ruimtevaartonderwerpen zijn geen showbizz, ook niet onder een AD-/show/-pad (#1469, Starlink).
const GEEN_SHOW = /\b(?:starlink|satelliet\w*|ruimtevaart\w*)\b/i;
const OM_HOOFD = /\bOM\b/;
export const isMisdaad = (kop: string) => MISDAAD.test(kop) || OM_HOOFD.test(kop);
export function showCat({ cat, items, kop = "" }: { cat: string; items: { cat?: string; href: string }[]; kop?: string }): "showbizz" | null {
  if (cat !== "nl" && cat !== "buitenland" && cat !== "tech") return null;
  if (isMisdaad(kop)) return null;
  if (/\b(?:avengers.*trailer|harry potter-serie|the masked singer|love is blind|dolly dots|total touch.*concert|top 2000|rtl boulevard|gordon.*(?:toppers|borsato))\b/i.test(kop)) return "showbizz";
  if (/\b(?:acteurs?|actrice)\b/i.test(kop) && items.some((i) => i.cat === "showbizz" || isShowLink(i.href))) return "showbizz";
  if (cat === "tech") return null;
  if (GEEN_SHOW.test(kop)) return null;
  const n = items.filter((i) => i.cat === "showbizz" || isShowLink(i.href)).length;
  return items.length && n * 2 >= items.length ? "showbizz" : null;
}
export function herindeelShow(k: { cat: string; c: { cat?: string; href: string; t?: string; s?: string }[] }): void {
  k.cat = showCat({ cat: k.cat, items: k.c, kop: k.c.map((c) => `${c.t || ""} ${c.s || ""}`).join(" ") }) || k.cat;
}
