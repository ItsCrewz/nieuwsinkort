import { openKaart } from "./open-kaart";
import { aparteKaart } from "./aparte-kaart";
import { dagFeitenBotsen, ontdubbelDag } from "./dagontdubbel";
import { eenPerUitgever } from "./uitgever";

// Strenge herkenning van dezelfde rechtszaak of wedstrijduitslag, zonder AI.
type Verhaal = { kop: string; tekst?: string; tijd: number };
const namen = (s: string) => new Set((s.match(/\b[A-Z][a-z]{3,}\b/g) || []).map((w) => w.toLowerCase().replace(/^internazionale$/, "inter")));
const bedrag = (s: string): number | undefined => {
  // Nederlandse decimalen ("1,5 ton"); onduidelijke notaties ("1.5 ton", ",5 ton") geven geen bedrag, zodat berichten bij twijfel apart blijven
  const ton = s.match(/(?:[\d.,]*\d|\b(?:een|twee|drie|vier|vijf|zes|zeven|acht|negen))\s+ton\b/i);
  if (ton) {
    const x = ton[0].replace(/\s+ton$/i, "");
    if (/^\d+(?:,\d+)?$/.test(x)) return Math.round(Number(x.replace(",", ".")) * 100000);
    const w = ["een", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen"].indexOf(x.toLowerCase());
    return w < 0 ? undefined : (w + 1) * 100000;
  }
  const n = s.match(/\b(\d{1,3}(?:[.]\d{3})+|\d{5,})\s*euro\b/i);
  return n ? Number(n[1].replace(/\./g, "")) : undefined;
};
export function wedstrijdTeams(kop: string): string[] {
  return [...kop.matchAll(/\b([A-Z][a-z]{3,})\s+(?:verliest|verloor)\s+(?:(?:ruim|thuis|uit|opnieuw|nipt|met\s+[0-9]+[-–][0-9]+)\s+)*(?:van|tegen)\s+([A-Z][a-z]{3,})/g)].flatMap((m) => [m[1], m[2]].map((x) => x.toLowerCase().replace(/^internazionale$/, "inter")));
}
// De score tussen verlieswerkwoord en tegenstander volgt de genoemde teamvolgorde.
const wedstrijdScore = (kop: string): number[] | undefined => {
  const m = kop.match(/\b[A-Z][a-z]{3,}\s+(?:verliest|verloor)\s+(?:(?:ruim|thuis|uit|opnieuw|nipt)\s+)*met\s+(\d+)[-–](\d+)\s+(?:(?:ruim|thuis|uit|opnieuw|nipt)\s+)*(?:van|tegen)\s+[A-Z][a-z]{3,}\b/g);
  if (m?.length !== 1) return undefined;
  const score = m[0].match(/\bmet\s+(\d+)[-–](\d+)\b/);
  return score ? [Number(score[1]), Number(score[2])] : undefined;
};
const KOSTEN = /advocaatkosten|advocatenkosten|verdedigingskosten/i;
// alleen een hoofdclaim telt: "eist/vraagt/claimt ... kosten of bedrag ... terug / van de staat" of "voor de rechter over advocaatkosten"; kosten als achtergrond ("terug op podium na hoge advocaatkosten") niet
export function kostenclaim(v: Verhaal): boolean {
  const tekst = `${v.kop} ${v.tekst || ""}`;
  if (/\bvoor de rechter over (?:de |hoge )?(?:advocaat|advocaten|verdedigings)kosten/i.test(v.kop)) return true;
  if (!/\b(?:eist|eisen|vraagt|claimt|wil)\b/i.test(v.kop) || !/\bterug\b|\bvan de (?:Nederlandse )?staat\b/i.test(v.kop)) return false;
  return KOSTEN.test(v.kop) || (bedrag(v.kop) !== undefined && KOSTEN.test(tekst));
}
// zaakidentiteit: een andere rechtszaak (of een andere partij dan de staat) is een ander verhaal, ook bij gelijk bedrag
const partij = (t: string) => { const m = t.match(/\b(?:rechts)?zaak\s+tegen\s+(?:de\s+|zijn\s+|haar\s+)?([a-zà-ÿ]+)/i); return m && !/^(?:nederlandse|staat|overheid|rechtbank)$/i.test(m[1]) ? m[1].toLowerCase() : undefined; };
const andereZaak = (t: string) => /\b(?:andere|aparte|tweede|nieuwe)\s+(?:rechts)?(?:zaak|procedure)\b/i.test(t);
export function kostenGelijk(a: Verhaal, b: Verhaal): boolean {
  const ta = `${a.kop} ${a.tekst || ""}`, tb = `${b.kop} ${b.tekst || ""}`;
  if (andereZaak(ta) || andereZaak(tb) || partij(ta) !== partij(tb)) return false;
  const ba = bedrag(ta), bb = bedrag(tb);
  return ba !== undefined && bb !== undefined && Math.abs(ba - bb) <= Math.max(ba, bb) * 0.1;
}
/** twee kostenclaims met onderling afwijkend bedrag of een andere zaak: nooit in één cluster, ook niet via titel- of naamregel */
export const kostenBotst = (a: Verhaal, b: Verhaal) => kostenclaim(a) && kostenclaim(b) && !kostenGelijk(a, b);
// kostenbedrag in de kop ("claimen ruim vier ton kosten voor X"): het werkwoord doet er niet toe, het bedrag in de kop mét kosten en advocaten in de tekst wel
const kostenKop = (v: Verhaal) => bedrag(v.kop) !== undefined && /\bkosten\b|advocaatkosten|advocatenkosten|verdedigingskosten/i.test(v.kop) && /advocat|verdediging/i.test(`${v.kop} ${v.tekst || ""}`);
// De storing bij meerdere banken en het latere bericht over de softwareoorzaak zijn aparte feiten.
function bankstoring(v: Verhaal): Set<string> {
  const uit = new Set<string>();
  if (!/\bbank/i.test(v.kop) || !/cyber/i.test(v.kop) || !/inlog|probleem|problemen|storing/i.test(v.kop)
    || /veroorzaakt|oorzaak|software|opgelost|hersteld/i.test(v.kop)) return uit;
  const tekst = v.tekst || "";
  for (const m of tekst.matchAll(/([A-Z][\p{L}-]+) Bank\b|\b(BNG|ING|NIBC|SNS)\b/gu)) uit.add((m[1] || m[2]).toLowerCase());
  return uit;
}
export function zelfdeVerhaal(a: Verhaal, b: Verhaal): boolean {
  if (!a.tijd || !b.tijd || Math.abs(a.tijd - b.tijd) > 12 * 3600e3) return false;
  // Alleen een instorting van het bouwwerk zelf, met gedeelde plaatscontext.
  const instorting = (v: Verhaal) => {
    const kop = v.kop;
    if (/\b(?:niet|nooit|geen|dreigt te|voorkomt dat)\b[^.!?]{0,40}\b(?:instort|ingestort|instorting|stort)/i.test(kop)) return undefined;
    const m = kop.match(/\b([A-Z][a-z]+(?:toren|brug|gebouw))\s+(?:stortte(?:n)? in|stort(?:en)? in|(?:is )?ingestort)\b|\b(?:instorting|instorten)\s+(?:van\s+(?:de\s+)?)?([A-Z][a-z]+(?:toren|brug|gebouw))\b/i);
    if (!m || /\b(?:bij|naast|nabij|rond|onder)\s+(?:de\s+)?$/i.test(kop.slice(0, m.index))) return undefined;
    const naam = (m[1] || m[2]).toLowerCase();
    const plaatsen = new Set([...`${kop} ${v.tekst || ""}`.matchAll(/\b(?:in|te)\s+([A-Z][a-zà-ÿ]{3,})\b/g)].map((x) => x[1].toLowerCase()).filter((x) => x !== naam));
    return { naam, plaatsen };
  };
  const ia = instorting(a), ib = instorting(b);
  if (ia && ib && ia.naam === ib.naam && [...ia.plaatsen].some((x) => ib.plaatsen.has(x))) return true;
  const bankenA = bankstoring(a), bankenB = bankstoring(b);
  if ([...bankenA].filter((naam) => bankenB.has(naam)).length >= 2) return true;
  const na = namen(a.kop), nb = namen(b.kop);
  const gedeeld = [...na].filter((n) => nb.has(n)).length;
  // zelfde persoon, zelfde bedrag aan kosten, in beide koppen: één naam is genoeg (de ene kop noemt vaak alleen de achternaam)
  if (gedeeld === 1 && kostenKop(a) && kostenKop(b)) return kostenGelijk(a, b);
  if (gedeeld < 2) return false;
  const ta = `${a.kop} ${a.tekst || ""}`, tb = `${b.kop} ${b.tekst || ""}`;
  if (kostenclaim(a) && kostenclaim(b)) return kostenGelijk(a, b);
  const wedstrijd = (kop: string) => /\b(?:verliest|verloor)\s+(?:(?:ruim|thuis|uit|opnieuw|nipt|met\s+[0-9]+[-–][0-9]+)\s+)*(?:van|tegen)\s+[A-Z]/.test(kop) && !/transfer|trainer|ontslag/i.test(kop);
  const wa = wedstrijdTeams(a.kop), wb = wedstrijdTeams(b.kop);
  if (!/wedstrijd|voetbal|champions league|eredivisie|premier league/i.test(ta) || !/wedstrijd|voetbal|champions league|eredivisie|premier league/i.test(tb) || !wedstrijd(a.kop) || !wedstrijd(b.kop) || wa.length !== 2 || wb.length !== 2 || !wa.every((x) => wb.includes(x))) return false;
  const sa = wedstrijdScore(a.kop), sb = wedstrijdScore(b.kop);
  return !sa || !sb || wa.every((team, i) => sa[i] === sb[wb.indexOf(team)]);

}

type Item = { kop?: string; ai?: string; samenvatting?: string; t?: number; tijd?: string; bronnen?: { site: string; href: string }[]; beeld?: string; beelden?: string[]; punten?: string[]; meer?: string; uur?: boolean };
export function ontdubbelVerhalen<T extends Item>(items: T[], routineItems: ReadonlySet<T> = new Set()): T[] {
  const groepen: T[][] = [];
  const verhaal = (i: Item) => ({ kop: i.kop || "", tekst: `${i.ai || ""} ${i.samenvatting || ""}`, tijd: i.t || 0 });
  const identiek = (a: Item, b: Item) => !!a.kop?.trim() && !!a.ai?.trim() && !!a.samenvatting?.trim() &&
    a.kop === b.kop && a.ai === b.ai && a.samenvatting === b.samenvatting;
  for (const i of items) {
    const g = groepen.find((groep) => groep.every((x) => !openKaart(x) && !aparteKaart(x) && !openKaart(i) && !aparteKaart(i) && (identiek(x, i) || zelfdeVerhaal(verhaal(x), verhaal(i))) && !dagFeitenBotsen(x, i)));
    if (g) g.push(i); else groepen.push([i]);
  }
  const routineNaSamenvoegen = new Set(routineItems);
  const samengevoegd = groepen.map((g) => {
    if (g.length === 1) return g[0];
    // Ook identieke kop/AI/tekst kunnen een nieuw dagfeit zijn: laat dan de
    // dagpass de bronnen bundelen vóór de oude uitgeverlimiet ze afkapt.
    const dagGroep = ontdubbelDag(g, routineItems);
    if (dagGroep.length === 1) {
      const kaart = dagGroep[0];
      if (g.some((i) => routineItems.has(i))) routineNaSamenvoegen.add(kaart);
      return kaart;
    }
    if (g.some((i) => (i as any).alleenLink)) {
      const kies = [...g].sort((a, b) => Number(!!(a as any).alleenLink) - Number(!!(b as any).alleenLink)
        || (b.bronnen?.length || 0) - (a.bronnen?.length || 0))[0];
      const kaart = { ...kies, bronnen: eenPerUitgever([kies, ...g].flatMap((x) => x.bronnen || [])).slice(0, 6) };
      if (g.some((i) => routineItems.has(i))) routineNaSamenvoegen.add(kaart);
      return kaart;
    }
    const hoofd = [...g].sort((a, b) => (b.bronnen?.length || 0) - (a.bronnen?.length || 0) || (b.t || 0) - (a.t || 0))[0];
    const bronnen = eenPerUitgever([hoofd, ...g].flatMap((x) => x.bronnen || [])).slice(0, 6);
    const routine = g.find((x) => routineItems.has(x));
    const inhoud = routine ? { samenvatting: routine.samenvatting || hoofd.samenvatting, punten: routine.punten?.length ? routine.punten : hoofd.punten, meer: routine.meer || hoofd.meer } : {};
    const beelden = [...new Set(g.flatMap((x) => [...(Array.isArray(x.beelden) ? x.beelden : []), ...(x.beeld ? [x.beeld] : [])]))];
    const nieuwste = g.reduce((a, b) => (b.t || 0) > (a.t || 0) ? b : a);
    const kaart = { ...hoofd, ...inhoud, bronnen, ...(beelden.length ? { beelden } : {}), t: nieuwste.t, tijd: nieuwste.tijd };
    if (routine) routineNaSamenvoegen.add(kaart);
    return kaart;
  });
  return ontdubbelDag(samengevoegd, routineNaSamenvoegen);
}
