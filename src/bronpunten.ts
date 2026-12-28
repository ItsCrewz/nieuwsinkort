import type { Bron, Item, Meer } from "./types";
import { zinnen } from "./dubbel";
import { bronSleutel } from "./uitgever";

type PerBron = NonNullable<Meer["perBron"]>[number];

const set = (s: string) => new Set(s.split(" "));
const STOP = set("de het een en of in op van voor met naar bij uit door over onder aan tot om te als ook dat die dit deze zijn was waren wordt worden werd werden heeft hebben had hadden hij zij ze haar hun is er zich ons onze we je u maar dan wel zo volgens daar hier zowel");
const GETAL: Record<string, string> = { nul: "0", twee: "2", drie: "3", vier: "4", vijf: "5", zes: "6", zeven: "7", acht: "8", negen: "9", tien: "10", elf: "11", twaalf: "12", vijftien: "15", twintig: "20" };
const SYNONIEM: Record<string, string> = {
  militair: "troep", militairen: "troep", troepen: "troep", soldaat: "troep", soldaten: "troep",
  plek: "locatie", plekken: "locatie", locaties: "locatie",
  stuurde: "stuur", stuurden: "stuur", gestuurd: "stuur", sturen: "stuur", stuurt: "stuur",
  overleden: "dood", overleed: "dood", dode: "dood", doden: "dood",
  gearresteerd: "arrest", arresteerde: "arrest", arresteert: "arrest", arresteren: "arrest", aangehouden: "arrest",
  gewonden: "gewond", gewonde: "gewond",
  euro: "eur", dollar: "usd", procent: "%",
};
const NEGATIE = set("niet geen nooit niets niemand nergens zonder nauwelijks");
const MODAAL: Record<string, string> = {
  kan: "onzeker", kunnen: "onzeker", kon: "onzeker", zou: "onzeker", zouden: "onzeker", mogelijk: "onzeker", mogelijkerwijs: "onzeker",
  misschien: "onzeker", waarschijnlijk: "onzeker", vermoedelijk: "onzeker", wellicht: "onzeker", lijkt: "onzeker", lijken: "onzeker",
  ontkent: "ontken", ontkennen: "ontken", ontkende: "ontken",
  meer: "meer", minder: "minder", alleen: "alleen", slechts: "alleen", uitsluitend: "alleen",
  morgen: "morgen", vandaag: "vandaag", gisteren: "gisteren", overmorgen: "overmorgen", nu: "nu", nog: "nog", al: "al", pas: "pas", weer: "weer",
  maandag: "maandag", dinsdag: "dinsdag", woensdag: "woensdag", donderdag: "donderdag", vrijdag: "vrijdag", zaterdag: "zaterdag", zondag: "zondag",
  voor: "voor", tegen: "tegen",
};
const OPVULSEL = /^(?:null|undefined|n a|na|onbekend|geen|(?:er is |er zijn )?geen (?:extra |aanvullende |nieuwe |verdere |meer )?(?:informatie|info|details|bijzonderheden|punten|gegevens)(?: beschikbaar| bekend| gemeld)?|lees (?:ook|meer|verder)(?: .*)?|lees het (?:hele|volledige) artikel(?: .*)?|klik hier(?: .*)?|de situatie (?:blijft|is) (?:nog )?(?:onzeker|onduidelijk|gespannen)|de (?:situatie|ontwikkelingen) (?:wordt|worden) (?:nauwlettend )?gevolgd|dit is (?:een )?(?:belangrijk|belangrijke|actueel|actuele) (?:nieuws|bericht|ontwikkeling)|de tijd zal het leren|meer informatie volgt|meer details volgen|wordt vervolgd|blijf op de hoogte)$/u;

function basis(s: string): string {
  return s.normalize("NFC")
    .replace(/(?<![\p{L}\p{N}])één(?![\p{L}\p{N}])/giu, "1")
    .toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/\bverenigde staten\b/gu, "vs")
    .replace(/\b(waarschuw\p{L}*)\b([^.;!?]*?)\bom geen\b([^.;!?]*?)\bte (?:starten|beginnen|doen|ondernemen)\b/gu, "$1$2tegen$3")
    .replace(/€/gu, " eur ").replace(/\$/gu, " usd ").replace(/£/gu, " gbp ").replace(/%/gu, " % ");
}
function tokens(s: string): string[] {
  return (basis(s).match(/(?<![\p{L}\p{N}])[-−+]\p{N}+(?:[.,:]\p{N}+)*|\p{N}+(?:[.,:]\p{N}+)*|\p{L}+|%/gu) || [])
    .map((w) => GETAL[w] ?? w.replace(/^−/, "-"));
}
function stam(w: string): string {
  if (SYNONIEM[w]) w = SYNONIEM[w];
  if (/\d/.test(w) || w.length <= 3) return w;
  if (w.startsWith("ge") && w.length >= 6 && /[dt]$/.test(w)) w = w.slice(2);
  if (w.endsWith("heden") && w.length > 7) w = w.slice(0, -5) + "heid";
  else if (w.endsWith("den") && w.length > 7) w = w.slice(0, -3);
  else if (w.endsWith("en") && w.length > 4) w = w.slice(0, -2);
  else if (/[dts]$/.test(w) && w.length > 4) w = w.slice(0, -1);
  else if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  w = w.replace(/([bcdfghjklmnpqrstvwxz])\1$/u, "$1");
  w = w.replace(/aa/g, "a").replace(/ee/g, "e").replace(/oo/g, "o").replace(/uu/g, "u");
  if (w.length > 4 && w.endsWith("t")) w = w.slice(0, -1);
  return w;
}
const isGetal = (w: string) => /^[-+]?\d/.test(w);
function inhoud(s: string): string[] {
  return tokens(s).filter((w) => !STOP.has(w) && !NEGATIE.has(w) && (w.length > 1 || isGetal(w) || w === "%")).map(stam);
}
function gelijk(a: string, b: string): boolean {
  if (a === b) return true;
  if (isGetal(a) || isGetal(b)) return false;
  const [kort, lang] = a.length <= b.length ? [a, b] : [b, a];
  // Lichte vervoegingen: beveilig/beveiligt, mobiliseer/mobiliseren.
  if (kort.length >= 5 && lang.startsWith(kort) && /^(?:e|de|te|d|t|s|en)$/.test(lang.slice(kort.length))) return true;
  return false;
}
function kenmerken(s: string) {
  const t = tokens(s);
  return {
    getallen: new Set(t.filter(isGetal)),
    negatie: t.some((w) => NEGATIE.has(w)),
    modaal: new Set(t.filter((w) => Object.prototype.hasOwnProperty.call(MODAAL, w)).map((w) => MODAAL[w])),
  };
}
function namen(s: string): string[] {
  const uit: string[] = [];
  const tekst = s.replace(/\bVerenigde Staten\b/giu, "VS");
  for (const m of tekst.matchAll(/[\p{L}][\p{L}\p{M}]*/gu)) {
    if (!/^\p{Lu}/u.test(m[0])) continue;
    const b = basis(m[0]), w = stam(b);
    if (!STOP.has(b) && !uit.includes(w)) uit.push(w);
  }
  return uit;
}
const exact = (s: string): string => tokens(s).join(" ");

/** Een punt is dubbel als één al getoonde zin alle inhoud bevat, zonder verschil in getallen, ontkenning of onzekerheid. */
export function herhaaltBronpunt(punt: string, bekend: string[]): boolean {
  const p = inhoud(punt);
  const pe = exact(punt);
  if (!pe) return false;
  const pk = kenmerken(punt);
  return bekend.some((tekst) => tekst.split(/\n/).flatMap(zinnen).some((zin) => {
    if (exact(zin) === pe) return true;
    if (!p.length) return false;
    const zk = kenmerken(zin);
    if (pk.negatie !== zk.negatie) return false;
    if ([...pk.getallen].some((n) => !zk.getallen.has(n))) return false;
    for (const m of new Set([...pk.modaal, ...zk.modaal])) {
      if (pk.modaal.has(m) === zk.modaal.has(m)) continue;
      // "voor" en "tegen" elders in een langere zin maken een korter, verder gelijk punt niet nieuw.
      if ((m === "voor" || m === "tegen") && !pk.modaal.has("voor") && !pk.modaal.has("tegen")) continue;
      return false;
    }
    const z = inhoud(zin);
    if (!p.every((w) => z.some((v) => gelijk(w, v)))) return false;
    const pn = namen(punt);
    const zn = namen(zin).filter((n) => pn.includes(n));
    const gedeeld = pn.filter((n) => zn.includes(n));
    if (gedeeld.length >= 2 && gedeeld.some((n, i) => n !== zn[i])) return false;
    return true;
  }));
}

export function bronpuntenKop(per: PerBron[]): string {
  const sites = [...new Map(per.map((b) => [bronSleutel(b.site || ""), (b.site || "").trim()])).values()];
  if (sites.length === 1) return "Wat " + (sites[0] || "de bron") + " meldt";
  return "Wat de bronnen melden";
}

/** Alleen aanvullende, inhoudelijke punten van bronnen die bij dit bericht horen. */
export function filterBronpunten(meer: Meer | null | undefined, item: Pick<Item, "bronnen">, zichtbaar: (string | undefined)[]): PerBron[] {
  const bekend = zichtbaar.filter((t): t is string => typeof t === "string" && !!t.trim());
  const uit: PerBron[] = [];
  const bronnen: Bron[] = item.bronnen ?? [];
  for (const b of Array.isArray(meer?.perBron) ? meer!.perBron! : []) {
    if (!b || typeof b.site !== "string" || !Array.isArray(b.punten)) continue;
    const site = b.site.trim();
    if (!site) continue;
    // Oude cache kan punten bevatten van een bron die niet (meer) bij het bericht staat.
    if (bronnen.length && !bronnen.some((x) => x.href === b.href)) continue;
    const sleutel = bronSleutel(site);
    const kaart = uit.find((x) => bronSleutel(x.site) === sleutel && x.href === b.href);
    const punten: string[] = [];
    for (const ruw of b.punten) {
      if (typeof ruw !== "string") continue;
      const p = ruw.replace(/^\s*(?:[-–—•*]\s+|\d+[.)]\s+(?=\p{Lu}))/u, "").replace(/\s+/g, " ").trim();
      const e = exact(p);
      if (!e || !/[\p{L}\p{N}]/u.test(p) || OPVULSEL.test(e)) continue;
      if (e === exact(site)) continue;
      if (herhaaltBronpunt(p, bekend) || herhaaltBronpunt(p, punten) || uit.some((x) => herhaaltBronpunt(p, x.punten))) continue;
      punten.push(p);
    }
    if (!punten.length) continue;
    if (kaart) kaart.punten.push(...punten);
    else uit.push({ ...b, site, punten });
  }
  return uit;
}
