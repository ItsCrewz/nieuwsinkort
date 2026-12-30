import { officieleUrl } from "./aparte-kaart";
import { hoofdselectie } from "./hoofdselectie";
import { sortBelang } from "./nieuws-hulp";
import { ruisredenen, type RuisKaart } from "./ruis";
import { bronSleutel } from "./uitgever";
import { vanVandaag } from "./vandaag";
import { ontdubbelVerhalen } from "./verhaaldubbel";

// Offline vergelijking van dagrangordes (#1624, #1469 stap 9). Deze module verandert niets aan Home of de API.

export type RangKaart = RuisKaart & {
  id?: string; kop: string; officieel?: boolean; bijgewerkt?: string;
  bronnen?: { site: string; href: string; ft?: string }[];
};

/** Vaste gewichten. Samen 1. Populariteit (klikken, weergaven) telt bewust niet mee. */
export const GEWICHTEN = { belang: 0.35, impactNederland: 0.15, bevestiging: 0.3, actualiteit: 0.2 } as const;
export const MAX_KAARTEN = 15;
export const MIN_KAARTEN = 10;
export const MAX_WOORDEN = 1150;

const BELANG: Record<string, number> = {
  nl: 1, politiek: 1, buitenland: 0.7, haarlem: 0.6, tech: 0.5,
  sport: 0.4, voetbal: 0.4, auto: 0.3, showbizz: 0.2,
};
const NL_IMPACT = /\b(?:nederland(?:s|se|ers)?|kabinet|tweede kamer|eerste kamer|rijksoverheid|minister(?:raad)?|gemeente(?:n)?|provincie|cbs|knmi|rivm|ns|prorail|belastingdienst|cao|aow|zorgpremie|huurders|koopkracht)\b/iu;
const PRIMAIR = /^https?:\/\/(?:[a-z0-9.-]*\.)?(?:haarlem\.nl|rijksoverheid\.nl|cbs\.nl|knmi\.nl|om\.nl|nvwa\.nl|igj\.nl|ilent\.nl)(?::\d+)?(?:[/?#]|$)/i;

const tekst = (w: unknown) => typeof w === "string" ? w : "";
const kaartId = (i: RangKaart) => tekst(i.id).trim() || tekst(i.kop).trim();
const vergelijkId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const woordenVan = (i: { kop?: string; ai?: string; samenvatting?: string }) =>
  `${tekst(i.kop)} ${tekst(i.ai)} ${tekst(i.samenvatting)}`.trim().split(/\s+/u).filter(Boolean).length;

export type Score = {
  id: string; score: number;
  delen: { belang: number; impactNederland: number; bevestiging: number; actualiteit: number };
  uitgevers: number; officieel: boolean; ontbrekend: string[]; uitleg: string[];
};

/** Vaste score per gebeurtenis, met uitleg per onderdeel en ontbrekende signalen. */
export function scoor(i: RangKaart, nu: number): Score {
  const ontbrekend: string[] = [], uitleg: string[] = [];
  const cat = tekst(i.cat);
  let belang: number;
  if (cat && Object.prototype.hasOwnProperty.call(BELANG, cat)) belang = BELANG[cat];
  else { belang = 0.5; ontbrekend.push(cat ? `rubriek ${cat} zonder vast belang` : "rubriek"); }
  uitleg.push(`belang ${belang} (${cat || "geen rubriek"})`);

  const bronnen = (Array.isArray(i.bronnen) ? i.bronnen : []).filter((b) => b && typeof b.site === "string");
  const inhoud = `${tekst(i.kop)} ${tekst(i.ai)} ${tekst(i.samenvatting)}`;
  const nlRubriek = cat === "nl" || cat === "politiek" || cat === "haarlem";
  const nlTekst = NL_IMPACT.test(inhoud);
  const impactNederland = nlRubriek ? 1 : nlTekst ? 0.7 : 0.3;
  uitleg.push(`impact Nederland ${impactNederland} (${nlRubriek ? "Nederlandse rubriek" : nlTekst ? "noemt Nederlandse gevolgen" : "geen concreet Nederlands gevolg herkend"})`);

  // Extra links van dezelfde uitgever tellen niet als extra bevestiging.
  const uitgevers = new Set(bronnen.map((b) => bronSleutel(tekst(b.site))).filter(Boolean)).size;
  const officieel = i.officieel === true || bronnen.some((b) => officieleUrl(tekst(b.href)) || PRIMAIR.test(tekst(b.href)));
  if (!bronnen.length) ontbrekend.push("bronnen");
  let bevestiging = uitgevers >= 3 ? 1 : uitgevers === 2 ? 0.7 : uitgevers === 1 ? 0.3 : 0;
  // Belangrijk nieuws uit één officiële bron wordt niet lager gewaardeerd dan twee uitgevers.
  if (officieel && uitgevers <= 1) bevestiging = Math.max(bevestiging, 0.7);
  uitleg.push(`bevestiging ${bevestiging} (${uitgevers} uitgever${uitgevers === 1 ? "" : "s"}${officieel ? ", officiële bron" : ""})`);

  let actualiteit: number;
  if (typeof i.t === "number" && Number.isFinite(i.t)) {
    const uren = Math.max(0, (nu - i.t) / 3600e3);
    actualiteit = Math.max(0, 1 - uren / 24);
    if (tekst(i.bijgewerkt)) { actualiteit = Math.min(1, actualiteit + 0.1); uitleg.push(`bijgewerkt om ${i.bijgewerkt}`); }
  } else { actualiteit = 0; ontbrekend.push("tijd"); }
  uitleg.push(`actualiteit ${Math.round(actualiteit * 1000) / 1000}`);

  const delen = { belang, impactNederland, bevestiging, actualiteit };
  const score = Math.round((delen.belang * GEWICHTEN.belang + delen.impactNederland * GEWICHTEN.impactNederland +
    delen.bevestiging * GEWICHTEN.bevestiging + delen.actualiteit * GEWICHTEN.actualiteit) * 1e6) / 1e6;
  return { id: kaartId(i), score, delen, uitgevers, officieel, ontbrekend, uitleg };
}

type Kandidaat<T> = { item: T; score: Score; leden: string[] };

function kandidaten<T extends RangKaart>(items: T[], nu: number, groepen: string[][]): Kandidaat<T>[] {
  const geschikt = items.filter((i) => i && vanVandaag(i.t, nu) && ruisredenen(i).length === 0);
  // Per kaart de ID's van alle kaarten die erin zijn opgegaan, zodat een #1608-groep ook via een samengevoegd ID werkt.
  const ledenVan = new Map<T, string[]>();
  for (const i of geschikt) ledenVan.set(i, [kaartId(i)]);
  const uitDedup = (ontdubbelVerhalen(geschikt as never[]) as T[]).filter((i) => ruisredenen(i).length === 0);
  const basis: Kandidaat<T>[] = [];
  const gezien = new Set<string>();
  for (const item of uitDedup) {
    const id = kaartId(item);
    if (gezien.has(id)) continue; // twee kaarten met hetzelfde ID tellen als één
    gezien.add(id);
    const leden = new Set(ledenVan.get(item) ?? [id]);
    if (!ledenVan.has(item)) for (const i of geschikt) if (kaartId(i) !== id && zelfdeBronnen(item, i)) leden.add(kaartId(i));
    basis.push({ item, score: scoor(item, nu), leden: [...leden] });
  }
  if (!groepen.length) return basis;
  // Gebeurtenissen uit #1608: kaarten van dezelfde gebeurtenis worden één kandidaat met de bronnen van alle leden.
  const groepVan = new Map<string, number>();
  groepen.forEach((g, n) => Array.isArray(g) && g.forEach((id) => typeof id === "string" && !groepVan.has(id) && groepVan.set(id, n)));
  const uit: Kandidaat<T>[] = [], perGroep = new Map<number, number>();
  for (const k of basis) {
    const g = k.leden.map((id) => groepVan.get(id)).find((n) => n !== undefined);
    if (g === undefined) { uit.push(k); continue; }
    const plek = perGroep.get(g);
    if (plek === undefined) { perGroep.set(g, uit.length); uit.push({ ...k, item: { ...k.item, bronnen: [...(k.item.bronnen ?? [])] } }); continue; }
    const b = uit[plek];
    // De vertegenwoordiger is het lid met het kleinste ID, onafhankelijk van de invoervolgorde.
    const eerste = vergelijkId(k.score.id, b.score.id) < 0 ? k : b;
    const item = { ...eerste.item, bronnen: [...(b.item.bronnen ?? []), ...(k.item.bronnen ?? [])] };
    uit[plek] = { item, score: scoor(item, nu), leden: [...b.leden, ...k.leden] };
  }
  return uit;
}

const zelfdeBronnen = (a: RangKaart, b: RangKaart) => {
  const hrefs = new Set((a.bronnen ?? []).map((x) => x?.href));
  return (b.bronnen ?? []).some((x) => hrefs.has(x?.href));
};

function vul<T extends RangKaart>(volgorde: Kandidaat<T>[]) {
  const gekozen: Kandidaat<T>[] = [], overgeslagen: { id: string; reden: string }[] = [];
  let woorden = 0;
  for (const k of volgorde) {
    if (gekozen.length === MAX_KAARTEN) { overgeslagen.push({ id: k.score.id, reden: `maximum van ${MAX_KAARTEN} kaarten bereikt` }); continue; }
    const aantal = woordenVan(k.item);
    if (woorden + aantal > MAX_WOORDEN) { overgeslagen.push({ id: k.score.id, reden: `past niet binnen ${MAX_WOORDEN} woorden (${woorden} + ${aantal})` }); continue; }
    gekozen.push(k); woorden += aantal;
  }
  const tekort = Math.max(0, MIN_KAARTEN - gekozen.length);
  return {
    ids: gekozen.map((k) => k.score.id), woorden, leestijdMinuten: Math.round(woorden / 230 * 100) / 100, tekort,
    tekortUitleg: tekort ? `${tekort} kaart(en) minder dan ${MIN_KAARTEN}: ${volgorde.length} geschikte kandidaten, geen opvulling` : null,
    laatsteId: gekozen.length ? gekozen[gekozen.length - 1].score.id : null,
    overgeslagen,
  };
}

/** Vergelijkt tijdvolgorde, de huidige hoofdselectie en de vaste score. Wijzigt geen presentatie. */
export function vergelijkDagrangorde<T extends RangKaart>(items: T[], nu: number, groepen1608: string[][] = []) {
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const lijst = Array.isArray(items) ? items : [];
  const kand = kandidaten(lijst, nu, Array.isArray(groepen1608) ? groepen1608 : []);
  const opScore = [...kand].sort((a, b) => b.score.score - a.score.score || vergelijkId(a.score.id, b.score.id));
  const opTijd = [...kand].sort((a, b) => (b.item.t || 0) - (a.item.t || 0) || vergelijkId(a.score.id, b.score.id));
  const score = vul(opScore), tijd = vul(opTijd);
  const huidig = hoofdselectie(lijst as never[], nu) as unknown as { items: RangKaart[]; woorden: number; tekort: number };
  const huidigIds = huidig.items.map(kaartId);
  const scoreSet = new Set(score.ids);
  // Huidige Home: belangrijkste eerst (meeste verschillende bronnamen, dan nieuwste), met het openingsverhaal vooraan, zoals Redactie.
  const belang = sortBelang(kand.map((k) => k.item) as never[]) as unknown as T[];
  const bronAantal = (i: T) => new Set((i.bronnen ?? []).map((b) => b.site)).size;
  let lead = -1, meeste = -1;
  belang.forEach((it, n) => { const c = bronAantal(it); if (c > meeste) { meeste = c; lead = n; } });
  const homeVolgorde = lead > 0 ? [belang[lead], ...belang.filter((_, n) => n !== lead)] : belang;
  const home = vul(homeVolgorde.map((item) => ({ item, score: scoor(item, nu), leden: [kaartId(item)] })));
  const gelijk = opScore.filter((k, n) => n > 0 && opScore[n - 1].score.score === k.score.score).map((k) => k.score.id);
  return {
    gewichten: GEWICHTEN,
    gebeurtenissen1608: Array.isArray(groepen1608) ? groepen1608.length : 0,
    gelijkspel: "bij gelijke score oplopend op id",
    kandidaten: kand.length,
    rangorde: opScore.map((k, n) => ({ plaats: n + 1, ...k.score, gekozen: scoreSet.has(k.score.id) })),
    gelijkeScores: gelijk,
    score, tijdvolgorde: tijd,
    huidigeHoofdselectie: { ids: huidigIds, woorden: huidig.woorden, tekort: huidig.tekort, laatsteId: huidigIds.at(-1) ?? null },
    huidigeHome: home,
    verschil: {
      scoreNietInHome: score.ids.filter((id) => !home.ids.includes(id)),
      homeNietInScore: home.ids.filter((id) => !scoreSet.has(id)),
      scoreNietInHuidig: score.ids.filter((id) => !huidigIds.includes(id)),
      huidigNietInScore: huidigIds.filter((id) => !scoreSet.has(id)),
      scoreNietInTijd: score.ids.filter((id) => !tijd.ids.includes(id)),
      tijdNietInScore: tijd.ids.filter((id) => !scoreSet.has(id)),
    },
  };
}
