// Afgebroken tekst (#2612): AI-uitvoer werd met een harde slice(0, n) op tekens afgekapt (midden in een woord of zin) en
// zonder eindzin-controle gepubliceerd. Pure module, gedeeld door Worker (bij het maken), Pages (/meer) en client (tonen).
const ZINEINDE = /[.!?…]["”’')»\]]*(?=\s|$)/g;
const NETJES = /[.!?…:;]["”’')»\]]*$/;
const KORT = 60;
// Een punt (kernpunt) is een zinsdeel en mag zonder punt eindigen, maar niet op een voegwoord/lidwoord/voorzetsel of komma.
const HANGEND = /(?:^|[\s(])(?:de|het|een|en|of|maar|van|in|op|met|voor|naar|bij|aan|als|door|over|uit|om|te|tot|dat|die|dit|deze|zijn|is|was|wordt|worden|heeft|hebben|ook|nog|niet|geen|zich|tussen|na|onder)$/i;

const hangend = (s: string) => !eindigtNetjes(s) && (HANGEND.test(s) || /[,(–-]$/.test(s));

/** Eindigt de tekst met een eindteken (punt, vraagteken, uitroepteken, beletselteken, dubbele punt)? Leeg = nee. */
export const eindigtNetjes = (t: string): boolean => NETJES.test((t || "").trim());

/** Hele zinnen die binnen `max` tekens passen; "" als er geen hele zin in past (nooit een half woord of halve zin). */
export function kapOpZin(t: string, max: number): string {
  const s = (t || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return hangend(s) ? "" : herstelTekst(s); // ook binnen de limiet: lange tekst zonder eindteken is afgebroken
  let eind = 0;
  for (const m of s.matchAll(ZINEINDE)) { const e = m.index! + m[0].length; if (e <= max) eind = e; else break; }
  return s.slice(0, eind).trim();
}

/** Een kernpunt: past het binnen `max` en eindigt het niet halverwege, dan blijft het; anders weg ("" = weglaten). */
export function puntKlaar(t: string, max = 10000): string {
  const s = (t || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s.length > max) return kapOpZin(s, max);
  return hangend(s) ? "" : s;
}

/** Voor het tonen van reeds gepubliceerde tekst: een afgebroken tekst valt terug op de laatste hele zin ("" als die er niet is). */
export function herstelTekst(t: string): string {
  const s = (t || "").trim();
  // Korte tekst zonder eindteken is een bewuste kop/zinsdeel; afkappen gebeurde pas bij lange tekst (240-900 tekens).
  if (s.length < KORT || eindigtNetjes(s)) return s;
  let eind = 0;
  for (const m of s.matchAll(ZINEINDE)) eind = m.index! + m[0].length;
  return s.slice(0, eind).trim();
}

/** Alinea's: afgebroken alinea's worden tot de laatste hele zin ingekort of vallen weg. */
export const herstelAlineas = (l: string[] | undefined): string[] => (l ?? []).map(herstelTekst).filter(Boolean);

/** Het /meer-antwoord opschonen (server en client): uitleg en uittreksel hele zinnen, kernpunten niet hangend. */
export function herstelMeer<T extends { uitleg?: string[]; perBron?: { punten: string[] }[]; uittreksel?: { alineas: string[] }[] }>(m: T): T {
  if (!m || typeof m !== "object") return m;
  const uit: any = { ...m };
  if (Array.isArray(m.uitleg)) uit.uitleg = herstelAlineas(m.uitleg);
  if (Array.isArray(m.perBron)) uit.perBron = m.perBron.map((b) => ({ ...b, punten: b.punten.map((p) => puntKlaar(p)).filter(Boolean) })).filter((b: any) => b.punten.length);
  if (Array.isArray(m.uittreksel)) uit.uittreksel = m.uittreksel.map((b) => ({ ...b, alineas: herstelAlineas(b.alineas) })).filter((b: any) => b.alineas.length);
  return uit;
}
