import { primairVan, type Primair } from "../../src/primaire-bronnen";
import { decode } from "./parse";

export type Regel = Primair;
export type TekstSom = { kop: string; ai: string; samenvatting: string; punten: string[]; aanvulling?: string[] };

export const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
export const ONVOLLEDIG = "[artikeltekst onvolledig]";
export const INGEKORT = "[artikeltekst ingekort]";
export const AUTEURSRECHT = "[auteursrechtweigering]";

const VOORWAARDE = /voorwaard|uitzonder|termijn|rentevast|drempel|vrijstell|beperking|voor zover|tenzij|mits|uitsluitend|alleen als|geldt (?:voor|bij|vanaf|tot)|(?:meer|minder|korter|langer) dan|ten minste|ten hoogste|minimaal|maximaal|binnen .{1,35} (?:dag|weken|maand|jaar)/i;

/** Houd het invoerplafond aan en reserveer bij afkapping ruimte voor hele bepalingen. */
export function begrensVoorwaarden(alineas: string[], max = 3500, sectie = new Set<string>()): string[] {
  if (alineas.join("\n").length <= max) return alineas;
  const regels = alineas.flatMap((a) => a.length > max / 2 && !sectie.has(a) ? zinnen(a) : [a]);
  const begin: string[] = [], bepalingen: string[] = [];
  let lengte = 0, i = 0;
  for (; i < regels.length && lengte + regels[i].length + 1 <= Math.floor(max * 2 / 3); i++) {
    begin.push(regels[i]);
    lengte += regels[i].length + 1;
  }
  for (; i < regels.length; i++) {
    const regel = regels[i];
    if (!sectie.has(regel) && !VOORWAARDE.test(regel) && !(regels[i - 1]?.length < 70 && VOORWAARDE.test(regels[i - 1]))) continue;
    lengte += regel.length + 1;
    if (lengte + INGEKORT.length > max) return [...begin, ONVOLLEDIG];
    bepalingen.push(regel);
  }
  return bepalingen.length ? [...begin, INGEKORT, ...bepalingen] : [...begin, ONVOLLEDIG];
}

/** Gebalanceerde inhoud van div-elementen waarvan de class aan de test voldoet. */
function divs(html: string, test: (cls: string) => boolean): string[] {
  const out: string[] = [];
  const re = /<(\/?)div\b([^>]*)>/gi;
  let start = -1, depth = 0;
  for (const m of html.matchAll(re)) {
    const close = !!m[1];
    if (start < 0) {
      if (close) continue;
      const cls = /\bclass\s*=\s*["']([^"']*)["']/i.exec(m[2])?.[1] || "";
      if (test(cls)) { start = (m.index ?? 0) + m[0].length; depth = 1; }
    } else if (close) {
      depth--;
      if (depth === 0) { out.push(html.slice(start, m.index)); start = -1; }
    } else depth++;
  }
  return out;
}

const GELD_WAARSCHUWING = /waarschuw|\blet op\b|oplicht|fraude/i;

function isEngels(t: string): boolean {
  const en = (t.match(/\b(?:the|and|of|with|has|have|were)\b/gi) || []).length;
  const nl = (t.match(/\b(?:de|het|een|en|van|is|zijn|met|voor|op)\b/gi) || []).length;
  return en >= 3 && en > nl;
}

/** Tekst uit de officiële artikelpagina, inclusief korte product- en batchregels en tabellen. */
export function primaireArtikelTekst(html: string, url: string): string[] {
  const artikel = leesPrimairArtikel(html, url);
  return artikel.includes(AUTEURSRECHT) ? [] : artikel;
}

export function leesPrimairArtikel(html: string, url: string): string[] {
  const p = primairVan(url);
  let body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|figure|figcaption|aside|nav|button|form|header|footer)\b[\s\S]*?<\/\1>/gi, " ");
  const rich = p && p.id !== "haarlem" && p.id !== "cbs" && p.id !== "knmi" ? divs(body, (c) => /(^|\s)rich-text(\s|$)/.test(c)) : [];
  if (rich.length) body = rich.join("\n");
  else if (p?.id === "haarlem") {
    const h = divs(body, (c) => /(^|\s)(?:field--introduction|text-long)(\s|$)/.test(c));
    if (h.length) body = h.map((x) => /<(?:p|li|h2|h3|h4)\b/i.test(x) ? x : "<p>" + x + "</p>").join("\n");
    else body = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(body)?.[1] || /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(body)?.[1] || body;
  } else body = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(body)?.[1] || /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(body)?.[1] || body;
  if (p?.gedeeld && !p.partij && auteursrechtUitzondering(decode(body.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " "))) return [AUTEURSRECHT];

  // AFM-geldwaarschuwingen houden net als NVWA en IGJ de volledige tekst.
  const veilig = p?.id === "nvwa" || p?.id === "igj" || (p?.id === "afm" && GELD_WAARSCHUWING.test(body.replace(/<[^>]+>/g, " ").slice(0, 1500)));
  const out: string[] = [];
  const seen = new Set<string>(), sectie = new Set<string>();
  let n = 0, voorwaardekop = false;
  const max = veilig ? 8000 : 3500;
  // Tabelrijen als één regel, zodat product en batch bij elkaar blijven.
  body = body.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_m, r: string) => {
    const cellen = [...r.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1].replace(/<[^>]+>/g, " ").trim()).filter(Boolean);
    return cellen.length ? "<p>" + cellen.join(" | ") + "</p>" : " ";
  });
  for (const m of body.matchAll(/<(p|li|h2|h3|h4|dt|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = decode(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (!t) continue;
    const kop = /^h/i.test(m[1]);
    if (kop) voorwaardekop = VOORWAARDE.test(t);
    const veiligBehouden = veilig && kop && /^(?:Meer informatie|Meer over dit onderwerp|Bronnen|Downloads|Hoort bij)\b/i.test(t);
    if (veiligBehouden) {
      // NVWA/IGJ: onder deze koppen kunnen nog product, risico of advies staan.
    } else if (kop && /^(?:Blijf op de hoogte|Zie ook|Lees ook|Lees meer|Meer informatie|Meer over dit onderwerp|Hoort bij|Recente nieuws- en klimaatberichten|Relevante links|Bronnen|Downloads|Ontvang bericht als|Andere talen)\b/i.test(t)) break;
    if (p?.id === "om" && kop && /\b(?:Public Prosecution|prosecutors?|the|investigation)\b/i.test(t)) break;
    if (p?.id === "om" && isEngels(t)) break;
    if (/^(?:Foto|Beeld|Afbeelding|Vergroot afbeelding)\b/i.test(t) || /©/.test(t)) continue;
    if (/cookie|nieuwsbrief|deel deze pagina|wilt u iedere week het laatste nieuws/i.test(t) && t.length < 260) continue;
    if (/^Bekijk de waarschuwing op de website/i.test(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    if ((!p?.gedeeld || veilig) && n + t.length > max) {
      if (veilig) out.push(ONVOLLEDIG);
      break;
    }
    out.push(t);
    if (voorwaardekop) sectie.add(t);
    n += t.length + 1;
  }
  return p?.gedeeld && !veilig ? begrensVoorwaarden(out, max, sectie) : out;
}

const GEEN_NIEUWS = [
  /\bvacatures?\b|\bstageplek(?:ken)?\b|\bstages?\b|\btrainee(?:ship)?\b|werken bij|solliciteer/i,
  /\b(?:ambassadeurs)?benoemingen?\b|^benoeming\b|\bbenoemd tot\b|\bnieuwe directeur\b/i,
  /\bwerkbezoek\b|\bwebinar\b|\bnieuwsbrief\b|\bpodcast\b|\bterugkijken\b|\bsave the date\b/i,
  /\bopeningstijden\b|\bgewijzigde bereikbaarheid\b/i,
  /\bhandreiking\b|\bmethodologisch|\bimputatie\b|\bpoststratificatie\b/i,
  /\bvergunningaanvragen\b.*\b(?:online|raadplegen)\b|\bdoorlooptijd\b.*\baanvragen\b/i,
  /\baanbiedingsbrief\b|\bbeantwoording\b.*\bkamervragen\b|\bantwoorden op kamervragen\b|\bverslag van\b.*\boverleg\b/i,
  /\bbezoek de expositie\b|\bhelp een kind\b|\bop stap met\b/i,
  /\binternationale erkenning\b|\bbevoegd orgaan\b/i,
];
const BELANGRIJK = /waarschuw|terugroep|gevaar|risico|boete|nood|alarm|code (?:rood|oranje|geel)|incident/i;

export function auteursrechtUitzondering(tekst: string): boolean {
  return /auteursrecht(?:elijk)? (?:beschermd|voorbehouden)|alle rechten voorbehouden|niet (?:toegestaan|zonder toestemming) (?:over te nemen|te gebruiken)|overname (?:is )?niet toegestaan|(?:deze|dit) (?:tekst|artikel|bericht) valt niet onder (?:de )?(?:cc0|cc by|creative commons)/i.test(tekst || "");
}

/** Alleen berichten met nieuwswaarde; droge administratieve mededelingen en aparte auteursrechten vallen af. */
export function heeftNieuwswaarde(titel: string, tekst = ""): boolean {
  const t = (titel || "").trim();
  if (!t) return false;
  if (auteursrechtUitzondering(t + " " + (tekst || ""))) return false;
  if (BELANGRIJK.test(t) && !/\bvacature/i.test(t)) return true;
  return !GEEN_NIEUWS.some((r) => r.test(t));
}

// ---------- OM: vermoeden van onschuld en geen namen van verdachten ----------
const CAP = "[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:[-'][A-ZÀ-ÖØ-Þ]?[a-zà-öø-ÿ]+)*";
const INIT = "[A-Z]\\.(?:[ \\t]?[A-Z]\\.)*";
const PART = "(?:van|de|der|den|ten|ter|te|het|'t|la|le|el|al|von|da|di|du)";
const DEEL = "(?:" + INIT + "|" + CAP + ")";
const NAAM = new RegExp("(?<![\\p{L}\\p{N}])" + DEEL + "(?:[ \\t]+(?:" + PART + "[ \\t]+){0,3}" + DEEL + ")*", "gu");

const GEEN_NAAM = new Set((
  "Openbaar Ministerie Politie Politieteam Rechtbank Gerechtshof Hoge Raad Hof Nederland Nederlandse Nederlander Nederlandse " +
  "Amsterdam Rotterdam Den Haag Utrecht Haarlem Heemstede Bloemendaal Zandvoort Velsen IJmuiden Noord Holland Zuid Oost West " +
  "Europa Europese Unie Verenigde Staten Koninkrijk Aruba Curaçao Suriname Duitsland België Frankrijk Marokko Turkije Syrië " +
  "Landelijk Parket Functioneel Parket Arrondissementsparket Team Nationale Recherche Fiscale Inlichtingen Opsporingsdienst " +
  "Maandag Dinsdag Woensdag Donderdag Vrijdag Zaterdag Zondag Januari Februari Maart April Mei Juni Juli Augustus September Oktober November December " +
  "De Het Een Op In Bij Na Voor Volgens Het OM De Politie Minister Ministerie Rijksoverheid Gemeente Provincie " +
  "Meld Misdaad Anoniem Burgernet Amber Alert Slachtofferhulp Reclassering Dienst Justitiële Inrichtingen " +
  "Eerste Tweede Kamer Tweede Kamer Rijkswaterstaat Inspectie Centraal Bureau Statistiek " +
  "Verdachte Verdachten Man Vrouw Jongen Meisje Slachtoffer Officier Justitie Rechter " +
  "Wie Heeft Heb Als Ook Maar En Of Tijdens Gisteren Vandaag Vannacht Afgelopen Deze Dit Dat Die Hij Zij Ze We Wij " +
  "Nieuws Nieuwsbericht Coldcase Update Ingetrokken Vermist Vermissing Getuigen Getuigenoproep"
).split(/\s+/));

const VERDACHT_CONTEXT = /verdacht|boete|\bterecht\b|opgepakt|vrijgesproken|vrijspraak|aangeklaagd|verdachten|verdenk|arresteer|gearresteerd|dagvaard|gedagvaard|vervolgt|beschuldig|hield[^.\n]{0,80}\baan\b|houdt[^.\n]{0,80}\baan\b|verdenking|aangehouden|aanhouding|aangehouden|vervolg|aangifte|terechtsta|staat terecht|eist|geëist|eis\b|veroordeel|beklaagd|beschuldig|vastgehouden|vastzit|hechtenis|voortvluchtig|uitgeleverd|leveren .* uit|strafbeschikking|gevangenisstraf|celstraf|werkstraf|taakstraf/i;

function zinnen(t: string): string[] {
  // Niet splitsen na initialen zoals "J. Jansen".
  return (t || "").split(/(?<=[.!?])(?<!\b[A-Z]\.)\s+(?=[A-ZÀ-ÖØ-Þ0-9"“‘'])|\n+/u).map((s) => s.trim()).filter(Boolean);
}

function schoonNaam(raw: string): string {
  const w = raw.trim().split(/\s+/);
  while (w.length && GEEN_NAAM.has(w[0])) w.shift();
  while (w.length && (GEEN_NAAM.has(w[w.length - 1]) || new RegExp("^" + PART + "$").test(w[w.length - 1]))) w.pop();
  return w.join(" ");
}

/** Aanvullende zinsbouw: actieve werkwoorden, apposities en een vervolgzin met een voornaamwoord. */
function aanvullendeVerdachte(z: string, voor: string, na: string, volgende: string): boolean {
  const actief = /(?:verdenkt|verdenken|vervolgt|vervolgen|vervolgde|beschuldigt|beschuldigen|beschuldigde|veroordeelt|veroordeelde|veroordeelden|arresteerde|arresteert|arresteerden|dagvaardt|dagvaardde|heeft|hebben|had|hadden|houdt|houden|hield|hielden|pakt|pakte|zoekt|zocht|zochten|legt|legde|brengt|bracht|eist|eiste)\b[^,.;:!?]{0,60}$/i;
  const feit = /verdacht|verdenk|vervolg|aangehouden|aanhouding|arresteer|gearresteerd|beschuldig|veroordeel|dagvaard|gedagvaard|terecht|boete|straf|\baan\b|vastgehouden|opgepakt|schuldig/i;
  // Plaatsen en instellingen na een voorzetsel zijn geen verdachten.
  if (/\b(?:in|op|aan|bij|naar|nabij|langs|richting|binnen|station|straat|plein|wijk|gemeente|provincie|rechtbank|gerechtshof)\s+(?:(?:de|het)\s+)?$/i.test(voor)) return false;
  if (actief.test(voor) && feit.test(z)) {
    if (feit.test(na) || /(?:verdenkt|verdenken|vervolgt|vervolgen|vervolgde|beschuldigt|beschuldigen|beschuldigde|veroordeelt|veroordeelde|arresteerde|arresteert|dagvaardt|dagvaardde)\b/i.test(voor)) return true;
  }
  if (/(?:verdachte(?:n)?|medeverdachte(?:n)?|hoofdverdachte|beklaagde|veroordeelde|voortvluchtige|aangehouden man|aangehouden vrouw)\s*[,:(]\s*$/i.test(voor)) return true;
  if (/^\s*(?:\([^)]*\)\s*)?,?\s*(?:die|welke)\b[^.!?]{0,60}(?:verdacht|aangehouden|vervolgd|veroordeeld|gearresteerd)/i.test(na)) return true;
  // Volgende zin: "Jan Jansen uit Haarlem meldde zich. Hij wordt verdacht van ..."
  if (/^(?:hij|zij|de man|de vrouw|deze man|deze vrouw)\b[^.!?]{0,80}(?:verdacht|aangehouden|vervolgd|veroordeeld|gearresteerd|terecht)/i.test(volgende) && !/slachtoffer|vermist/i.test(z)) return true;
  return false;
}

/** Namen die in de bron bij een verdachte, beklaagde of aangeklaagde horen. */
export function verdachtenNamen(bron: string): string[] {
  const tekst = bron || "";
  if (!VERDACHT_CONTEXT.test(tekst)) return [];
  const namen = new Set<string>();
  const zz = zinnen(tekst);
  for (const [zi, z] of zz.entries()) {
    for (const m of z.matchAll(NAAM)) {
      const raw = m[0];
      const naam = schoonNaam(raw);
      if (!naam) continue;
      const idx = (m.index ?? 0) + Math.max(0, raw.indexOf(naam));
      const voor = z.slice(Math.max(0, idx - 90), idx);
      const na = z.slice(idx + naam.length, idx + naam.length + 90);
      const woorden = naam.split(/\s+/);
      const meerdelig = woorden.length >= 2;
      const initiaal = /^(?:[A-Z]\.)+/.test(naam) || /\s[A-Z]\.$/.test(naam);
      const leeftijd = /^\s*\(\s*\d{1,3}(?:\s*jaar)?\s*\)/.test(na);
      const directVoor = /(?:verdachte(?:n)?|medeverdachte(?:n)?|hoofdverdachte|beklaagde|veroordeelde|voortvluchtige|\d{1,3}-jarige|genaamd|naam|alias|bijgenaamd|tegen|vervolging van|aanhouding van|uitlevering van|zaak van)\s+(?:(?:de|het)\s+)?$/i.test(voor);
      let directNa = /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:uit\s+[^,.;]{1,40}?\s+)?(?:wordt|werd|is|was|blijft|staat|stond|zit|zat|moet|krijgt|kreeg|heeft|had)\b[^.]{0,60}?(?:verdacht|aangehouden|vervolgd|terecht|veroordeeld|vast|schuldig|bekend)/i.test(na);
      if (directNa && /\s+(?:en|maar|terwijl)\s+(?:de politie|het OM|het Openbaar Ministerie|de rechtbank|agenten|een andere|zijn broer|haar broer|zijn zus|haar zus)\b/i.test(na)) {
        const eersteClausule = na.split(/\s+(?:en|maar|terwijl)\s+/i)[0];
        directNa = /(?:verdacht|aangehouden|vervolgd|terecht|veroordeeld|vast|schuldig|bekend)/i.test(eersteClausule);
      }
      // Slachtoffers zijn geen verdachten; behoud hun naam tenzij dezelfde naam elders als verdachte voorkomt.
      const slachtoffer = /(?:slachtoffer|vermoorde|overleden|verdwenen|vermissing van|verdwijning van|dood van|moord op|onderzoek naar|moeder van|vader van|ouders van|familie van)\s+$/i.test(voor);
      const anderSlachtoffer = /(?:slachtoffer|vermoorde|overleden)\s*,\s*$|(?:doodslag op|mishandeling van|geweld tegen|bedreiging van|aanval op|inbraak bij|diefstal bij|aangifte van|namens)\s+$/i.test(voor);
      if ((slachtoffer || anderSlachtoffer) && !directNa) continue;
      // "34-jarige" maakt de naam niet tot verdachte als dezelfde persoon vermist is of getuige is.
      const beschermdePersoon = /(?:vermiste|verdwenen)\s+(?:(?:\d{1,3}-jarige|man|vrouw|jongen|meisje|kind)\s+)*$/i.test(voor)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*)?(?:(?:is|wordt|werd|was|blijft)\s+)?(?:nog\s+)?vermist\b/i.test(na)
        || /(?:getuige(?:n)?)\s+$/i.test(voor)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*)?(?:(?:is|wordt|werd|was)\s+)?(?:als\s+)?(?:een\s+)?getuige\b/i.test(na)
        || /^\s+als\s+getuige\b/i.test(na)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*)?(?:(?:is|wordt|werd|was)\s+)?(?:(?:het|een)\s+)?(?:slachtoffer|overleden|vermoord|gedood)\b/i.test(na)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:deed|doet)\s+aangifte\b/i.test(na);
      // directNa mag niet over "en"/"maar"/"terwijl" heen een latere clausule als verdenking lezen.
      const naClausule = na.split(/\s+(?:en|maar|terwijl)\s+|[,;]/i)[0];
      const directNaClausule = /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:uit\s+[^,.;]{1,40}?\s+)?(?:wordt|werd|is|was|blijft|staat|stond|zit|zat|moet|krijgt|kreeg|heeft|had)\b[^.]{0,60}?(?:verdacht|aangehouden|vervolgd|terecht|veroordeeld|vast|schuldig|bekend)/i.test(naClausule);
      if (beschermdePersoon && !directNaClausule) continue;
      if ((meerdelig || initiaal || leeftijd || directVoor) && (directVoor || directNa || leeftijd)) {
        // Een enkel woord aan het begin van een zin is alleen een naam bij een duidelijke aanwijzing.
        if (!meerdelig && !initiaal && !leeftijd && !/(?:verdachte(?:n)?|medeverdachte|hoofdverdachte|beklaagde|veroordeelde|voortvluchtige|\d{1,3}-jarige|genaamd|alias|bijgenaamd)\s+$/i.test(voor)) continue;
        namen.add(naam);
      } else if ((meerdelig || initiaal) && aanvullendeVerdachte(z, voor, na, zz[zi + 1] || "")) {
        namen.add(naam);
      } else if (meerdelig && VERDACHT_CONTEXT.test(z) && /(?:tegen|van|door|voor)\s+$/i.test(voor) && /verdacht|vervolg|aangifte|eist|geëist|veroordeel|aangehouden|straf/i.test(z)) {
        namen.add(naam);
      }
    }
  }
  // Voorzichtige aanvulling: in een zin over een strafzaak gelden volledige persoonsnamen als verdachten,
  // behalve herkenbare slachtoffers, vermisten, plaatsen en functionarissen. Opsommingen tellen als één groep.
  const strafzin = /verdacht|verdenk|aangehouden|aanhouding|arresteer|gearresteerd|opgepakt|vervolg[dt]|vervolging|beschuldig|aangeklaagd|beklaagd|\bterecht\b|veroordeel|vrijgesproken|dagvaard|gedagvaard|hechtenis|voortvluchtig|straf|celstraf|boete|\beist\b|geëist|aangifte/i;
  for (const z of zz) {
    const kandidaten: { naam: string; start: number; eind: number; beschermd: boolean; persoon: boolean }[] = [];
    for (const m of z.matchAll(NAAM)) {
      const raw = m[0];
      const naam = schoonNaam(raw);
      if (!naam) continue;
      const start = (m.index ?? 0) + Math.max(0, raw.indexOf(naam));
      const voor = z.slice(Math.max(0, start - 90), start);
      const na = z.slice(start + naam.length, start + naam.length + 90);
      const woorden = naam.split(/\s+/);
      const persoon = woorden.length >= 2 || /^(?:[A-Z]\.)+/.test(naam) || /\s[A-Z]\.$/.test(naam);
      const rol = /(?:slachtoffer(?:s)?|vermoorde|overleden|verdwenen|vermiste|vermissing van|verdwijning van|dood van|moord op|doodslag op|mishandeling van|geweld tegen|bedreiging van|aanval op|inbraak bij|diefstal bij|aangifte van|namens|moeder van|vader van|ouders van|familie van|woordvoerder|woordvoerster|officier van justitie|advocaat(?:-generaal)?|advocaat|burgemeester|minister|staatssecretaris|rechter|getuige)\s*,?\s*$/i.test(voor);
      const rolNa = /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*)?(?:is|wordt|werd|was)?\s*(?:vermist|het slachtoffer|slachtoffer|overleden|vermoord|gedood)\b/i.test(na)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:deed|doet)\s+aangifte\b/i.test(na)
        || /^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*)?(?:(?:is|wordt|werd|was)\s+)?(?:als\s+)?(?:een\s+)?getuige\b/i.test(na)
        || /^\s+als\s+getuige\b/i.test(na);
      const plaats = /\b(?:in|op|aan|bij|naar|nabij|langs|richting|binnen|station|straat|plein|wijk|gemeente|provincie|rechtbank|gerechtshof)\s+(?:(?:de|het)\s+)?$/i.test(voor);
      // Appositie bij een slachtoffer of aangever: "de moeder van X Y, Beth Holloway, heeft aangifte gedaan".
      const vorige = kandidaten[kandidaten.length - 1];
      const appositie = !!vorige && vorige.beschermd && /^\s*,\s*$/.test(z.slice(vorige.eind, start)) && !/verdacht|verdenk/i.test(na.slice(0, 30));
      const aangever = /aangifte/i.test(na) && /\b(?:heeft|had)\b[^,]*$/i.test(voor) && !/\btegen\s*$/i.test(voor);
      const instelling = /(?:straat|laan|plein|weg|gracht|park|ziekenhuis|school|universiteit|gemeente|parket|ministerie)$/i.test(naam);
      kandidaten.push({ naam, start, eind: start + naam.length, beschermd: rol || rolNa || plaats || instelling || appositie || aangever, persoon });
    }
    for (const k of kandidaten) {
      if (k.persoon && !k.beschermd && strafzin.test(z)) namen.add(k.naam);
    }
    // "De verdachten Jan Jansen, Piet Pietersen en Kees de Vries"
    let veranderd = true;
    while (veranderd) {
      veranderd = false;
      for (let i = 0; i + 1 < kandidaten.length; i++) {
        const x = kandidaten[i], y = kandidaten[i + 1];
        const tussen = z.slice(x.eind, y.start);
        if (!/^\s*(?:\(\s*\d{1,3}[^)]*\)\s*)?(?:,\s*(?:en|of|alsmede)?|en|of|alsmede|zowel als|&)\s*$/i.test(tussen)) continue;
        if (namen.has(x.naam) && !namen.has(y.naam) && !y.beschermd) { namen.add(y.naam); veranderd = true; }
        else if (namen.has(y.naam) && !namen.has(x.naam) && !x.beschermd && x.persoon) { namen.add(x.naam); veranderd = true; }
      }
    }
  }
  return [...namen].sort((a, b) => b.length - a.length);
}

function naamVarianten(namen: string[]): string[] {
  const v = new Set<string>();
  for (const n of namen) {
    v.add(n);
    const w = n.split(/\s+/);
    if (w.length >= 2) {
      const achternaam = w[w.length - 1];
      if (achternaam.length >= 3 && !/^[A-Z]\.$/.test(achternaam)) v.add(achternaam);
      const voornaam = w[0];
      if (voornaam.length >= 3 && !/^[A-Z]\.$/.test(voornaam) && !GEEN_NAAM.has(voornaam)) v.add(voornaam);
      // tussenvoegsel + achternaam: "van der Sloot"
      let i = w.length - 1;
      while (i > 1 && new RegExp("^" + PART + "$").test(w[i - 1])) i--;
      if (i < w.length - 1) v.add(w.slice(i).join(" "));
    }
  }
  return [...v].sort((a, b) => b.length - a.length);
}

export function anonimiseer(tekst: string, namen: string[]): string {
  if (!tekst || !namen.length) return tekst;
  let t = tekst;
  const varianten = naamVarianten(namen);
  const patroon = (n: string) => new RegExp("(?<![\\p{L}\\p{N}])" + escapeRe(n) + "(?:['’]s)?(?![\\p{L}\\p{N}])", "gu");
  // Eerst de volledige namen van verdachten verwijderen.
  for (const n of varianten) if (namen.includes(n)) t = t.replace(patroon(n), "de verdachte");
  // Andere volledige persoonsnamen blijven staan, ook als ze een voor- of achternaam met een verdachte delen.
  const beschermd: string[] = [];
  let markering = "\uE000";
  while (t.includes(markering)) markering += "\uE000";
  t = t.replace(NAAM, (raw: string) => {
    const naam = schoonNaam(raw);
    const woorden = naam.split(/\s+/);
    if (woorden.length < 2) return raw;
    // "P. Jansen" kan nog steeds de verdachte Piet Jansen zijn.
    const mogelijkVerdachte = namen.some((n) => {
      const v = n.split(/\s+/);
      return woorden[0].includes(".") && woorden[0][0] === v[0][0] && woorden[woorden.length - 1] === v[v.length - 1];
    });
    if (mogelijkVerdachte) return raw;
    const start = Math.max(0, raw.indexOf(naam));
    const token = markering + beschermd.length + "\uE001";
    beschermd.push(naam);
    return raw.slice(0, start) + token + raw.slice(start + naam.length);
  });
  for (const n of varianten) if (!namen.includes(n)) t = t.replace(patroon(n), "de verdachte");
  t = t.replace(new RegExp(markering + "(\\d+)\uE001", "g"), (_m: string, i: string) => beschermd[Number(i)]);
  t = t.replace(/\b(?:de|een)\s+(?:(?:hoofd|mede)?verdachte)\s+de verdachte\b/gi, "de verdachte")
    .replace(/\b(?:hoofd|mede)?verdachte\s+de verdachte\b/gi, "verdachte")
    .replace(/\bde verdachte(?:\s+de verdachte)+\b/gi, "de verdachte");
  return t.replace(/(^|[.!?]\s+)de verdachte\b/g, "$1De verdachte");
}

const SCHULD_WOORDEN: [RegExp, string][] = [
  [/\b(?:mede)?daders\b/gi, "verdachten"],
  [/\b(?:mede)?dader\b/gi, "verdachte"],
  [/\bmoordenaars\b/gi, "verdachten"],
  [/\bmoordenaar(?:ster)?\b/gi, "verdachte"],
  [/\bverkrachters\b/gi, "verdachten"],
  [/\bverkrachter\b/gi, "verdachte"],
  [/\binbrekers\b/gi, "verdachten"],
  [/\binbreker\b/gi, "verdachte"],
  [/\bovervallers\b/gi, "verdachten"],
  [/\bovervaller\b/gi, "verdachte"],
  [/\boplichters\b/gi, "verdachten"],
  [/\boplichter\b/gi, "verdachte"],
  [/\bdieven\b/gi, "verdachten"],
  [/\bdief\b/gi, "verdachte"],
  [/\bbrandstichters\b/gi, "verdachten"],
  [/\bbrandstichter\b/gi, "verdachte"],
];

export function zonderSchuld(tekst: string): string {
  let t = tekst || "";
  for (const [re, naar] of SCHULD_WOORDEN) {
    t = t.replace(re, (m: string) => m[0] === m[0].toUpperCase() ? naar[0].toUpperCase() + naar.slice(1) : naar);
  }
  return t;
}

/** Een bewering dat iemand het feit zeker heeft gepleegd, zonder voorbehoud of rechterlijke veroordeling. */
export function steltSchuldVast(tekst: string): boolean {
  for (const z of zinnen(tekst || "")) {
    const hardPatroon = /\b(?:vermoordde|vermoordden|verkrachtte|verkrachtten|pleegde|pleegden|stal|stalen|beroofde|beroofden)\b|\b(?:heeft|hebben|had|hadden)\b[^.!?]{0,80}\b(?:gepleegd|vermoord|verkracht|gestolen|beroofd|neergestoken|doodgeschoten)\b|\b(?:is|zijn|was|waren)\s+(?:de\s+)?schuldig\b|\bschuldig aan\b/i;
    if (!hardPatroon.test(z)) continue;
    const voorbehoudWoord = /\b(?:zou|zouden|vermoedelijk|mogelijk|waarschijnlijk|verdacht|verdenkt|verdenken|verdenking|volgens het OM|eist|geëist|beschuldig\w*|wie)\b/i;
    const rechterPatroon = /\b(?:rechtbank|gerechtshof|hof|rechter)\b[^.!?]{0,100}\b(?:veroordeelde|veroordeelt|oordeelde|achtte|bewezen)\b|\b(?:is|zijn|werd|werden)\b[^.!?]{0,40}\bveroordeeld\b/i;
    // Een veroordeling geldt alleen voor de persoon over wie de rechter oordeelde.
    // Een voorbehoud beschermt alleen de schuldbewering in hetzelfde zinsdeel.
    const delen: { tekst: string; kommaVoor: boolean }[] = [];
    const scheiding = /\s+(?:en|maar|terwijl)\s+|([,;])/gi;
    let last = 0;
    let kommaVoor = false;
    for (const m of z.matchAll(scheiding)) {
      delen.push({ tekst: z.slice(last, m.index), kommaVoor });
      kommaVoor = m[1] === ",";
      last = (m.index ?? 0) + m[0].length;
    }
    delen.push({ tekst: z.slice(last), kommaVoor });
    for (let i = 0; i < delen.length; i++) {
      const d = delen[i].tekst;
      if (!hardPatroon.test(d)) continue;
      const feit = hardPatroon.exec(d)!;
      if (voorbehoudWoord.test(d) || /\bof\b/i.test(d.slice(0, feit.index))) continue;
      if (rechterPatroon.test(d)) continue;
      const veroordeeldEerder = delen.slice(0, i).some((v) => rechterPatroon.test(v.tekst));
      if (veroordeeldEerder && /^\s*(?:hij|zij|ze|zij beiden|de man|de vrouw|de veroordeelde)\b/i.test(d)) continue;
      // "zou, volgens ..., hebben neergestoken": ingelaste komma, geen nieuw zinsdeel.
      let ingelast = false;
      if (delen[i].kommaVoor && !/^\s*(?:hij|zij|ze|die|deze|de man|de vrouw|de verdachte)\b/i.test(d)) {
        for (let j = i - 1; j >= 0 && delen[j + 1].kommaVoor; j--) {
          if (/\b(?:zou|zouden)\b/i.test(delen[j].tekst)) { ingelast = true; break; }
        }
      }
      if (!ingelast) return true;
    }
  }
  return false;
}

// ---------- NVWA en IGJ: product, batch, risico en advies ----------
const VEILIG_LABEL = /^(?:product(?:naam|en)?|merk|artikel(?:nummer)?|batch(?:nummer|nummers|code)?|lot(?:nummer|nummers)?|charge(?:nummer)?|serie(?:nummer|nummers)?|streepjescode|ean|ten minste houdbaar tot|te gebruiken tot|tht|tgt|houdbaar\w*|verkoop\w*|risico|gevaar|advies|wat moet u doen|wat kunt u doen)\b/i;

export function isWaarschuwing(titel: string, artikel: string[]): boolean {
  const t = titel + " " + artikel.slice(0, 3).join(" ");
  return /waarschuw|terugroep|terugroepactie|recall|veiligheidswaarschuwing|uit voorzorg|haal\w* .* uit de handel/i.test(t) || artikel.some((a) => VEILIG_LABEL.test(a));
}

/** Exacte veiligheidsinformatie uit NVWA/IGJ. Bij een waarschuwing blijft de volledige artikeltekst als veiligheidsinformatie staan. */
export function veiligheidsDetails(titel: string, artikel: string[]): string[] {
  if (!isWaarschuwing(titel, artikel)) {
    return artikel.flatMap((a) => zinnen(a)).filter((z) => VEILIG_LABEL.test(z) || /\b(?:batch\w*|lotnummer\w*|charge\w*|serienummer\w*)\b/i.test(z));
  }
  return [...new Set(artikel.filter((a) => a !== ONVOLLEDIG && !/^Om welk(?:e)? product(?:en)? gaat het\??$/i.test(a) && !/^Zie ook:/i.test(a)))];
}

// ---------- Toepassen op AI-samenvattingen ----------
export function regelVoor(url: unknown): Regel | undefined {
  return primairVan(url);
}

export function regelNaam(r: Regel): string {
  return r.volgens;
}

function heeftToeschrijving(t: string, r: Regel): boolean {
  if (r.id === "haarlem") return /\bgemeente(?:\s+Haarlem)?\b|\bHaarlemse gemeente\b|\bburgemeester\b|\bcollege\b/i.test(t);
  return r.alias.test(t);
}

export function schrijfToe(t: string, r: Regel): string {
  if (!t || heeftToeschrijving(t, r)) return t;
  const n = regelNaam(r);
  if (r.partij) return "Volgens " + n + ": " + t;
  return n[0].toUpperCase() + n.slice(1) + " meldt: " + t;
}

export function promptRegels(r: Regel, gemengd = false): string {
  const voorwaarden = "Behoud bij geld en wetgeving de essentiële voorwaarden en beperkingen uit de bron, zoals voor wie de regel geldt, termijnen, drempels en uitzonderingen.";
  if (r.partij) {
    return "Dit is een standpunt van " + r.volgens + " uit een Kamerstuk, geen vaststaand feit. Noem " + r.volgens + " in kop, ai en samenvatting en schrijf toegeschreven, bijvoorbeeld '" + r.partij + " vindt ...' of '" + r.partij + " vraagt ...'. Schrijf alleen wat de partij volgens de tekst zelf zegt, vraagt of voorstelt; neem haar beweringen niet als feit over en voeg geen oordeel toe. " + voorwaarden;
  }
  const regels = gemengd ? ["Een deel van dit bericht komt van " + regelNaam(r) + "; schrijf wat van daar komt aan " + regelNaam(r) + " toe."] : [
    "Schrijf beweringen toe aan " + regelNaam(r) + ", bijvoorbeeld met 'Volgens " + regelNaam(r) + " ...' of '" + regelNaam(r) + " meldt ...'. Doe dit in ai én samenvatting. Suggereer geen instemming of samenwerking.",
    "Als dit alleen een vacature, interne mededeling, agenda, promotie of droge administratieve mededeling zonder nieuwswaarde is, geef dan \"nieuwswaarde\": false.",
  ];
  if (r.id === "rechtspraak") {
    regels.push("Schrijf wat de rechter in deze uitspraak oordeelde; hoger beroep kan nog mogelijk zijn. Noem geen namen en neem pseudoniemen zoals [naam] niet over.");
  }
  if (r.id === "afm" || r.id === "ap") {
    regels.push("Laat bij waarschuwingen en regels over geld, gezondheid of persoonsgegevens de voorwaarden, uitzonderingen, bedragen en het advies niet weg.");
  }
  if (r.gedeeld) regels.push(voorwaarden);
  if (r.straf) {
    regels.push("Een verdachte is geen dader. Noem niemand dader en stel schuld niet vast als feit. Noem nooit namen of initialen van verdachten; schrijf 'de verdachte'.");
  }
  if (r.id === "nvwa" || r.id === "igj") {
    regels.push("Laat bij waarschuwingen nooit het product, de batch of het lotnummer, het risico en het advies weg. Neem nummers exact over.");
  }
  if (r.id === "cbs") regels.push("Schrijf een eigen samenvatting; neem geen volledige alinea's over.");
  return regels.join(" ");
}

export function aanvullingVoor(url: string, titel: string, artikel: string[]): string[] {
  const r = regelVoor(url);
  if (!r) return [];
  if (r.id === "nvwa" || r.id === "igj") return veiligheidsDetails(titel, artikel);
  if (r.id === "afm" && GELD_WAARSCHUWING.test(titel)) return artikel.filter((a) => a !== ONVOLLEDIG);
  return [];
}

/** Controleer en herstel een samenvatting. null = niet publiceren.
 *  `gemengd`: nieuws met deze bron erbij; dezelfde regels, maar niet het hele bericht aan de bron toeschrijven. */
export function pasRegelsToe<T extends TekstSom>(som: T, url: string, bron: string, artikel: string[] = [], titel = "", gemengd = false): T | null {
  const r = regelVoor(url);
  if (!r) return som;
  const uit = { ...som, punten: [...(som.punten || [])] };
  if (r.straf) {
    const namen = verdachtenNamen(bron);
    const fix = (t: string) => zonderSchuld(anonimiseer(t || "", namen));
    uit.kop = fix(uit.kop);
    uit.ai = fix(uit.ai);
    uit.samenvatting = fix(uit.samenvatting);
    uit.punten = uit.punten.map(fix);
    const teksten = [uit.kop, uit.ai, uit.samenvatting, ...uit.punten];
    if (teksten.some((t) => steltSchuldVast(t))) return null;
    // Ook namen die alleen in de uitvoer als verdachte worden herkend, mogen niet door.
    if (teksten.some((t) => verdachtenNamen(t).length > 0)) return null;
  }
  if (r.partij && uit.kop && !r.alias.test(uit.kop)) uit.kop = r.partij + ": " + uit.kop;
  if (!gemengd) {
    uit.ai = schrijfToe(uit.ai, r);
    uit.samenvatting = schrijfToe(uit.samenvatting, r);
  }
  if (r.gedeeld && (artikel.includes(ONVOLLEDIG) || artikel.includes(AUTEURSRECHT))) return null;
  if (r.id === "nvwa" || r.id === "igj" || (r.id === "afm" && GELD_WAARSCHUWING.test(titel))) {
    if (!artikel.length || artikel.includes(ONVOLLEDIG) || artikel.includes(INGEKORT)) return null;
  }
  const aanvulling = aanvullingVoor(url, titel, artikel.length ? artikel : [bron]);
  if (aanvulling.length) uit.aanvulling = aanvulling;
  else delete uit.aanvulling;
  return uit;
}
