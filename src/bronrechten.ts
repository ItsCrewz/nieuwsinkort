// Alleen bronnen waarvoor rechten aantoonbaar zijn vastgelegd hier toevoegen.
// Uitgeversbeelden (`beeld`) staan weer aan op uitdrukkelijk besluit van Joey (25-12-2026).
// Jina-hosts staan in worker/src/jina-hosts.ts (niet hier, om de frontend-bundle niet te vergroten).
// Gedeelde hosts (s3.amazonaws.com, blogger.googleusercontent.com) staan er bewust niet in: eerst bucket/account/pad vastleggen.
// Sleutels: beeldhost en Instagram-account; exacte kleine letters.
export const bronrechten: { beeld: string[]; jina: string[]; instagram: string[] } = {
  beeld: [
    "alarmeringen.nl",
    "a.espncdn.com",
    "a1.espncdn.com",
    "a3.espncdn.com",
    "cdn-1.motorsport.com",
    "cdn-7.motorsport.com",
    "cdn.racingnews365.com",
    "electrek.co",
    "image.trouw.nl",
    "image.volkskrant.nl",
    "images.ad.nl",
    "images.autoweek.nl",
    "images.cdn.nos.nl",
    "images.fd.nl",
    "images.nrc.nl",
    "images.nu.nl",
    "images.pubble.cloud",
    "media.nhnieuws.nl",
    "prod-img.autovisie.nl",
    "prod-img.dvhn.nl",
    "prod-img.noordhollandsdagblad.nl",
    "prod-img.telegraaf.nl",
    "redactie.rtl.nl",
    "screenshots.rtl.nl",
    "the-decoder.com",
    "webp.ab.cdn.pxr.nl",
    "webp.br.cdn.pxr.nl",
    "webp.vi.cdn.pxr.nl",
    "www.androidplanet.nl",
    "www.formule1.nl",
    "www.iculture.nl",
    "www.linda.nl",
  ],
  // Jina-hosts staan in worker/src/jina-hosts.ts (Worker/Functions only).
  jina: [],
  instagram: [],
};

export function rechtVoorHost(url: string, soort: "beeld" | "jina"): boolean {
  try { return bronrechten[soort].includes(new URL(url).hostname.toLowerCase()); } catch { return false; }
}

export function instagramToegestaan(account: string): boolean {
  return !!account && bronrechten.instagram.includes(account.toLowerCase());
}
