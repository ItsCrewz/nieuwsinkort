// Strenge artikelmatching; de UI levert uitsluitend verse YouTube API-records aan.
import type { Item, Video } from "./types";
import { youtubeId } from "./slug";
import { veiligeUrl } from "./url";
import { primairVan } from "./primaire-bronnen";

// ---- Matching -------------------------------------------------------------------------------------------------

const VENSTER = 30 * 36e5; // artikel en video hooguit 30 uur uit elkaar
const MIN_PUNTEN = 4;

// Woorden zonder onderscheidend vermogen (0 punten, tellen ook niet als gedeeld): functiewoorden, nieuwsroutine, functietitels en kanaalnamen.
const GENERIEK = new Set(("de het een van voor met bij naar over door als dat dit deze die ook niet maar nog wel meer geen zijn wordt worden heeft hebben waar zegt volgens kan moet gaat ging komt eerste tweede nieuwe nieuws video beelden live nederland nederlandse mensen mannen vrouwen politie brand ongeluk man vrouw kind kinderen jaar jaren procent miljoen miljard euro week weken maand dagen vandaag gisteren morgen afgelopen tegen onder tussen vanwege tijdens nadat voordat omdat meest alle alles werd werden zich hun hij zij haar wereld land gemeente stad groot grote kleine laat later waarom hoe wat wie wanneer " +
  "burgemeester minister premier president coach trainer directeur voorzitter geeft maakt krijgt doet brengt neemt toont zegt vertelt reageert correspondent verslaggever reporter redacteur presentator analyse reactie update special interview uitleg " +
  "youtube shorts stories journaal nos rtl nieuwsuur eenvandaag ").split(" "));
// Veelvoorkomende eigennamen en plaatsen: tellen maar voor 1 punt (veel losse verhalen delen ze).
const ZWAK = new Set("trump nederland amsterdam rotterdam utrecht haag europa amerika rusland oekraine china israel gaza ajax feyenoord psv verstappen kabinet tweede kamer".split(" "));
// Lichte normalisatie van werkwoordsvormen en synoniemen naar één begrip (VS = Amerika, aanval = aangevallen).
const BEGRIP: [RegExp, string][] = [
  [/^(?:vs|usa|amerika\w*)$/, "amerika"], // niet "verenigde" (Verenigd Koninkrijk, Emiraten) of "trumps"
  [/^(?:\w*aanval(?:len|s\w*)?|aangevallen)$/, "aanval"], // niet "aanvaller" (voetbal)
  [/^cuba\w*$/, "cuba"],
  [/^(?:omgekomen|overleden|gedood|doden|dode|dood|overlijdt|omgebracht)$/, "dood"],
  [/^(?:aangehouden|aanhouding|gearresteerd|arrestatie|opgepakt)$/, "arrestatie"],
];
// Begrippen die zelf weinig zeggen maar samen met een naam bewijs vormen: 1 punt.
const BEGRIPPUNT = new Set(["amerika", "aanval", "dood", "arrestatie"]);
// Begrippen die zelf een gebeurtenis benoemen: één gedeeld exemplaar in kop én videotitel volstaat als bewijs van dezelfde gebeurtenis.
const GEBEURTENIS = new Set(["aanval", "dood", "arrestatie"]);

// Tegengestelde gebeurtenissen: staat het ene woord in de artikelkop en het andere in de videotitel (zonder dat het woord van de ander ook voorkomt), dan zijn het verschillende verhalen.
const TEGEN: [RegExp, RegExp][] = [
  [/^(?:geeft|speelt|houdt|doorgaat)$/, /^(?:annuleert|afgelast|afgezegd|annulering)$/],
  [/^(?:opent|open|geopend|opening|openen)$/, /^(?:sluit|sluiten|gesloten|sluiting|dicht)$/],
  [/^(?:wint|winnaar|gewonnen|won|zege|overwinning)$/, /^(?:verliest|verloren|verloor|nederlaag)$/],
  [/^(?:stijgt|stijging|gestegen|hoger)$/, /^(?:daalt|daling|gedaald|lager)$/],
  [/^(?:benoemd|benoeming|aangesteld)$/, /^(?:ontslagen|ontslag|opgestapt|aftreden|treedt)$/],
  [/^(?:gered|redt|overleeft|overleefd)$/, /^(?:verdronken|verdrinkt|omgekomen|overleden)$/],
  [/^(?:schuldig|veroordeeld)$/, /^(?:vrijgesproken|vrijspraak|onschuldig)$/],
  [/^(?:akkoord|overeenkomst)$/, /^(?:ruzie|breuk|mislukt|strandt|afgewezen)$/],
  [/^(?:vertrekt|vertrek)$/, /^(?:blijft|verlengt|verlenging)$/],
];
const vouw = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const stam = (w: string) => {
  let v = vouw(w).replace(/['’-]+$/, "").replace(/['’]s$/, "");
  for (const [re, b] of BEGRIP) if (re.test(v)) return b;
  if (v.length > 6 && v.endsWith("en")) v = v.slice(0, -2);
  return v;
};

type Woorden = { alle: Set<string>; namen: Set<string> };
/** Woorden (≥4 tekens, of een bekend begrip) en eigennamen (hoofdletter midden in de zin, of acroniem van ≥3 hoofdletters). */
function woorden(tekst: string): Woorden {
  const alle = new Set<string>(), namen = new Set<string>();
  for (const m of tekst.matchAll(/[\p{L}][\p{L}'’-]*/gu)) {
    const w = m[0], i = m.index ?? 0;
    const v = stam(w);
    const vooraan = i === 0 || /[.!?:;‘“"'(]\s*$/.test(tekst.slice(Math.max(0, i - 3), i)) ;
    // zinsbegin telt als naam bij acroniem of voornaam+achternaam ("Mark Rutte bezoekt…"), anders is het gewoon een hoofdletter door de positie
    const hoofd = /^\p{Lu}/u.test(w) && (!vooraan || /^\p{Lu}{3,}$/u.test(w) || /^\s+\p{Lu}/u.test(tekst.slice(i + w.length, i + w.length + 2)));
    if (w.length >= 3 && hoofd && !GENERIEK.has(v)) namen.add(v);
    if ((v.length >= 4 || BEGRIPPUNT.has(v)) && !GENERIEK.has(v)) alle.add(v);
    if (/^\p{Lu}{3,}$/u.test(w)) alle.add(v);
  }
  return { alle, namen };
}

const tokens = (t: string) => new Set([...t.matchAll(/[\p{L}]+/gu)].map((m) => vouw(m[0])));
function tegenstrijdig(kop: string, titel: string): boolean {
  const a = tokens(kop), b = tokens(titel), heeft = (t: Set<string>, re: RegExp) => [...t].some((w) => re.test(w));
  return TEGEN.some(([x, y]) => (heeft(a, x) && heeft(b, y) && !heeft(a, y) && !heeft(b, x)) || (heeft(a, y) && heeft(b, x) && !heeft(a, x) && !heeft(b, y)));
}

// Voor de inhoudscontrole blijven korte werkwoorden en ontkenningen behouden.
const INHOUD_STOP = new Set("de het een van voor met bij naar over door als dat dit deze die ook maar nog wel meer zijn wordt worden heeft hebben waar volgens onder tussen vanwege tijdens nadat voordat omdat alle zich hun hij zij haar in op te en om tot uit aan is was er eerste nieuwe beelden video correspondent verslaggever burgemeester minister premier president nieuws rtl nos zegt meldt vertelt vaker".split(" "));
// Vraag- en hulpwoorden tellen niet als bewijs dat twee koppen over hetzelfde gaan.
const LEEG = new Set("wat wil waarom hoe wie kan kunnen moet gaat".split(" "));
// Een videokop mag "problemen" zeggen waar de artikelkop de verstoring concreet noemt, niet andersom.
const STORING = /^(?:problemen|probleem|storing|storingen)$/;
const VERSTOORD = /^(?:offline|uitval|cyberincident|cyberincidenten|problemen|probleem|storing|storingen)$/;
const LAND = /^(?:nederland|belgi|duits|frans|brits|amerika|spaans|italiaans|chines|russisch)/;
const zinvorm = (s: string) => s.replace(/['’]s(?!\p{L})/gu, "")
  .replace(/\b(?:maakt|maken) zich zorgen\b/gi, "bezorgd")
  // alleen bij een vergadering is "houdt" inhoudsloos
  .replace(/\bhoud(?:t|en)\s+(?=(?:een\s+)?(?:spoedzitting|spoedvergadering|zitting|vergadering|persconferentie)\b)/gi, "");
/** Woordvorm voor vergelijking: enkelvoud/meervoud, "gebruikt/gebruiken" en enkele vaste synoniemen. */
function vorm(w: string): string {
  if (/^nederland(?:s|se)?$/.test(w)) return "nederland";
  if (/^ortho(?:dontist|dontisten)?$/.test(w)) return "orthodontist";
  if (/^(?:bezorgd|zorgen)$/.test(w)) return "zorg";
  const v = stam(w);
  if (v !== w) return v;
  if (v.length >= 5 && v.endsWith("en")) return v.slice(0, -2);
  if (v.length >= 6 && /[st]$/.test(v)) return v.slice(0, -1);
  return v;
}
const inhoud = (s: string) => [...zinvorm(s).matchAll(/\p{L}+/gu)].map((m) => vouw(m[0])).filter((w) => !INHOUD_STOP.has(w));
const ontkent = (w: string[]) => w.some((x) => /^(?:niet|geen|nooit|zonder)$/.test(x));
/** De videokop zonder kanaalsuffix, tweede vraag en (niet ontkennend) afsluitend citaat. */
function hoofdtitel(titel: string): string {
  const hoofd = titel.split(/\s+[|]\s+|\s+en\s+(?=wie\b)/i)[0];
  const zonder = hoofd.replace(/:\s*['‘"“].*['’"”]\s*$/, "");
  return ontkent(inhoud(hoofd.slice(zonder.length))) ? hoofd : zonder;
}
/** `gedekt` > 0: de videokop beweert niets dat niet in de artikelkop staat, met dezelfde volgorde. */
function inhoudPast(item: Artikel, titel: string): { past: boolean; gedekt: number } {
  const kopRuw = inhoud(item.kop), titelRuw = inhoud(hoofdtitel(titel));
  const nee = { past: false, gedekt: 0 };
  if (ontkent(kopRuw) !== ontkent(titelRuw)) return nee;
  const a = kopRuw.map(vorm), verstoord = kopRuw.some((w) => VERSTOORD.test(w));
  const b = titelRuw.map((w) => verstoord && STORING.test(w) ? "storing" : vorm(w));
  const kop = new Set(verstoord ? [...a, "storing"] : a), video = new Set(b);
  if (!video.size) return nee;
  // Alleen een land mag uit de rest van het artikel komen, en niet als de kop zelf een land noemt.
  const tekst = new Set(inhoud([item.ai, item.samenvatting, ...(item.punten || [])].filter(Boolean).join(" ")).map(vorm));
  const kopLand = a.some((w) => LAND.test(w));
  const extra = [...video].filter((w) => !kop.has(w) && !(LAND.test(w) && tekst.has(w) && !kopLand));
  // Containment is veilig bij een kortere titel. Bij twee verschillende claims wijzen
  // eigen inhoudswoorden aan beide kanten op onzekerheid, ook bij zeer hoge overlap.
  if (extra.length) return { past: a.every((w) => video.has(w)), gedekt: 0 };
  const gelijk = video.size >= 4 && kop.size === video.size && [...video].every((w) => kop.has(w));
  const delen = [...video].filter((w) => kop.has(w) && !LEEG.has(w));
  // Alleen dezelfde persoon en plaats is geen gebeurtenis: minstens twee gedeelde woorden zijn geen naam.
  const namen = new Set([...woorden(item.kop).namen, ...woorden(titel).namen].map(vorm));
  const zaak = delen.filter((w) => !namen.has(w)).length;
  // Volgorde bewaakt de rolverdeling ("man bijt hond"); in een lijdende zin verhuist alleen het deelwoord naar achteren.
  const lijdend = /\bword(?:t|en)\b/i.test(titel);
  let vanaf = 0;
  const opVolgorde = b.every((w, i) => {
    if (!kop.has(w) || w === "storing" || (lijdend && i === b.length - 1)) return true;
    const j = a.indexOf(w, vanaf);
    vanaf = j + 1;
    return j >= 0;
  });
  return { past: true, gedekt: opVolgorde && (gelijk || (delen.length >= 3 && zaak >= 2)) ? delen.length : 0 };
}

// Deelnemers in een andere volgorde draaien de gebeurtenis om ("Ajax verslaat Feyenoord"). Een plaats na in/bij/te/uit is geen deelnemer.
function andereVolgorde(kop: string, titel: string): boolean {
  const lees = (s: string) => {
    const r = new Map<string, { hoofd: boolean; plaats: boolean }>();
    for (const m of s.matchAll(/\p{L}[\p{L}'’]*/gu)) {
      const v = stam(m[0]);
      if (!r.has(v)) r.set(v, { hoofd: /^\p{Lu}/u.test(m[0]), plaats: /(?:^|\s)(?:in|bij|te|uit)\s+$/i.test(s.slice(0, m.index)) });
    }
    return r;
  };
  const a = lees(kop), b = lees(titel);
  // "uit X" in de ene kop en "op X" in de andere: herkomst en doelwit zijn omgedraaid.
  const na = (s: string, voor: string) => [...s.matchAll(new RegExp(`(?<!\\p{L})(?:${voor})\\s+(\\p{Lu}[\\p{L}'’]*)`, "giu"))].map((m) => stam(m[1]!)).filter((v) => !GENERIEK.has(v));
  const omgekeerd = (x: string, y: string) => { const doel = new Set(na(y, "op|tegen")); return na(x, "uit|vanuit").some((v) => doel.has(v)); };
  if (omgekeerd(kop, titel) || omgekeerd(titel, kop)) return true;
  const deelt = (v: string) => {
    const x = a.get(v), y = b.get(v);
    return !!x && !!y && (x.hoofd || y.hoofd) && !x.plaats && !y.plaats && !GENERIEK.has(v) && !STORING.test(v) && v !== "problem" && (v === "amerika" || !BEGRIPPUNT.has(v));
  };
  return [...a.keys()].filter(deelt).join(" ") !== [...b.keys()].filter(deelt).join(" ");
}

type Artikel = Pick<Item, "kop" | "ai" | "t"> & Partial<Pick<Item, "samenvatting" | "punten" | "bronnen">>;
// Strafzaken: de titel mag niets noemen dat niet in de (geanonimiseerde) artikeltekst staat, dus ook geen naam van een verdachte.
const STRAFZAAK = /verdacht|veroordeel|beklaagd|celstraf|gevangenisstraf|werkstraf|taakstraf|\bge[eë]ist\b|\beist\b|openbaar ministerie|officier van justitie|\bcel\b|\btbs\b|vrijgesproken|vrijspraak|rechtbank|gerechtshof|rechtszaak|aangehouden|aanhouding|gearresteerd|arrestatie|opgepakt|vervolg(?:t|d|ing)\b/i;
function onthultNaam(item: Artikel, titel: string): boolean {
  const tekst = [item.kop, item.ai, item.samenvatting, ...(item.punten || [])].filter(Boolean).join(" ");
  const om = item.bronnen?.some((b) => primairVan(b?.href)?.id === "om");
  if (!om && ![tekst, titel].some((s) => STRAFZAAK.test(s) || /\bOM\b/.test(s))) return false;
  const bekend = tokens(tekst);
  return [...tokens(titel)].some((w) => !bekend.has(w) && !INHOUD_STOP.has(w));
}

/** Score voor een video bij een artikel; 0 als de kandidaat niet streng genoeg past. De beschrijving van de video (ai) is aanvullend bewijs voor namen en begrippen (half gewicht). */
export function videoScore(item: Artikel,v: Pick<Video, "titel" | "t"> & { ai?: string }): number {
  if (typeof item.t !== "number" || typeof v.t !== "number" || Math.abs(item.t - v.t) > VENSTER) return 0;
  const inh = inhoudPast(item, v.titel);
  if (!inh.past || tegenstrijdig(item.kop, v.titel)) return 0;
  if (andereVolgorde(item.kop, v.titel) || onthultNaam(item, v.titel)) return 0;
  const art = woorden(`${item.kop}. ${item.ai || ""}`), kop = woorden(item.kop), vid = woorden(v.titel);
  // Dezelfde uitslag bij andere deelnemers is een ander verhaal; beschrijvingen mogen dit niet repareren.
  if (kop.namen.size && vid.namen.size && ![...kop.namen].some((w) => vid.namen.has(w))) return 0;
  // Een gedeelde plaats mag verschillende voornaam-achternaamparen niet verbinden.
  const personen = (s: string) => [...s.matchAll(/\b\p{Lu}[\p{L}’-]+\s+\p{Lu}[\p{L}’-]+/gu)].flatMap((m) => m[0].split(/\s+/).map(stam).filter((w) => !GENERIEK.has(w)));
  const aNamen = personen(item.kop);
  if (aNamen.length && vid.namen.size && !aNamen.some((w) => vid.alle.has(w))) return 0;
  const beschr = woorden(typeof v.ai === "string" ? v.ai : "");
  // een naam telt als eigennaam als hij in een van beide teksten zo is geschreven (Trump: begin van de titel)
  const naam = (w: string) => art.namen.has(w) || vid.namen.has(w) || beschr.namen.has(w);
  const waarde = (w: string) => ZWAK.has(w) ? 1 : naam(w) ? 2 : BEGRIPPUNT.has(w) ? 1 : w.length >= 7 ? 1 : w.length >= 5 ? 0.5 : 0;
  let punten = 0, gedeeld = 0, inKop = false, inTitel = false, handeling = 0, gebeurtenis = false;
  for (const w of vid.alle) {
    if (!art.alle.has(w)) continue;
    gedeeld++; inTitel = true;
    if (kop.alle.has(w)) {
      inKop = true;
      // gedeelde namen en plaatsen bewijzen niet dat het om dezelfde gebeurtenis gaat: tel gewone woorden (zaak, handeling) apart
      if (GEBEURTENIS.has(w)) gebeurtenis = true;
      else if (!naam(w) && !BEGRIPPUNT.has(w)) handeling++;
    }
    punten += waarde(w);
  }
  // beschrijving: alleen woorden die de titel niet al gaf, en alleen als ze in de artikelkop staan of in de artikeltekst als naam/begrip
  for (const w of beschr.alle) {
    if (vid.alle.has(w) || !art.alle.has(w)) continue;
    const p = waarde(w) / 2;
    if (p <= 0) continue;
    gedeeld++; punten += p;
  }
  const kopOverlap = [...kop.alle].filter((w) => vid.alle.has(w)).length;
  const bijnaGelijk = kopOverlap >= 4 && kopOverlap / Math.max(kop.alle.size, vid.alle.size) >= 0.85;
  if (inh.gedekt) return Math.max(punten, MIN_PUNTEN + inh.gedekt);
  // dezelfde gebeurtenis: vrijwel dezelfde inhoudelijke kop, een gedeeld gebeurtenisbegrip in kop en titel, of minstens twee gedeelde gewone woorden in kop en titel
  return inTitel && gedeeld >= 2 && inKop && (bijnaGelijk || gebeurtenis || handeling >= 2) && punten >= MIN_PUNTEN ? punten : 0;
}

/** Beste passende video (of null); liever missen dan een andere gebeurtenis tonen. */
export function vindVideo<T extends Pick<Video, "titel" | "t" | "href"> & { embed?: string; ai?: string }>(item: Item, filmpjes: T[] | undefined): T | null {
  if (!Array.isArray(filmpjes) || !item || typeof item.kop !== "string") return null;
  let beste: T | null = null, hoog = 0;
  for (const v of filmpjes) {
    if (!v || typeof v.titel !== "string") continue;
    const yt = youtubeId(v.embed || "") || youtubeId(v.href);
    if (!yt || !veiligeUrl(v.href)) continue; // alleen embedbare YouTube-filmpjes
    const s = videoScore(item, v);
    if (s > hoog) { hoog = s; beste = v; }
  }
  return beste;
}
