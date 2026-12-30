import { feitVelden, feitzinnen, gewisseldeNaam, voorwaardeFout, type FeitVelden } from "./feitcontrole";
import { ams } from "./tijd";
import { normLink } from "./linknorm";
import { telefoonnummerFout, verzonnenCijfer } from "../worker/src/somcheck";

type Oordeel = "goed" | "fout" | null;

/** Telt vastgelegde kritieke controles; onbekend is nooit automatisch goed. */
export function meetFeiten(invoer: unknown) {
  if (!Array.isArray(invoer)) throw new Error("Beoordelingen moeten een lijst zijn");
  const ids = new Set<string>();
  let volledig = 0, onvolledig = 0, metKritiekeFout = 0, zonderKritiekeFout = 0, steekproefBeoordeeld = 0;
  for (const rij of invoer) {
    if (!rij || typeof rij !== "object" || typeof rij.id !== "string" || !rij.id.trim() || ids.has(rij.id.trim())) throw new Error("Ongeldig of dubbel id");
    ids.add(rij.id.trim());
    const oordelen: Oordeel[] = [rij.getallen, rij.namen, rij.steekproef];
    if (oordelen.some((o) => o !== "goed" && o !== "fout" && o !== null)) throw new Error("Ongeldig oordeel");
    if (rij.steekproef !== null) steekproefBeoordeeld++;
    if (oordelen.includes("fout")) metKritiekeFout++;
    if (oordelen.includes(null)) onvolledig++;
    else {
      volledig++;
      if (!oordelen.includes("fout")) zonderKritiekeFout++;
    }
  }
  return { totaal: invoer.length, volledig, onvolledig, metKritiekeFout, zonderKritiekeFout, steekproefBeoordeeld, steekproefOmvangGehaald: steekproefBeoordeeld >= 30, doel: metKritiekeFout > 0 ? "niet gehaald" : steekproefBeoordeeld >= 30 && onvolledig === 0 ? "gehaald" : "onbekend" };
}


type Meetkaart = FeitVelden & {
  id: string;
  alleenLink?: boolean;
  ruw?: boolean;
  geverifieerd?: boolean;
  bronnen?: { href?: string; ft?: string; fd?: string }[];
};
type Brontekst = { tekst: string; volledig?: boolean };
type Opname = {
  gegenereerd: string;
  items: Meetkaart[];
  hoofdselectie?: Meetkaart[] | { items?: Meetkaart[] };
};

const strata = {
  nood: /\b(?:112|0900-0904|spoedeisend\w*|noodnummer|noodsituatie|acuut gevaar|levensgevaar|brandweer)\b/i,
  gezondheid: /\b(?:geneesmiddel\w*|medicijn\w*|vaccin\w*|patiënt\w*|gezondheid\w*|bijwerking\w*|ziekenhuis\w*|infectie\w*)\b/i,
  geld: /€|\b(?:euro|toetsrente|minimumloon|toeslag\w*|uitkering\w*|vergoeding\w*|subsidie\w*|belasting\w*)\b/i,
  wetgeving: /\b(?:wet|wetsvoorstel|wetgeving|wetswijziging|reglement|regeling|verbod|in werking)\b/i,
} as const;
type Stratum = keyof typeof strata | "overig";
const volgorde = [...Object.keys(strata), "overig"] as Stratum[];
const stratumVan = (tekst: string): Stratum => volgorde.find((s) => s !== "overig" && strata[s].test(tekst)) || "overig";
const volg = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const sleutel = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[.!?]$/, "");
function rang(tekst: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < tekst.length; i++) h = Math.imul(h ^ tekst.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const somVan = (i: Meetkaart) => ({ kop: i.kop || "", ai: i.ai || "", samenvatting: i.samenvatting || "", punten: i.punten ? [...i.punten] : [] });

/** Meet een vaste opname. Alleen volledige, letterlijk gedekte zinnen kunnen automatisch slagen. */
export function meetOpname(opname: Opname, bewijs: Record<string, Brontekst> = {}) {
  if (!Array.isArray(opname?.items) || typeof opname.gegenereerd !== "string" ||
      !/(?:Z|[+-]\d\d:\d\d)$/.test(opname.gegenereerd) || !Number.isFinite(Date.parse(opname.gegenereerd))) {
    throw new Error("Ongeldige dagopname");
  }
  const dag = ams(Date.parse(opname.gegenereerd)).iso;
  const perLink = new Map(Object.entries(bewijs).filter(([, b]) => typeof b?.tekst === "string" && !!b.tekst.trim())
    .map(([url, b]) => [normLink(url), b]));
  const kandidaten = opname.items.filter((i) => i && typeof i.id === "string" && i.id.trim() &&
    !i.alleenLink && !i.ruw && typeof i.samenvatting === "string" && i.samenvatting.trim())
    .map((i) => {
      const tekst = feitVelden(i).join("\n");
      const links = Array.isArray(i.bronnen) ? i.bronnen.filter((b) => typeof b?.href === "string" && b.href).map((b) => normLink(b.href!)) : [];
      const groep = stratumVan(tekst);
      return { i, tekst, links, groep, rang: rang(dag + ":" + i.id) };
    }).sort((a, b) => a.rang - b.rang || volg(a.i.id, b.i.id) || volg(a.tekst, b.tekst) || volg(a.links.join(), b.links.join()));
  const ids = new Set<string>(), urls = new Set<string>(), teksten = new Set<string>();
  const uniek = kandidaten.filter(({ i, links }) => {
    const sam = sleutel(i.samenvatting!);
    if (ids.has(i.id) || links.some((l) => urls.has(l)) || teksten.has(sam)) return false;
    ids.add(i.id);
    links.forEach((l) => urls.add(l));
    teksten.add(sam);
    return true;
  });
  const beschikbaar = new Map(volgorde.map((s) => [s, uniek.filter((x) => x.groep === s)]));
  // Eerst zes per stratum. Ongebruikte plaatsen gaan in rondes naar de gevoelige strata, dan naar overig.
  const gekozen = volgorde.flatMap((s) => beschikbaar.get(s)!.splice(0, 6));
  while (gekozen.length < 30 && volgorde.some((s) => beschikbaar.get(s)!.length)) {
    const gevoelig = volgorde.filter((s) => s !== "overig" && beschikbaar.get(s)!.length);
    for (const s of gevoelig.length ? gevoelig : ["overig" as const]) {
      if (gekozen.length >= 30) break;
      gekozen.push(beschikbaar.get(s)!.shift()!);
    }
  }

  const controles = gekozen.map(({ i, groep, links }) => {
    const bronnen = links.map((l) => perLink.get(l)).filter((b): b is Brontekst => !!b);
    const fragmenten = (i.bronnen || []).flatMap((b) => [b?.ft, b?.fd]).filter((s): s is string => typeof s === "string");
    const bron = [...bronnen.map((b) => b.tekst), ...fragmenten].join("\n");
    const volledig = bronnen.some((b) => b.volledig === true && feitzinnen(b.tekst).filter((z) => z.trim().split(/\s+/).length >= 5).length >= 2);
    const bewijsZinnen = new Set(bronnen.filter((b) => b.volledig === true).flatMap((b) => feitzinnen(b.tekst)).map(sleutel));
    const voorwaarde = voorwaardeFout(i, bron);
    const cijfers = volledig && (telefoonnummerFout(somVan(i), bron) || verzonnenCijfer(somVan(i), bron));
    const naam = volledig && gewisseldeNaam(i, bron);
    const redenen = [...(voorwaarde ? [voorwaarde] : []), ...(cijfers ? ["cijfer of telefoonnummer"] : []), ...(naam ? ["naam"] : [])];
    const gedekt = volledig && !!i.kop?.trim() && !!i.ai?.trim() && feitVelden(i).flatMap(feitzinnen).every((z) => bewijsZinnen.has(sleutel(z)));
    return {
      id: i.id, stratum: groep, oordeel: redenen.length ? "fout" : gedekt ? "goed" : "onbekend",
      brontekst: volledig ? "volledig" : bron.trim() ? "fragment" : "ontbreekt", redenen,
    };
  });
  const selectie = Array.isArray(opname.hoofdselectie) ? opname.hoofdselectie : opname.hoofdselectie?.items;
  const geldig = selectie?.filter((i) => i?.geverifieerd === true && !i.alleenLink && !i.ruw).length || 0;
  const perStratum = Object.fromEntries(volgorde.map((s) => [s, {
    beschikbaar: uniek.filter((k) => k.groep === s).length,
    gemeten: controles.filter((k) => k.stratum === s).length,
  }]));
  const kritiekeFouten = controles.filter((k) => k.oordeel === "fout").length;
  const onbekend = controles.filter((k) => k.oordeel === "onbekend").length;
  return {
    methode: "automatisch", dag, gegenereerd: opname.gegenereerd, beschikbareUniekeSamenvattingen: uniek.length, steekproef: controles.length,
    goed: controles.length - onbekend - kritiekeFouten, onbekend, kritiekeFouten,
    voorwaardeOfClaimVersterkt: controles.filter((k) => k.redenen.some((r) => r !== "naam" && r !== "cijfer of telefoonnummer")).length,
    mogelijkVerzonnenFeit: controles.filter((k) => k.redenen.includes("naam") || k.redenen.includes("cijfer of telefoonnummer")).length,
    verificatieSelectie: { totaal: selectie?.length ?? null, geldig, percentage: selectie?.length ? geldig / selectie.length * 100 : null },
    doel: kritiekeFouten || (selectie?.length && geldig !== selectie.length) ? "niet gehaald"
      : controles.length === 30 && !onbekend && selectie?.length ? "gehaald voor de automatische controles" : "onbekend",
    perStratum, controles,
  };
}
