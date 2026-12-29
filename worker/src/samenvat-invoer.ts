// Extra invoer voor nieuwe samenvattingen uit bestaande feeds en artikelcache (#1604).
import { zinnen } from "./extractief";

export const EXTRA_INVOER_MAX = 1500;

// Een afgekapte invoer mag geen bewering zonder de daaropvolgende voorwaarde achterlaten.
const VOORWAARDE = /^(?:maar|echter|alleen|uitsluitend|wel|tenzij|mits|let op|waarschuwing|dit geldt|dat geldt|deze regeling|hierbij|voorwaarde|uitzondering|uitgezonderd|niet|bel |blijf |vermijd |but |however |only |unless |except |this applies|warning)\b/i;

/** Knipt op hele zinnen; wordt een vervolgvoorwaarde afgeknipt, dan valt ook de bewering ervoor weg. */
export function heleZinnen(tekst: string, max = EXTRA_INVOER_MAX): string {
  const t = tekst.trim();
  const delen: { zin: string; eind: number }[] = [];
  let pos = 0;
  for (const alinea of t.split("\n")) {
    const start = t.indexOf(alinea, pos);
    let p = start;
    for (const z of zinnen(alinea)) {
      const i = t.indexOf(z, p);
      p = i + z.length;
      delen.push({ zin: z, eind: p });
    }
    pos = start + alinea.length;
  }
  let n = 0;
  while (n < delen.length && delen[n].eind <= max) n++;
  while (n > 0 && n < delen.length && VOORWAARDE.test(delen[n].zin)) n--;
  // Losse koppen en inleidende regels aan het einde weglaten.
  while (n > 1 && (delen[n - 1].zin.endsWith(":") || (!/[.!?…"'”’)\]]\s*$/.test(delen[n - 1].zin) && delen[n - 1].zin.length < 60))) n--;
  if (t.length <= max && n === delen.length) return t;
  return n ? t.slice(0, delen[n - 1].eind).trim() : "";
}

const AANVULLENDE_VOORWAARDE = /\b(?:mits|tenzij|alleen|uitsluitend|uitgezonderd|voorwaarde|voorwaarden|niet|waarschuwing|waarschuwt|let op|only|unless|except|not|warning|112)\b/i;

const plat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Kiest de langste beschikbare tekst; behoudt de oorspronkelijke invoer als die niet al is opgenomen en nog past. */
export function uitgebreideInvoer(basisOud: string, delen: string[], kandidaten: string[]): string {
  const opties = kandidaten.map((k) => heleZinnen(k)).filter((k) => k.length >= 300);
  opties.sort((a, b) => b.length - a.length);
  const beste = opties[0];
  if (!beste || beste.length < basisOud.length + 50) return basisOud;
  // Behoud aanvullende voorwaarden uit de oorspronkelijke invoer die in de langere tekst ontbreken.
  const bestePlat = plat(beste);
  const voorwaarden: string[] = [];
  for (const d of delen) {
    for (const z of zinnen(d || "")) {
      const q = plat(z);
      if (q && AANVULLENDE_VOORWAARDE.test(z) && /[.!?]["'”’)]?$/.test(z) && !bestePlat.includes(q) && !voorwaarden.includes(z)) voorwaarden.push(z);
    }
  }
  if (!voorwaarden.length) return beste;
  const aanvulling = voorwaarden.join(" ");
  if (aanvulling.length > 500) return basisOud;
  if (beste.length + 4 + aanvulling.length <= EXTRA_INVOER_MAX) return beste + " // " + aanvulling;
  const korter = heleZinnen(beste, EXTRA_INVOER_MAX - 4 - aanvulling.length);
  const uit = korter + " // " + aanvulling;
  return korter.length >= 300 && uit.length >= basisOud.length + 50 ? uit : basisOud;
}
