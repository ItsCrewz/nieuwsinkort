// Offline bewijs voor #1619, met de meettijd als enige klok.
import { artikelId } from "./artikelid";
import { bewaarId } from "./bewaard";
import { corrigeerItem, INGETROKKEN_BERICHTEN, pastBij } from "./correcties";
import { tijdstip } from "./filters";
import { normLink } from "./linknorm";
import { publiekePrimaireKaart } from "./primaire-bronnen";
import { magPubliceren, verwijderdeBronNaam } from "./publicatie";
import { veiligGepubliceerdItem } from "./publicatie-verificatie";
import { bronlinksVan, type Doel } from "./samenvoegcontrole";
import { ams, amsTijdstip, midnight } from "./tijd";
import type { Item } from "./types";
import { veiligeUrl } from "./url";

type Bericht = Partial<Item> & { ingetrokken?: boolean };
type Dataset = {
  gegenereerd: string;
  items: Bericht[];
  ingetrokken?: unknown[];
  uur?: { gegenereerd?: string };
  dagVervangen?: { id: string; reden: string }[];
  routine_gegenereerd?: string | null;
};
type Kaart = { id: string; links: string[]; tijd: number | null; item: Bericht };
type ClientStappen = { uitsluitingen: (string | undefined)[]; voorDagfilter: Item[] };
type Observatie = { naam: string; dag: string; invoer: Kaart[]; respons: Kaart[]; vandaag: Kaart[]; intrekkingen: unknown[] };
export type VandaagHistorie = Observatie[];
export type Responsbron = "statisch" | "uurmerge" | "data-vooraf";
const UUR = 3600e3;
const BRONNEN = ["uur", "data-vooraf", "statisch"] as const;
const uniek = <T>(waarden: T[]) => [...new Set(waarden)];
const iso = (t: number) => new Date(t).toISOString();
const TIJDZONE_ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;

export function leesMeettijd(waarde: unknown) {
  return typeof waarde === "string" && TIJDZONE_ISO.test(waarde) ? Date.parse(waarde) : NaN;
}

function leesDataset(tekst: string, vooraf: boolean): Dataset | null {
  try {
    const json = vooraf && !tekst.trimStart().startsWith("{") ? tekst.split("\n").slice(2).join("\n") : tekst;
    const d = JSON.parse(json);
    return Array.isArray(d?.items) && Number.isFinite(leesMeettijd(d.gegenereerd)) ? d : null;
  } catch { return null; }
}

function maakKaarten(items: Bericht[], gen: number): Kaart[] {
  return items.map((item, n) => {
    const kaart = { ...item, kop: typeof item?.kop === "string" ? item.kop : "", bronnen: Array.isArray(item?.bronnen) ? item.bronnen.filter((b) => typeof b?.href === "string") : [] };
    const tijd = typeof kaart.t === "number" && Number.isFinite(kaart.t) && kaart.t > 0 ? kaart.t
      : Number.isFinite(gen) ? tijdstip(kaart.tijd, gen) : null;
    return {
      id: kaart.kop || artikelId(kaart) ? bewaarId(kaart as Item) : `zonder-id:${n + 1}`,
      links: uniek(bronlinksVan(kaart).filter((l) => veiligeUrl(l)).map(normLink)).sort(),
      tijd, item: kaart,
    };
  });
}

// Alleen geldige versies leveren bronlinks en tijd. Eén afgekeurde versie volstaat voor de uitsluitingsreden.
function perId(kaarten: Kaart[]) {
  const uit = new Map<string, { kaart: Kaart; geldig: boolean }>();
  for (const k of kaarten) {
    const eerder = uit.get(k.id);
    const geldig = magKaartPubliceren(k);
    if (!eerder || (!eerder.geldig && geldig)) uit.set(k.id, { kaart: k, geldig });
    else if (eerder.geldig && geldig) {
      const { kaart } = eerder;
      eerder.kaart = {
        ...kaart,
        links: uniek([...kaart.links, ...k.links]).sort(),
        tijd: kaart.tijd === null ? k.tijd : k.tijd === null ? kaart.tijd : Math.min(kaart.tijd, k.tijd),
      };
    }
  }
  return [...uit.values()].map(({ kaart }) => kaart);
}

const verliesSoorten = ["gebundeld", "ingetrokken", "uitgesloten", "dagfilter", "onverklaard"] as const;
type Verlies = { id: string; soort: typeof verliesSoorten[number]; reden: string; naar: string[]; ontbrekendeLinks: string[] };

function magKaartPubliceren(k: Kaart) {
  return !k.item.ingetrokken && magPubliceren(k.item) && magPubliceren(publiekePrimaireKaart(veiligGepubliceerdItem(corrigeerItem(k.item))));
}

function vergelijk(invoer: Kaart[], uitvoer: Kaart[], intrekkingen: unknown[], dag: string, uitsluitingen: Map<string, string>, dagfilter?: Map<string, string>) {
  const ids = new Set(uitvoer.map((k) => k.id));
  const dragers = new Map<string, Kaart[]>();
  for (const k of uitvoer) for (const link of k.links) {
    const lijst = dragers.get(link);
    if (lijst) lijst.push(k); else dragers.set(link, [k]);
  }
  const verschillen: Verlies[] = [];
  for (const k of invoer) {
    const zelfdeId = ids.has(k.id);
    const ontbrekendeLinks = k.links.filter((l) => !dragers.get(l)?.some((o) => !zelfdeId || o.id === k.id));
    if (zelfdeId && !ontbrekendeLinks.length) continue;
    const naar = uniek(k.links.flatMap((l) => (dragers.get(l) ?? []).map((o) => o.id))).sort();
    const uitgeslotenLinks = new Set((k.item.bronnen ?? []).filter((b) => verwijderdeBronNaam(b.site, b.href)).map((b) => normLink(b.href)));
    const uitsluiting = uitsluitingen.get(k.id);
    const filterReden = dagfilter?.get(k.id);
    let soort: Verlies["soort"] = "onverklaard";
    let reden = zelfdeId ? "bronlink ontbreekt" : "ID ontbreekt zonder volledig behoud van bronlinks op één kaart";
    if (k.item.ingetrokken || intrekkingen.some((v) => pastBij(v, artikelId(k.item) || k.id, dag))) {
      soort = "ingetrokken"; reden = "expliciete intrekking";
    } else if (!zelfdeId && filterReden) {
      soort = "dagfilter"; reden = filterReden;
    } else if (!zelfdeId && k.links.length && (dragers.get(k.links[0]) ?? []).some((o) => k.links.every((l) => o.links.includes(l)))) {
      soort = "gebundeld"; reden = "alle bronlinks staan samen op een andere kaart";
    } else if (!zelfdeId && uitsluiting) {
      soort = "uitgesloten"; reden = uitsluiting;
    } else if (zelfdeId && ontbrekendeLinks.every((l) => uitgeslotenLinks.has(l))) {
      soort = "uitgesloten"; reden = "bronlink van verwijderde nieuwsbron";
    }
    verschillen.push({ id: k.id, soort, reden, naar, ontbrekendeLinks });
  }
  const invoerIds = new Set(invoer.map((k) => k.id));
  const invoerLinks = new Set(invoer.flatMap((k) => k.links));
  return {
    vergeleken: invoer.length,
    verschillen,
    alleenUitvoer: uitvoer.filter((k) => !invoerIds.has(k.id)).map((k) => k.id),
    nieuweBronlinks: uitvoer.flatMap((k) => {
      const links = k.links.filter((l) => !invoerLinks.has(l));
      return links.length ? [{ id: k.id, links }] : [];
    }),
  };
}

function tellingPerUur(invoer: Kaart[], respons: Kaart[], vandaag: Kaart[], begin: number, nu: number, verschillen: Verlies[]) {
  const onverklaard = new Set(verschillen.filter((v) => v.soort === "onverklaard").map((v) => v.id));
  const uren = [];
  for (let start = begin; start <= nu; start += UUR) {
    const inUur = (k: Kaart) => k.tijd !== null && k.tijd >= start && k.tijd < start + UUR && k.tijd <= nu;
    const invoerUur = invoer.filter(inUur);
    uren.push({
      uur: ams(start).hhmm, startUtc: iso(start),
      invoer: invoer.length ? invoerUur.length : null,
      respons: respons.filter(inUur).length, vandaag: vandaag.filter(inUur).length,
      onverklaard: invoerUur.filter((k) => onverklaard.has(k.id)).map((k) => k.id),
    });
  }
  return uren;
}

export function meetVandaag(
  naam: string, nu: number, data: Dataset, bronnen: Record<string, string | null>,
  vandaagItems: Item[], historie: VandaagHistorie, clientRedenen: Map<string, string>,
  responsbron?: Responsbron, clientStappen?: ClientStappen,
) {
  const begin = midnight(nu), gisteren = midnight(begin - 1), dag = ams(nu).iso;
  const gen = leesMeettijd(data.gegenereerd);
  const routine = data.routine_gegenereerd;
  const heeftRoutineVeld = routine === null || Number.isFinite(leesMeettijd(routine));
  const uurGen = leesMeettijd(data.uur?.gegenereerd);
  const route = responsbron ?? (heeftRoutineVeld ? "uurmerge" : "onbekend");
  const uurReferentie = data.uur === undefined && heeftRoutineVeld ? gen : uurGen;
  const gelezen: Dataset[] = [];
  const nieuweIntrekkingen: unknown[] = [];
  let passendeUur = NaN, passendeStatisch = NaN, statischBuitenMeetdag = false, statischZonderRoutine = false;
  const bronstatus = BRONNEN.map((bron) => {
    const tekst = bronnen[bron];
    const d = tekst == null ? null : leesDataset(tekst, bron === "data-vooraf");
    const tijd = leesMeettijd(d?.gegenereerd);
    const gebruikt = route === "uurmerge" ? bron === "uur" || (bron === "statisch" && routine !== null) : route === bron;
    // De publieke uurmerge laat de routinegeneratie weg. Het manifest wijst de gebruikte asset aan.
    const verwacht = bron === "uur" ? uurReferentie : bron === "statisch" && route === "uurmerge"
      ? (routine === undefined ? tijd : leesMeettijd(routine)) : gen;
    const binnenMeetdag = Number.isFinite(tijd) && ams(tijd).iso === dag;
    const passend = gebruikt && binnenMeetdag && tijd <= nu && tijd <= gen && tijd === verwacht;
    if (bron === "statisch" && gebruikt && d && !binnenMeetdag) statischBuitenMeetdag = true;
    // De echte merge neemt routinekaarten alleen op bij dezelfde Amsterdamse dag.
    const oudereAsset = bron === "statisch" && route === "uurmerge" && routine === undefined && tijd < begin;
    if (oudereAsset) statischZonderRoutine = true;
    if (d && passend) {
      gelezen.push(d);
      if (bron === "uur") passendeUur = tijd;
      if (bron === "statisch") passendeStatisch = tijd;
    }
    const status = tekst == null ? "ontbreekt" : !d ? "onleesbaar" : route === "onbekend" ? "gebruik onbekend"
      : !gebruikt || oudereAsset ? "ongebruikt" : passend ? "passend" : "andere generatie of meetdag";
    return { bron, status, gegenereerd: d?.gegenereerd ?? null, aantal: d?.items.length ?? null };
  });

  for (const d of [data, ...gelezen]) {
    if (Array.isArray(d.ingetrokken)) nieuweIntrekkingen.push(...d.ingetrokken);
    nieuweIntrekkingen.push(...maakKaarten(d.items.filter((k) => k?.ingetrokken), leesMeettijd(d.gegenereerd)).map((k) => artikelId(k.item) || k.id));
  }
  const intrekkingen = [...INGETROKKEN_BERICHTEN, ...historie.flatMap((h) => h.intrekkingen), ...nieuweIntrekkingen];
  const tijdensMeting = (k: Kaart) => k.tijd !== null && k.tijd >= begin && k.tijd <= nu;
  const eerdere = historie.filter((h) => h.dag === dag);
  const vorige = eerdere.at(-1);
  const actueel = gelezen.flatMap((d) => maakKaarten(d.items, leesMeettijd(d.gegenereerd)));
  const bronkaarten = [...actueel, ...eerdere.flatMap((h) => h.invoer)];
  const eerderGepubliceerd = eerdere.flatMap((h) => [...h.vandaag, ...h.respons]).filter(tijdensMeting);
  const eerdereGeldigeIds = new Set(eerderGepubliceerd.filter(magKaartPubliceren).map((k) => k.id));
  const invoerVersies = bronkaarten.filter(tijdensMeting);
  const invoer = perId([...invoerVersies, ...eerderGepubliceerd]);
  const geldigeIds = new Set([...eerdereGeldigeIds, ...invoerVersies.filter(magKaartPubliceren).map((k) => k.id)]);
  // De Worker legt vast waarom hij een eerder gepubliceerde kaart niet heeft teruggezet (#1653). Die redenen staan alleen in `uur`:
  // ook bij een respons uit data-vooraf (die ze weglaat) lezen we de generatie waaruit hij is gemaakt.
  const uurBron = route === "data-vooraf" && bronnen.uur ? leesDataset(bronnen.uur, false) : null;
  const uurBronTijd = leesMeettijd(uurBron?.gegenereerd);
  const redenBronnen = uurBron && uurBronTijd === (Number.isFinite(uurGen) ? uurGen : gen) && uurBronTijd <= nu && ams(uurBronTijd).iso === dag ? [uurBron] : gelezen;
  const vervangen = redenBronnen.flatMap((d) => Array.isArray(d.dagVervangen) ? d.dagVervangen : []).map((v) => [v.id, `Worker: ${v.reden}`] as const);
  const uitsluitingen = new Map([...vervangen, ...invoerVersies.filter((k) => !geldigeIds.has(k.id))
    .map((k) => [k.id, "publicatieregel (magPubliceren of controle van de bronkaart)"] as const)]);
  const geldigeInvoer = invoer.filter((k) => !k.item.ingetrokken && !intrekkingen.some((v) => pastBij(v, artikelId(k.item) || k.id, dag)) && !uitsluitingen.has(k.id));
  const vandaagUitsluitingen = new Map([...uitsluitingen, ...[...clientRedenen].filter(([id]) => !eerdereGeldigeIds.has(id))]);
  const respons = maakKaarten(data.items, gen);
  const vandaag = maakKaarten(vandaagItems, gen);
  const responsVanVandaag = respons.filter(tijdensMeting), selectie = vandaag.filter(tijdensMeting);
  const tegenRespons = vergelijk(invoer, responsVanVandaag, intrekkingen, dag, uitsluitingen);
  const tegenVandaag = vergelijk(invoer, selectie, intrekkingen, dag, vandaagUitsluitingen);
  const directeUitsluitingen = new Map(clientRedenen);
  clientStappen?.uitsluitingen.forEach((reden, n) => {
    if (reden) directeUitsluitingen.set(respons[n].id, reden);
  });
  const dagfilter = new Map(maakKaarten(clientStappen?.voorDagfilter ?? [], gen).map((k) => [
    k.id, k.tijd !== null && k.tijd < begin && k.tijd >= gisteren ? "Vandaag-filter: kaart van gisteren" : "kaart valt buiten het Vandaag-filter",
  ]));
  const responsNaarVandaag = vergelijk(perId(respons), vandaag, intrekkingen, dag, directeUitsluitingen, dagfilter);
  const sindsVorige = vorige ? {
    naam: vorige.naam,
    respons: vergelijk(perId(vorige.respons.filter(tijdensMeting)), responsVanVandaag, intrekkingen, dag, uitsluitingen),
    vandaag: vergelijk(perId(vorige.vandaag.filter(tijdensMeting)), selectie, intrekkingen, dag, vandaagUitsluitingen),
  } : null;
  historie.push({ naam, dag, invoer: actueel, respons, vandaag, intrekkingen: nieuweIntrekkingen });
  const naMeetmoment = (kaarten: Kaart[]) => kaarten.filter((k) => k.tijd !== null && k.tijd > nu).map((k) => k.id);
  const dagAfwijkingen = (kaarten: Kaart[]) => ({
    gisteren: kaarten.filter((k) => k.tijd !== null && k.tijd >= gisteren && k.tijd < begin).map((k) => k.id),
    ouder: kaarten.filter((k) => k.tijd !== null && k.tijd < gisteren).map((k) => k.id),
    onbekendeTijd: kaarten.filter((k) => k.tijd === null).map((k) => k.id),
    naMeetmoment: naMeetmoment(kaarten),
  });
  const afwijkingen = dagAfwijkingen(vandaag);
  const ochtend = amsTijdstip(nu, 6, 0)!;
  const vroegeInvoer = geldigeInvoer.filter((k) => k.tijd! <= ochtend).length;
  const oudste = (kaarten: Kaart[]) => kaarten.filter(tijdensMeting).reduce<number | null>((t, k) => t === null ? k.tijd : Math.min(t, k.tijd!), null);
  const oudsteVandaag = oudste(vandaag), oudsteRespons = oudste(respons);
  const meetuur = ams(nu);
  const doelmoment = (meetuur.h === 12 || meetuur.h === 21) && meetuur.min === 0;
  const onbekendeInvoertijd = perId(actueel.filter((k) => k.tijd === null)).map((k) => k.id);
  const invoerNaMeetmoment = uniek(naMeetmoment(actueel));
  // De uurmerge neemt de nieuwste generatie over van de invoer die daadwerkelijk meedeed.
  const voorafBekend = route === "statisch" ? passendeStatisch === gen
    : route === "uurmerge" && Math.max(passendeUur, routine === null || statischZonderRoutine ? passendeUur : passendeStatisch) === gen;
  const invoerReden = voorafBekend ? null
    : statischBuitenMeetdag ? "statische asset valt buiten de meetdag"
      : route === "onbekend" ? "herkomst van de respons is niet vastgesteld"
        : route === "data-vooraf" ? "data-vooraf heeft de selectie al doorlopen"
          : "de gebruikte invoer en generaties zijn niet volledig aangetoond";
  const signalen = [tegenRespons, tegenVandaag, responsNaarVandaag, sindsVorige?.respons, sindsVorige?.vandaag];
  const verlies = signalen.some((v) => v?.verschillen.some((x) => x.soort === "onverklaard"));
  const behoud: Doel = !voorafBekend || !geldigeInvoer.length || onbekendeInvoertijd.length ? "onbekend" : verlies ? "niet gehaald" : "gehaald";
  const behoudWaargenomen: Doel = verlies ? "niet gehaald" : invoer.length || respons.length ? "gehaald" : "onbekend";
  return {
    responsbron: route, bronstatus, invoerReden, eerdereOpnamen: eerdere.map((h) => h.naam), geldigeInvoer: geldigeInvoer.length, onbekendeInvoertijd, invoerNaMeetmoment,
    behoud, behoudWaargenomen, invoerVoorSelectie: voorafBekend ? "beschikbaar" : "onbekend",
    geenGisterenInVandaag: (afwijkingen.gisteren.length || afwijkingen.ouder.length ? "niet gehaald" : !vandaag.length || afwijkingen.onbekendeTijd.length ? "onbekend" : "gehaald") as Doel,
    respons: { aantal: respons.length, ...dagAfwijkingen(respons), vergelijking: tegenRespons },
    vandaag: { aantal: vandaag.length, ...afwijkingen, vergelijking: tegenVandaag },
    responsNaarVandaag, sindsVorige,
    uren: tellingPerUur(geldigeInvoer, respons, vandaag, begin, nu, tegenVandaag.verschillen),
    tijdsdekking: vroegeInvoer ? "vroege invoer waargenomen" : "onbekend",
    vroegeInvoer,
    oudsteRespons: oudsteRespons === null ? null : { tijd: ams(oudsteRespons).hhmm, utc: iso(oudsteRespons) },
    oudsteVandaag: oudsteVandaag === null ? null : { tijd: ams(oudsteVandaag).hhmm, utc: iso(oudsteVandaag) },
    doelmoment,
    oudsteUiterlijkZes: (!vroegeInvoer ? "onbekend" : oudsteVandaag !== null && oudsteVandaag <= ochtend ? "gehaald" : "niet gehaald") as Doel,
  };
}

export function vandaagRegels(m: ReturnType<typeof meetVandaag>) {
  const lijst = (ids: string[]) => ids.join(", ") || "—";
  const toon = (naam: string, x: ReturnType<typeof vergelijk>) => [
    `  ${naam}: ${x.vergeleken} invoer-ID's, ${x.alleenUitvoer.length} uitvoer-ID's zonder bekende tegenhanger, ${x.nieuweBronlinks.length} uitvoerkaarten met links buiten de bekende invoer`,
    ...verliesSoorten.map((soort) => `    ${soort === "onverklaard" ? "ONVERKLAARD" : soort}: ${lijst(x.verschillen.filter((v) => v.soort === soort).map((v) => v.id))}`),
  ];
  return [
    `Vandaag vanaf middernacht (#1619): volledig behoud ${m.behoud}; behoud bekende kaarten ${m.behoudWaargenomen}; invoer vóór selectie ${m.invoerVoorSelectie}; geen oudere kaarten in Vandaag ${m.geenGisterenInVandaag}`,
    `  Herkomst respons: ${m.responsbron}${m.invoerReden ? ` (${m.invoerReden})` : ""}`,
    `  Invoer: ${m.bronstatus.map((b) => `${b.bron} ${b.status}${b.gegenereerd ? ` (${b.gegenereerd})` : ""}`).join(", ")}; eerder op de dag: ${lijst(m.eerdereOpnamen)}`,
    `  Geldige invoer: ${m.geldigeInvoer}; onbekende invoertijd: ${lijst(m.onbekendeInvoertijd)}; na meetmoment: ${lijst(m.invoerNaMeetmoment)}`,
    `  Volledige respons: ${m.respons.aantal}; gisteren: ${lijst(m.respons.gisteren)}; ouder: ${lijst(m.respons.ouder)}; onbekende tijd: ${lijst(m.respons.onbekendeTijd)}; na meetmoment: ${lijst(m.respons.naMeetmoment)}`,
    `  Volledige Vandaag-weergave: ${m.vandaag.aantal}; gisteren: ${lijst(m.vandaag.gisteren)}; ouder: ${lijst(m.vandaag.ouder)}; onbekende tijd: ${lijst(m.vandaag.onbekendeTijd)}; na meetmoment: ${lijst(m.vandaag.naMeetmoment)}`,
    ...toon("Invoer → respons", m.respons.vergelijking),
    ...toon("Invoer → Vandaag", m.vandaag.vergelijking),
    ...toon("Respons → Vandaag", m.responsNaarVandaag),
    ...m.responsNaarVandaag.verschillen.map(({ id, reden }) => `    ${id}: ${reden}`),
    ...(m.sindsVorige ? [...toon(`Sinds ${m.sindsVorige.naam} → respons`, m.sindsVorige.respons), ...toon(`Sinds ${m.sindsVorige.naam} → Vandaag`, m.sindsVorige.vandaag)] : []),
    `  Tijdsdekking: ${m.tijdsdekking}; vroege invoer t/m 06:00: ${m.vroegeInvoer}; oudste (respons / Vandaag): ${m.oudsteRespons?.tijd ?? "onbekend"} / ${m.oudsteVandaag?.tijd ?? "onbekend"}`,
    `  Oudste Vandaag ≤06:00: ${m.oudsteUiterlijkZes}${m.doelmoment ? "" : " (buiten doelmoment)"}; de oudste kaart geeft enkel het begin van de gemeten spanne aan.`,
    "  Uur Amsterdam (start UTC) | geldige bekende invoer | respons | Vandaag | onverklaarde Vandaag-ID's",
    ...m.uren.map((u) => `    ${u.uur} (${u.startUtc.slice(11, 16)}) | ${u.invoer ?? "?"} | ${u.respons} | ${u.vandaag} | ${lijst(u.onverklaard)}`),
  ];
}
