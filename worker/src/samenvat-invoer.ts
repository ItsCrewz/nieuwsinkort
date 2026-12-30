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

const plat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Alleen herkenbare promotie uit de extra invoer; de oorspronkelijke invoer blijft ongemoeid.
const PROMOTIE: RegExp[] = [
  /\b(?:Sign up|Subscribe) (?:for|to) (?:our|the|my)\b[^.!?\n]{0,100}\b(?:newsletters?|daily emails?)\b[^.!?\n]{0,60}[.!?]?/gi,
  /\b(?:Sign up|Subscribe) (?:for|to)\b[^.!?\n]{0,100}\bour (?:free |daily |weekly )*newsletter\b[^.!?\n]{0,60}[.!?]?/gi,
  /\bThis is an extract from [^.!?\n]{0,100}\bnewsletter\b[^.!?\n]{0,100}[.!?]?/gi,
  /(?:\bLiving in [^.!?\n]{1,40}\?\s*)?\bTry the Guardian[^.!?\n]{0,100}\bnewsletter\b[^.!?\n]{0,60}[.!?]?/g,
  /\bSubscribe (?:now|for free here)\b[^.!?\n]{0,60}[.!?]?/g,
  /\bEvery week, our editors pick the AI news that matters\.(?:\s*No hype, no spam\.)?/gi,
  /\bPrices are in USD before tax\.(?:\s*You may be charged in your local currency\.)?/gi,
  /(?:\b(?:Wil je|Wilt u|Wil jij)\b[^.!?\n]{0,120}\?\s*)?\b(?:Schrijf|Meld)\s+(?:je|jij|u)\s+(?:nu\s+|hier\s+|gratis\s+|ook\s+)*(?:aan|in)\s+voor\s+(?:onze|ons|de|het)\s+[^.!?\n]{0,80}nieuwsbrie(?:f|ven)\b[^.!?\n]{0,60}[.!?]?/gmi,
  /\bOntvang\b[^.!?\n]{0,120}\b(?:onze|de)\s+(?:dagelijkse\s+|gratis\s+)?(?:NOS[- ])?nieuwsbrie(?:f|ven)\b[^.!?\n]{0,80}[.!?]?/gmi,
  /\bDeze aflevering van De Dag luister je via NPO Luister[^.!?\n]{0,80}\./g,
  /\bBevalt het\?\s*Vergeet je dan niet te abonneren\./g,
  /(?:\bReageren\?\s*|\bWil je reageren\?\s*)\bMail (?:dan naar )?[\w.+-]+@nos\.nl\.?/g,
  /^\s*(?:Ad(?:\s+Ad)*|Advertisement|Advertentie)\s*$/gm,
];

export function zonderPromotie(tekst: string): string {
  let t = tekst.replace(/([.!?”"’)])[ \t]+Ad(?:[ \t]+Ad)*(?=[ \t]*(?:\n|$))/g, "$1");
  for (const re of PROMOTIE) t = t.replace(re, "");
  return t.split("\n").map((x) => x.replace(/[ \t]{2,}/g, " ").trim()).filter(Boolean).join("\n");
}

/** Behoudt de volledige oorspronkelijke invoer en voegt hooguit 1.500 tekens extra toe. */
export function uitgebreideInvoer(basisOud: string, kandidaten: string[], minLengte = 300): string {
  const basisPlat = " " + plat(basisOud) + " ";
  for (const kandidaat of kandidaten) {
    const schoon = zonderPromotie(kandidaat);
    if (schoon.length < minLengte) continue;
    const extra = heleZinnen(schoon, EXTRA_INVOER_MAX);
    if (!extra) continue;
    const nieuw = extra.split("\n").flatMap((a) => zinnen(a)).some((z) => {
      const q = plat(z);
      return q && !basisPlat.includes(" " + q + " ");
    });
    if (!nieuw) continue;
    return basisOud ? basisOud + " // " + extra : extra;
  }
  return basisOud;
}
