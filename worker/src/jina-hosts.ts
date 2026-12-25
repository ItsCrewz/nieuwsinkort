// DPG Media (Volkskrant/Trouw/NU/AD/Parool/Tweakers), RTL, NRC, FD, Telegraaf, AndroidPlanet, iCulture
// leveren weinig of geen RSS-tekst; Jina (r.jina.ai) haalt de artikeltekst op (besluit 25-12-2026).
// Staat bewust los van src/bronrechten.ts (alleen Worker/Functions, niet de frontend-bundle).
export const JINA_HOSTS: ReadonlyArray<string> = [
  "tweakers.net",
  "www.ad.nl",
  "www.androidplanet.nl",
  "www.fd.nl",
  "www.iculture.nl",
  "www.nrc.nl",
  "www.nu.nl",
  "www.parool.nl",
  "www.rtl.nl",
  "www.telegraaf.nl",
  "www.trouw.nl",
  "www.volkskrant.nl",
];

/** Mág Jina-artikeltekst worden opgehaald voor deze URL? */
export function jinaHostToegestaan(url: string): boolean {
  try { return JINA_HOSTS.includes(new URL(url).hostname.toLowerCase()); } catch { return false; }
}
