import { ams } from "./tijd";
import { normLink } from "./linknorm";

// Alleen herkenbare feiten, geen algemene tekstgelijkenis. Onbekende feiten blijven los.
// Dezelfde namen zijn geen gebeurtenis: ieder schema eist ook handeling/object/context.
type Kaart = {
  kop?: string; ai?: string; samenvatting?: string; cat?: string; t?: number; tijd?: string;
  bronnen?: { site: string; href: string }[]; beeld?: string; beelden?: string[];
  punten?: string[]; meer?: string; ruw?: boolean;
  /** Bewaar veto-context bij serialisatie tussen runs; geen extra matchbewijs. */
  feitContext?: string[];
};
type Feit = { dag: string; sleutel: string; context: string[] };
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-–—]/g, " ").replace(/\s+/g, " ").trim();
const land = (s: string) => {
  const landen = [
    /\b(?:vs|verenigde staten|amerika(?:ans\w*)?)\b/.test(s) ? "vs" : "",
    /\bcanad(?:a|ees|ese|ezen)\b/.test(s) ? "canada" : "",
  ].filter(Boolean);
  return landen.length === 1 ? landen[0] : "";
};
const namen = (s: string) => [...s.normalize("NFC").matchAll(/\b\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)+/gu)]
  .map((m) => norm(m[0]).replace(/^(?:(?:de|het|nieuwe|media|rapper) )+/, ""))
  .filter((n) => n.split(" ").length >= 2).sort();
const plaats = (s: string) => [...s.matchAll(/\b(?:in|te)\s+(\p{Lu}[\p{L}]+(?:[- ]\p{Lu}[\p{L}]+)*)/gu)].map((m) => norm(m[1]));
const uniek = (s: string[]) => [...new Set(s)].sort();

/** Eén ondubbelzinnig feitenprofiel per kaart; een overzicht met meerdere feiten is geen brug. */
function feit(i: Kaart): Feit | undefined {
  if (!i || typeof i !== "object" || !Number.isFinite(i.t) || !i.t || !Number.isFinite(new Date(i.t).getTime()) || typeof i.kop !== "string" || !i.kop) return;
  const kop = norm(i.kop), tekst = norm(`${i.kop} ${i.ai || ""} ${i.samenvatting || ""}`);
  const sleutels: string[] = [], context: string[] = Array.isArray(i.feitContext) ? i.feitContext.filter((x) => typeof x === "string") : [];
  const voeg = (s: string) => sleutels.push(s);
  // Een nieuwe serie over een benoemd werk; castnieuws, een film, volgend seizoen of
  // een productieprobleem is een ander feit dan de première/recensie van die serie.
  if (/\bserie\b/.test(kop) && /\bnieuwe?\b|\beerste seizoen\b/.test(tekst) &&
      !/\b(?:overleden|overlijdt|overlijden|ontslag|stopt|geannuleerd|uitgesteld|tweede|derde|seizoen [2-9])\b/.test(tekst)) {
    if (/\b(?:cast|acteur\w*|actrice\w*|interview|opnames?|trailer)\b/.test(kop)) return;
    const werken = namen(i.kop);
    if (werken.length === 1) voeg(`serie-premiere|${werken[0]}`);
  }
  // Woningbrand: zowel type gebouw als plaats in de kop. Straatnamen zijn een veto,
  // geen vervanging voor de plaats. Een brand naast een woning hoort er niet bij.
  if (/\b(?:brand|woningbrand)\b/.test(kop) && /\b(?:woning\w*|huizen|bovenwoning\w*)\b/.test(kop) &&
      !/\b(?:naast|nabij|dreigt|voorkomen|oefening)\b/.test(kop)) {
    const plaatsen = uniek(plaats(i.kop));
    const meerdere = /\b(?:meerdere|verschillende|[2-9]|twee|drie|vier|vijf|zes|zeven|acht|negen) (?:huizen|woningen)\b/.test(kop);
    // Een los huis op dezelfde plaats is niet automatisch dit woningblok.
    if (plaatsen.length === 1 && meerdere) voeg(`woningbrand|${plaatsen[0]}|meerdere-woningen`);
    for (const m of tekst.matchAll(/\b([a-z]+(?:straat|laan|weg|plein))\b/g)) context.push(`straat:${m[1]}`);
  }
  // Uitzonderlijk vroege pollen met kerst: niet ieder bericht over hooikoorts.
  if (/\bhooikoorts\b/.test(kop) && /\bkerst\w*\b/.test(tekst) &&
      /\b(?:elzenpollen|pollenseizoen|pollenallergie|bloeien|bloei)\b/.test(tekst) &&
      /\b(?:vroeg\w*|eerder|record\w*)\b/.test(tekst) &&
      !/\b(?:medicijn\w*|behandeling|vaccin\w*)\b/.test(kop)) voeg("hooikoorts|kerst|vroege-bloei");
  // Contant-geldtekort bij banken na overheidsadvies, met hetzelfde land.
  if (/\btekort\b/.test(kop) && /\bcontant geld\b/.test(kop) && land(kop) &&
      /\bbank\w*\b/.test(tekst) && /\boverheid\b/.test(tekst) &&
      /\b(?:advies|adviseerde|waarschuw\w*)\b/.test(tekst)) voeg(`cashtekort|${land(kop)}|overheidsadvies`);
  // De landelijke politie-inschatting over verzet tegen het vuurwerkverbod.
  if (i.cat === "nl" && /\bpolitie\b/.test(kop) && /\b(?:vuurwerk\w*|jaarwisseling)\b/.test(kop) &&
      /\btegenreactie\b/.test(tekst) && /\b(?:vuurwerkverbod|verbod op vuurwerk)\b/.test(tekst) &&
      !/\b(?:arrest\w*|opgepakt|gewond\w*|aanslag|ontslag)\b/.test(kop)) voeg("politie|jaarwisseling|tegenreactie-vuurwerkverbod");
  // Dezelfde bokspartij: beide volledige namen moeten in de kop staan. Een nieuwe
  // uitdager die de vorige tegenstander alleen als achtergrond noemt blijft los.
  if (/\b(?:verslaat|verlies|verliest|knock out)\b/.test(kop) && /\b(?:boks\w*|wedstrijd|knock out)\b/.test(tekst)) {
    const deelnemers = namen(i.kop);
    if (deelnemers.length === 2 && !/\b(?:niet|geen)\b/.test(kop)) {
      const plaatsen = uniek(plaats(i.kop));
      const inTekst = uniek(plaats(`${i.ai || ""} ${i.samenvatting || ""}`));
      const waar = plaatsen.length ? plaatsen : inTekst;
      if (waar.length === 1) {
        voeg(`bokspartij|${deelnemers.join("|")}|${waar[0]}`);
        const voor = kop.split(/\b(?:verslaat|slaat)\b/)[0];
        const na = kop.split(/\b(?:verlies|verliest) tegen\b/)[1] || "";
        const winnaar = deelnemers.find((n) => voor.includes(n) && /\b(?:verslaat|slaat)\b/.test(kop)) || deelnemers.find((n) => na.includes(n));
        if (winnaar) context.push(`winnaar:${winnaar}`);
      }
    }
  }
  // Weersverstoring van het vliegverkeer rond kerst in hetzelfde land.
  if (/\b(?:storm\w*|winterstorm\w*)\b/.test(kop) && land(kop) && /\b(?:vlucht\w*|vliegtuig\w*)\b/.test(tekst) &&
      /\b(?:vertraging\w*|geannuleerd\w*|geschrapt|annulering\w*)\b/.test(tekst) && /\bkerst\w*\b/.test(tekst)) {
    voeg(`storm-vliegverkeer|${land(kop)}|kerst`);
    if (/\b(?:oostkust|noordoost\w*)\b/.test(tekst)) context.push("kust:oost");
    if (/\b(?:westkust|noordwest\w*)\b/.test(tekst)) context.push("kust:west");
  }
  // Wet over Europese productnamen in Amerika: geen heffingen of andere wet.
  if (/\bwet\b/.test(kop) && land(tekst) === "vs" && /\beurop\w*\b/.test(tekst) &&
      /\b(?:kaas\w*|kazen|parmezaan|streekproducten)\b/.test(tekst) &&
      !/\b(?:heffing\w*|belasting\w*|importverbod)\b/.test(kop)) voeg("wet|vs|europese-voedselnamen");
  // Reparatie mislukt, niet een succesvolle reparatie of een ander ISS-onderdeel.
  if (/\biss\b/.test(kop) && /\bkoelsysteem\b/.test(kop) &&
      /\b(?:reparatie|repareren|herstellen|hersteld)\b/.test(kop) &&
      /\b(?:mislukt|niet gelukt|lukt dit niet|niet hersteld|herstellen koelsysteem van iss niet)\b/.test(kop)) voeg("reparatie-mislukt|iss|koelsysteem");
  // Een benoemde wet + handeling; alleen 'Trump + China + wet' is géén bewijs
  // voor dezelfde wet (AI-chips en ASML-machines zijn verschillende objecten).
  if (/\b(?:onderteken\w*|tekent)\b/.test(kop) && /\bwet\b/.test(kop)) {
    const wetten = uniek([...tekst.matchAll(/\b([a-z]+ (?:act|bill))\b/g)].map((m) => m[1]));
    if (wetten.length === 1 && !/\b(?:niet|geen|weigert)\b/.test(kop)) voeg(`wet-ondertekenen|${wetten[0]}`);
  }
  const sleutelsUniek = uniek(sleutels);
  if (sleutelsUniek.length !== 1) return;
  // Een tweede/andere gebeurtenis of expliciete ontkenning mag geen match worden.
  if (/\b(?:andere|tweede|nieuwe) (?:brand|woningbrand|bokspartij|reparatie)\b|\b(?:geen|nooit) (?:brand|tekort|hooikoorts|tegenreactie)\b/.test(tekst)) return;
  return { dag: ams(i.t).iso, sleutel: sleutelsUniek[0], context: uniek(context) };
}
const past = (a: Feit, b: Feit) => a.dag === b.dag && a.sleutel === b.sleutel &&
  (!a.context.length || !b.context.length || a.context.join("|") === b.context.join("|"));

/** Een expliciet dagveto geldt ook voor de oudere verhaalherkenning. */
export function dagFeitenBotsen(a: Kaart, b: Kaart): boolean {
  const fa = feit(a), fb = feit(b);
  return !!fa && !!fb && !past(fa, fb);
}

/** Pure dagpass, O(n + kandidaatparen per feitenprofiel), zonder netwerk/AI/mutaties.
 * Vergelijk met alle oorspronkelijke leden (#1027), nooit met hun tokenunie.
 * Volgorde en hoofdkaart zijn stabiel; geen limiet op bronlinks of foto's (#1469).
 */
export function ontdubbelDag<T extends Kaart>(items: T[], routineItems: ReadonlySet<T> = new Set()): T[] {
  const groepen: { leden: T[]; feiten: Feit[] }[] = [];
  const index = new Map<string, typeof groepen>();
  for (const i of items) {
    const f = feit(i);
    const sleutel = f ? `${f.dag}|${f.sleutel}` : "";
    const kandidaten = index.get(sleutel) || [];
    const groep = f && kandidaten.find((g) => g.feiten.every((x) => past(x, f)));
    if (groep) { groep.leden.push(i); groep.feiten.push(f); }
    else {
      const g = { leden: [i], feiten: f ? [f] : [] };
      groepen.push(g);
      if (f) { kandidaten.push(g); index.set(sleutel, kandidaten); }
    }
  }
  if (groepen.length === items.length) return items;
  return groepen.map(({ leden, feiten }) => {
    if (leden.length === 1) return leden[0];
    // De eerste kaart behoudt id, tijd en inhoud: ook bij een volgende dagpass
    // blijft de samengevoegde kaart hetzelfde feit en komt hij niet opnieuw bovenaan.
    const hoofd = leden.find((i) => routineItems.has(i)) || leden.find((i) => !i.ruw) || leden[0];
    const volgorde = [hoofd, ...leden.filter((i) => i !== hoofd)];
    const gezien = new Set<string>();
    const bronnen = volgorde.flatMap((i) => Array.isArray(i.bronnen) ? i.bronnen : []).filter((b) => {
      if (typeof b?.href !== "string" || typeof b.site !== "string") return false;
      const k = normLink(b.href);
      if (gezien.has(k)) return false;
      gezien.add(k); return true;
    });
    const beelden = [...new Set(volgorde.flatMap((i) => [...(Array.isArray(i.beelden) ? i.beelden : []), ...(typeof i.beeld === "string" ? [i.beeld] : [])]))];
    const feitContext = uniek(feiten.flatMap((f) => f.context));
    return { ...hoofd, bronnen, ...(beelden.length ? { beelden } : {}), ...(feitContext.length ? { feitContext } : {}) };
  });
}
