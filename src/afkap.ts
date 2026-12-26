// Afgebroken tekst (#2612): AI-uitvoer werd met een harde slice(0, n) op tekens afgekapt (midden in een woord of zin) en
// zonder eindzin-controle gepubliceerd. Pure module, gedeeld door Worker (bij het maken en hergebruiken), Pages (/meer) en client (tonen).
// Een kernpunt is een zinsdeel en mag zonder eindteken eindigen (geen woordenlijst van "hangende" woorden: "… 50 Cent aan" en "… stuurt hulp uit"
// zijn geldig); een lopende tekst (ai, samenvatting, uitleg) eindigt altijd op een eindteken.
const SLUIT = `["”’')»\\]]*`;
const EIND = new RegExp(`(?:[.!?…]+${SLUIT}|[”»])$`); // een geciteerde zin eindigt op een sluitend aanhalingsteken
// Een punt na deze afkortingen eindigt de zin niet ("de plannen van dr." is afgebroken).
const AFKORT = new Set(["dr", "drs", "ir", "mr", "mw", "mevr", "dhr", "prof", "ing", "ds", "jhr", "mgr", "nr", "ca", "vs", "bijv", "o.a", "t.o.v", "i.v.m", "m.b.t", "d.w.z", "z.g", "a.s", "j.l", "e.d", "m.u.v", "inz", "blz", "vgl", "cf", "excl", "incl", "mrs", "ms"]);
// Hoort bij een kernpunt dat de limiet precies vult (ook de oude harde slice op 140 of 160 tekens).
const PUNT_LIMIETEN = [140, 160];

const norm = (t: string) => (t || "").replace(/\s+/g, " ").trim();
/** Het woord (zonder haakjes en aanhalingstekens) vlak voor de punt op `punt`. */
function woordVoor(s: string, punt: number): string {
  const w = s.slice(0, punt).match(/([\p{L}.]+)$/u)?.[1] ?? "";
  return w.replace(/^\.+/, "").toLowerCase();
}
/** Is de punt op index `i` een afkortingspunt (geen zinseinde)? `rest` = wat erna komt. */
function afkortingsPunt(s: string, i: number): boolean {
  const w = woordVoor(s, i);
  if (AFKORT.has(w)) return true;
  // losse hoofdletter ("J. Jansen", "plan B.") is bij een tekstvervolg een voorletter
  return /(?:^|[\s("'“‘])[A-Z]$/.test(s.slice(0, i)) && /^\.\s+[\p{Lu}\p{N}]/u.test(s.slice(i));
}
/** Zinseinden: [begin, eind) van elke hele zin. Kleine letter na de punt of een afkorting ervoor = geen zinseinde. */
function zinsEinden(s: string): number[] {
  const uit: number[] = [];
  for (const m of s.matchAll(new RegExp(`[.!?…]+${SLUIT}(?=\\s|$)`, "g"))) {
    const e = m.index! + m[0].length;
    if (m[0][0] === ".") {
      if (afkortingsPunt(s, m.index!)) continue; // ook aan het einde: "… de plannen van dr." is geen zin
      if (/^\p{Ll}/u.test(s.slice(e).trimStart())) continue;
    }
    uit.push(e);
  }
  return uit;
}

/** Eindigt de tekst met een echt eindteken (punt, vraagteken, uitroepteken, beletselteken), en niet op een afkorting als "dr."? Leeg = nee. */
export const eindigtNetjes = (t: string): boolean => {
  const s = norm(t);
  if (!EIND.test(s)) return false;
  const m = s.match(new RegExp(`[.!?…]+${SLUIT}$`));
  return !(m && m[0][0] === "." && AFKORT.has(woordVoor(s, m.index!)));
};

/** Tekst tot en met de laatste hele zin die binnen `max` past ("" als er geen is). */
function totHeleZin(s: string, max = Infinity): string {
  let eind = 0;
  for (const e of zinsEinden(s)) { if (e <= max) eind = e; else break; }
  return s.slice(0, eind).trim();
}

// Een opening of scheiding aan het einde (komma, streepje, haakje) is zeker onaf; een woord zonder eindteken niet.
const OPEN_EINDE = /[,;:(–—-]$/;

/** Lopende tekst (ai, samenvatting, uitleg-alinea) voor publicatie: hele zinnen binnen `max` tekens, nooit een half woord.
 *  Zonder eindteken maar wel compleet (past binnen `max`, geen open einde) krijgt een punt; "" als er geen hele zin is. */
export function kapOpZin(t: string, max: number): string {
  const s = norm(t);
  if (!s) return "";
  if (s.length > max) return totHeleZin(s, max);
  if (eindigtNetjes(s)) return s;
  if (OPEN_EINDE.test(s) || EIND.test(s)) return totHeleZin(s); // eindigt op komma of op "dr.": tot de laatste hele zin
  return s.length + 1 <= max ? `${s}.` : totHeleZin(s);
}

/** Platte AI-tekst (dagoverzicht, weer, tabsamenvatting) voor publicatie: bij finish_reason "length" alleen de hele zinnen, anders hetzelfde als `kapOpZin`. */
export const heleTekst = (t: string, afgekapt = false): string => afgekapt ? herstelTekst(t) : kapOpZin(t, Infinity);

/** Een kernpunt: een zinsdeel zonder eindteken is geldig. Weg ("") bij een open einde (komma, streepje, haakje), bij een tekst die
 *  de limiet precies vult zonder eindteken (oude harde knip) en bij een te lange tekst zonder hele zin binnen `max`. */
export function puntKlaar(t: string, max = 10000): string {
  const s = norm(t);
  if (!s) return "";
  if (s.length > max) return totHeleZin(s, max);
  if (eindigtNetjes(s)) return s;
  if (OPEN_EINDE.test(s) || (EIND.test(s) && !eindigtNetjes(s))) return totHeleZin(s);
  if (PUNT_LIMIETEN.includes(s.length)) return totHeleZin(s);
  return s;
}

/** Voor het tonen van reeds gepubliceerde lopende tekst: een afgebroken tekst valt terug op de laatste hele zin ("" als die er niet is). */
export function herstelTekst(t: string): string {
  const s = norm(t);
  if (!s || eindigtNetjes(s)) return s;
  return totHeleZin(s);
}

/** Eerste hele zin van een (herstelde) tekst, voor een terugval van `ai`. */
export const eersteZin = (t: string): string => { const s = herstelTekst(t); const e = zinsEinden(s)[0]; return e ? s.slice(0, e).trim() : ""; };

/** Alinea's: afgebroken alinea's worden tot de laatste hele zin ingekort of vallen weg. */
export const herstelAlineas = (l: string[] | undefined): string[] => (l ?? []).map(herstelTekst).filter(Boolean);

/** Het /meer-antwoord opschonen (server en client): uitleg en uittreksel hele zinnen, kernpunten niet afgebroken. */
export function herstelMeer<T extends { uitleg?: string[]; perBron?: { punten: string[] }[]; uittreksel?: { alineas: string[] }[] }>(m: T): T {
  if (!m || typeof m !== "object") return m;
  const uit: any = { ...m };
  if (Array.isArray(m.uitleg)) uit.uitleg = herstelAlineas(m.uitleg);
  if (Array.isArray(m.perBron)) uit.perBron = m.perBron.map((b) => ({ ...b, punten: b.punten.map((p) => puntKlaar(p)).filter(Boolean) })).filter((b: any) => b.punten.length);
  if (Array.isArray(m.uittreksel)) uit.uittreksel = m.uittreksel.map((b) => ({ ...b, alineas: herstelAlineas(b.alineas) })).filter((b: any) => b.alineas.length);
  return uit;
}
