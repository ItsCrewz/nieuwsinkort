// Alleen bronnen waarvoor rechten aantoonbaar zijn vastgelegd hier toevoegen.
// Sleutels: beeldhost, artikelhost en Instagram-account; exacte kleine letters.
export const bronrechten: { beeld: string[]; jina: string[]; instagram: string[] } = {
  beeld: [],
  jina: [],
  instagram: [],
};

export function rechtVoorHost(url: string, soort: "beeld" | "jina"): boolean {
  try { return bronrechten[soort].includes(new URL(url).hostname.toLowerCase()); } catch { return false; }
}

export function instagramToegestaan(account: string): boolean {
  return !!account && bronrechten.instagram.includes(account.toLowerCase());
}
