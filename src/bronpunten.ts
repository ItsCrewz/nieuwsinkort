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
    negatie: t.filter((w) => NEGATIE.has(w)).join(" "),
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

const VOORZETSEL = set("in op van voor met naar bij uit door over onder aan tot om tegen richting vanuit via sinds na tussen langs vanaf binnen buiten");
const VALUTA = set("eur usd gbp");
const GRENS = /^(?:[,;:.!?()]|en|of|maar|terwijl|omdat|hoewel|nadat|voordat|waarbij|zodat)$/u;
const inhoudswoord = (w: string) => !!w && !GRENS.test(w) && !STOP.has(w) && !NEGATIE.has(w) && (w.length > 1 || isGetal(w) || w === "%");

type Woord = { w: string; post: string; prep: string; boven: string; deel: number; eenheid: string; werkwoord: boolean };

/** Bewaar voorzetsels, de koppeling van aantallen en zinsdelen: die bepalen de betekenis. */
function structuur(s: string): Woord[] {
  const t = (basis(s).match(/(?<![\p{L}\p{N}])[-−+]\p{N}+(?:[.,:]\p{N}+)*|\p{N}+(?:[.,:]\p{N}+)*|\p{L}+|%|[,;:.!?()]/gu) || [])
    .map((w) => GETAL[w] ?? w.replace(/^−/, "-"));
  for (let i = 0; i + 1 < t.length; i++) {
    if (VALUTA.has(t[i]) && isGetal(t[i + 1])) {
      [t[i], t[i + 1]] = [t[i + 1], t[i]];
      i++;
    }
  }
  const uit: Woord[] = [];
  let deel = 0, prep = "", boven = "", actief = "", frase = "", fraseBoven = "";
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (GRENS.test(w)) {
      deel++; prep = boven = actief = frase = fraseBoven = "";
      continue;
    }
    if (w === "door" || w === "om") {
      // "door reservisten te mobiliseren": reservisten blijft het lijdend voorwerp.
      let einde = i + 1;
      while (einde < t.length && !GRENS.test(t[einde])) einde++;
      const rest = t.slice(i + 1, einde);
      const te = rest.indexOf("te");
      if (te >= 0 && te + 1 < rest.length && /en$/u.test(rest[te + 1]) &&
          !rest.slice(0, te).some((v) => VOORZETSEL.has(v))) {
        prep = boven = actief = frase = fraseBoven = "";
        continue;
      }
    }
    if (VOORZETSEL.has(w)) {
      if (uit.length && (i === t.length - 1 || GRENS.test(t[i + 1])) && uit[uit.length - 1].deel === deel) {
        uit[uit.length - 1].post = w;
        continue;
      }
      boven = actief;
      actief = prep = frase = w;
      fraseBoven = boven;
    }
    if (!inhoudswoord(w) && !NEGATIE.has(w)) {
      if (frase && !prep) frase = "";
      continue;
    }
    let eenheid = "";
    if (isGetal(w)) {
      const links = t[i - 1] ?? "", rechts = t[i + 1] ?? "";
      if (VALUTA.has(links)) eenheid = links;
      else if (inhoudswoord(rechts) && !isGetal(rechts)) eenheid = stam(rechts);
      else if (!VOORZETSEL.has(links)) {
        for (let j = i - 1; j >= 0; j--) {
          if (GRENS.test(t[j]) && t[j] !== ":") break;
          if (inhoudswoord(t[j])) { eenheid = stam(t[j]); break; }
        }
      }
    }
    const werkwoord = SYNONIEM[w] === "stuur" || (t[i - 1] === "te" && /en$/u.test(w)) ||
      (/^ge\p{L}{3,}[dt]$/u.test(w) && (i === t.length - 1 || GRENS.test(t[i + 1])) && t.slice(0, i).some((v) => /^(?:heeft|hebben|had|hadden|is|zijn|was|waren|wordt|worden|werd|werden)$/u.test(v)));
    if (werkwoord) frase = fraseBoven = "";
    uit.push({ w: NEGATIE.has(w) ? w : stam(w), post: "", prep: frase, boven: frase ? fraseBoven : "", deel, eenheid, werkwoord });
    prep = "";
  }
  return uit;
}

function lijdend(s: string): boolean {
  const t = tokens(s);
  return t.some((w) => /^(?:wordt|worden|werd|werden)$/u.test(w)) ||
    (t.includes("door") && t.some((w) => /^(?:is|zijn|was|waren)$/u.test(w)));
}

function zelfdeStructuur(punt: string, zin: string): boolean {
  if (lijdend(punt) !== lijdend(zin)) return false;
  const p = structuur(punt), z = structuur(zin);
  const werkwoorden = [...p, ...z].filter((a) => a.werkwoord);
  const past = (a: Woord, b: Woord): boolean => {
    if (!gelijk(a.w, b.w)) return false;
    if (isGetal(a.w) && (a.eenheid || b.eenheid) && (!a.eenheid || !b.eenheid || !gelijk(a.eenheid, b.eenheid))) return false;
    if (a.post !== b.post) return false;
    if (a.prep !== b.prep) {
      // "naar Florida" kan "naar nabijgelegen bases in Florida" samenvatten.
      return a.prep === "naar" && b.prep === "in" && b.boven === "naar";
    }
    return true;
  };
  const vast: number[] = [], los: number[] = [];
  p.forEach((a, i) => (werkwoorden.some((v) => gelijk(a.w, v.w)) ? los : vast).push(i));
  const map = p.map(() => -1);
  let pogingen = 0;
  const zoek = (k: number, start: number): boolean => {
    if (++pogingen > 2000) return false;
    if (k < vast.length) {
      const i = vast[k];
      for (let j = start; j < z.length; j++) {
        if (!past(p[i], z[j])) continue;
        map[i] = j;
        if (zoek(k + 1, j + 1)) return true;
        map[i] = -1;
      }
      return false;
    }
    if (k < p.length) {
      const i = los[k - vast.length];
      for (let j = 0; j < z.length; j++) {
        if (map.includes(j) || !past(p[i], z[j])) continue;
        map[i] = j;
        if (zoek(k + 1, start)) return true;
        map[i] = -1;
      }
      return false;
    }
    // Bewaar zinsdelen en het bereik van ontkenningen, ook bij verplaatste werkwoorden.
    return p.every((a, i) => p.every((b, j) =>
      (i === j || a.deel !== b.deel || z[map[i]].deel === z[map[j]].deel) &&
      (!(NEGATIE.has(a.w) || NEGATIE.has(b.w)) || Math.sign(i - j) === Math.sign(map[i] - map[j]))));
  };
  return zoek(0, 0);
}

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
    if (!zelfdeStructuur(punt, zin)) return false;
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
