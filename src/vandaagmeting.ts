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
  routine_gegenereerd?: string | null;
};
type Kaart = { id: string; links: string[]; tijd: number | null; item: Bericht };
type Observatie = { naam: string; dag: string; invoer: Kaart[]; respons: Kaart[]; vandaag: Kaart[] };
export type VandaagHistorie = Observatie[];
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

// Tel een ID eenmaal. Bewaar alle aangetroffen bronlinks en de oudste bekende tijd.
function perId(kaarten: Kaart[]) {
  const uit = new Map<string, Kaart>();
  for (const k of kaarten) {
    const eerder = uit.get(k.id);
    uit.set(k.id, eerder ? {
      ...eerder,
      links: uniek([...eerder.links, ...k.links]).sort(),
      tijd: eerder.tijd === null ? k.tijd : k.tijd === null ? eerder.tijd : Math.min(eerder.tijd, k.tijd),
    } : k);
  }
  return [...uit.values()];
}

const verliesSoorten = ["gebundeld", "ingetrokken", "uitgesloten", "onverklaard"] as const;
type Verlies = { id: string; soort: typeof verliesSoorten[number]; reden: string; naar: string[]; ontbrekendeLinks: string[] };

function magKaartPubliceren(k: Kaart) {
  return magPubliceren(k.item) && magPubliceren(publiekePrimaireKaart(veiligGepubliceerdItem(corrigeerItem(k.item))));
}

function vergelijk(invoer: Kaart[], uitvoer: Kaart[], intrekkingen: unknown[], dag: string, uitsluitingen: Map<string, string>) {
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
    let soort: Verlies["soort"] = "onverklaard";
    let reden = zelfdeId ? "bronlink ontbreekt" : "ID ontbreekt zonder volledig behoud van bronlinks op één kaart";
    if (k.item.ingetrokken || intrekkingen.some((v) => pastBij(v, artikelId(k.item) || k.id, dag))) {
      soort = "ingetrokken"; reden = "expliciete intrekking";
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
) {
  const begin = midnight(nu), gisteren = midnight(begin - 1), dag = ams(nu).iso;
  const gen = leesMeettijd(data.gegenereerd);
  const uurReferentie = data.uur?.gegenereerd;
  const uurGen = uurReferentie === undefined ? gen : leesMeettijd(uurReferentie);
  const routine = data.routine_gegenereerd;
  const gelezen: Dataset[] = [];
  const intrekkingen: unknown[] = [...INGETROKKEN_BERICHTEN];
  let passendeUur = NaN, passendeRoutine = NaN;
  const bronstatus = BRONNEN.map((bron) => {
    const tekst = bronnen[bron];
    const d = tekst == null ? null : leesDataset(tekst, bron === "data-vooraf");
    const tijd = leesMeettijd(d?.gegenereerd);
    // De publieke uurmerge laat de routinegeneratie weg. Het manifest kan de gebruikte asset leveren.
    const uurmergeBekend = (uurReferentie !== undefined && Number.isFinite(uurGen)) || Number.isFinite(passendeUur);
    const routinePast = routine === undefined ? tijd === gen || uurmergeBekend : tijd === leesMeettijd(routine);
    const generatiePast = bron === "uur" ? tijd === uurGen : bron === "data-vooraf" ? tijd === gen : routinePast;
    const passend = tijd >= begin && tijd <= nu && tijd <= gen && generatiePast;
    if (d && passend) {
      gelezen.push(d);
      if (bron === "uur") passendeUur = tijd;
      if (bron === "statisch") passendeRoutine = tijd;
    }
    const status = tekst == null ? "ontbreekt" : !d ? "onleesbaar" : passend ? "passend" : "andere generatie of meetdag";
    return { bron, status, gegenereerd: d?.gegenereerd ?? null, aantal: d?.items.length ?? null };
  });

  for (const d of [data, ...gelezen]) {
    if (Array.isArray(d.ingetrokken)) intrekkingen.push(...d.ingetrokken);
    intrekkingen.push(...maakKaarten(d.items.filter((k) => k?.ingetrokken), leesMeettijd(d.gegenereerd)).map((k) => artikelId(k.item) || k.id));
  }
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
  const uitsluitingen = new Map(invoerVersies.filter((k) => !geldigeIds.has(k.id))
    .map((k) => [k.id, "publicatieregel (magPubliceren of controle van de bronkaart)"]));
  const geldigeInvoer = invoer.filter((k) => !k.item.ingetrokken && !intrekkingen.some((v) => pastBij(v, artikelId(k.item) || k.id, dag)) && !uitsluitingen.has(k.id));
  const vandaagUitsluitingen = new Map([...uitsluitingen, ...[...clientRedenen].filter(([id]) => !eerdereGeldigeIds.has(id))]);
  const respons = maakKaarten(data.items, gen);
  const vandaag = maakKaarten(vandaagItems, gen);
  const responsVanVandaag = respons.filter(tijdensMeting), selectie = vandaag.filter(tijdensMeting);
  const tegenRespons = vergelijk(invoer, responsVanVandaag, intrekkingen, dag, uitsluitingen);
  const tegenVandaag = vergelijk(invoer, selectie, intrekkingen, dag, vandaagUitsluitingen);
  const sindsVorige = vorige ? {
    naam: vorige.naam,
    respons: vergelijk(perId(vorige.respons.filter(tijdensMeting)), responsVanVandaag, intrekkingen, dag, uitsluitingen),
    vandaag: vergelijk(perId(vorige.vandaag.filter(tijdensMeting)), selectie, intrekkingen, dag, vandaagUitsluitingen),
  } : null;
  historie.push({ naam, dag, invoer: actueel, respons, vandaag });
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
  // De uurmerge neemt de nieuwste generatie over. Alleen expliciet null bevestigt dat er geen routine was.
  const voorafBekend = Math.max(passendeUur, routine === null ? passendeUur : passendeRoutine) === gen;
  const signalen = [tegenRespons, tegenVandaag, sindsVorige?.respons, sindsVorige?.vandaag];
  const verlies = signalen.some((v) => v?.verschillen.some((x) => x.soort === "onverklaard"));
  const behoud: Doel = !voorafBekend || !geldigeInvoer.length || onbekendeInvoertijd.length ? "onbekend" : verlies ? "niet gehaald" : "gehaald";
  const behoudWaargenomen: Doel = verlies ? "niet gehaald" : invoer.length ? "gehaald" : "onbekend";
  return {
    bronstatus, eerdereOpnamen: eerdere.map((h) => h.naam), geldigeInvoer: geldigeInvoer.length, onbekendeInvoertijd, invoerNaMeetmoment,
    behoud, behoudWaargenomen, invoerVoorSelectie: voorafBekend ? "beschikbaar" : "onbekend",
    geenGisterenInVandaag: (afwijkingen.gisteren.length || afwijkingen.ouder.length ? "niet gehaald" : !vandaag.length || afwijkingen.onbekendeTijd.length ? "onbekend" : "gehaald") as Doel,
    respons: { aantal: respons.length, ...dagAfwijkingen(respons), vergelijking: tegenRespons },
    vandaag: { aantal: vandaag.length, ...afwijkingen, vergelijking: tegenVandaag },
    sindsVorige,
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
    `  Invoer: ${m.bronstatus.map((b) => `${b.bron} ${b.status}${b.gegenereerd ? ` (${b.gegenereerd})` : ""}`).join(", ")}; eerder op de dag: ${lijst(m.eerdereOpnamen)}`,
    `  Geldige invoer: ${m.geldigeInvoer}; onbekende invoertijd: ${lijst(m.onbekendeInvoertijd)}; na meetmoment: ${lijst(m.invoerNaMeetmoment)}`,
    `  Volledige respons: ${m.respons.aantal}; gisteren: ${lijst(m.respons.gisteren)}; ouder: ${lijst(m.respons.ouder)}; onbekende tijd: ${lijst(m.respons.onbekendeTijd)}; na meetmoment: ${lijst(m.respons.naMeetmoment)}`,
    `  Volledige Vandaag-weergave: ${m.vandaag.aantal}; gisteren: ${lijst(m.vandaag.gisteren)}; ouder: ${lijst(m.vandaag.ouder)}; onbekende tijd: ${lijst(m.vandaag.onbekendeTijd)}; na meetmoment: ${lijst(m.vandaag.naMeetmoment)}`,
    ...toon("Invoer → respons", m.respons.vergelijking),
    ...toon("Invoer → Vandaag", m.vandaag.vergelijking),
    ...(m.sindsVorige ? [...toon(`Sinds ${m.sindsVorige.naam} → respons`, m.sindsVorige.respons), ...toon(`Sinds ${m.sindsVorige.naam} → Vandaag`, m.sindsVorige.vandaag)] : []),
    `  Tijdsdekking: ${m.tijdsdekking}; vroege invoer t/m 06:00: ${m.vroegeInvoer}; oudste (respons / Vandaag): ${m.oudsteRespons?.tijd ?? "onbekend"} / ${m.oudsteVandaag?.tijd ?? "onbekend"}`,
    `  Oudste Vandaag ≤06:00: ${m.oudsteUiterlijkZes}${m.doelmoment ? "" : " (buiten doelmoment)"}; de oudste kaart geeft enkel het begin van de gemeten spanne aan.`,
    "  Uur Amsterdam (start UTC) | geldige bekende invoer | respons | Vandaag | onverklaarde Vandaag-ID's",
    ...m.uren.map((u) => `    ${u.uur} (${u.startUtc.slice(11, 16)}) | ${u.invoer ?? "?"} | ${u.respons} | ${u.vandaag} | ${lijst(u.onverklaard)}`),
  ];
}
