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
import { publicatieTijd } from "./vandaag";

type Bericht = Partial<Item> & { ingetrokken?: boolean };
type Dataset = {
  gegenereerd: string;
  items: Bericht[];
  ingetrokken?: unknown[];
  uur?: { gegenereerd?: string };
  routine_gegenereerd?: string;
};
type Kaart = { id: string; links: string[]; tijd: number | null; item: Bericht };
type Observatie = { naam: string; dag: string; respons: Kaart[]; vandaag: Kaart[] };
export type VandaagHistorie = Observatie[];
const UUR = 3600e3;
const BRONNEN = ["uur", "data-vooraf", "statisch"] as const;
const uniek = <T>(waarden: T[]) => [...new Set(waarden)];
const iso = (t: number) => new Date(t).toISOString();

function leesDataset(tekst: string, vooraf: boolean): Dataset | null {
  try {
    const json = vooraf && !tekst.trimStart().startsWith("{") ? tekst.split("\n").slice(2).join("\n") : tekst;
    const d = JSON.parse(json);
    return Array.isArray(d?.items) && typeof d.gegenereerd === "string" && Number.isFinite(Date.parse(d.gegenereerd)) ? d : null;
  } catch { return null; }
}

function maakKaarten(items: Bericht[], gen: number, nu: number): Kaart[] {
  return items.map((item, n) => {
    const kaart = { ...item, kop: typeof item?.kop === "string" ? item.kop : "", bronnen: Array.isArray(item?.bronnen) ? item.bronnen.filter((b) => typeof b?.href === "string") : [] };
    const tijd = (typeof kaart.t === "number" && kaart.t > 0 ? publicatieTijd(kaart.t, nu) : null) ?? tijdstip(kaart.tijd, gen);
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
    const ontbrekendeLinks = k.links.filter((l) => !dragers.has(l));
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
  const gen = Date.parse(data.gegenereerd);
  const gelezen: Dataset[] = [];
  const intrekkingen: unknown[] = [...INGETROKKEN_BERICHTEN];
  const bronstatus = BRONNEN.map((bron) => {
    const tekst = bronnen[bron];
    const d = tekst == null ? null : leesDataset(tekst, bron === "data-vooraf");
    const tijd = d ? Date.parse(d.gegenereerd) : null;
    const referentie = bron === "uur" ? data.uur?.gegenereerd : bron === "statisch" ? data.routine_gegenereerd : undefined;
    const passend = tijd !== null && tijd >= begin && tijd <= nu && tijd === (referentie ? Date.parse(referentie) : gen);
    if (d && passend) gelezen.push(d);
    const status = tekst == null ? "ontbreekt" : !d ? "onleesbaar" : passend ? "passend" : "andere generatie of meetdag";
    return { bron, status, gegenereerd: d?.gegenereerd ?? null, aantal: d?.items.length ?? null };
  });

  for (const d of [data, ...gelezen]) {
    if (Array.isArray(d.ingetrokken)) intrekkingen.push(...d.ingetrokken);
    intrekkingen.push(...maakKaarten(d.items.filter((k) => k?.ingetrokken), Date.parse(d.gegenereerd), nu).map((k) => artikelId(k.item) || k.id));
  }
  const tijdensMeting = (k: Kaart) => k.tijd !== null && k.tijd >= begin && k.tijd <= nu;
  const eerdere = historie.filter((h) => h.dag === dag);
  const vorige = eerdere.at(-1);
  const actueel = gelezen.flatMap((d) => maakKaarten(d.items, Date.parse(d.gegenereerd), nu));
  const invoer = perId([...actueel, ...eerdere.flatMap((h) => [...h.vandaag, ...h.respons])].filter(tijdensMeting));
  const actieveVersies = new Set(actueel.filter(magKaartPubliceren).map((k) => k.id));
  const uitsluitingen = new Map(actueel.filter((k) => tijdensMeting(k) && !actieveVersies.has(k.id))
    .map((k) => [k.id, "publicatieregel (magPubliceren of controle van de bronkaart)"]));
  const geldigeInvoer = invoer.filter((k) => !k.item.ingetrokken && !intrekkingen.some((v) => pastBij(v, artikelId(k.item) || k.id, dag)) && !uitsluitingen.has(k.id));
  const vandaagUitsluitingen = new Map([...uitsluitingen, ...clientRedenen]);
  const respons = maakKaarten(data.items, gen, nu);
  const vandaag = maakKaarten(vandaagItems, gen, nu);
  const responsVanVandaag = respons.filter(tijdensMeting), selectie = vandaag.filter(tijdensMeting);
  const tegenRespons = vergelijk(invoer, responsVanVandaag, intrekkingen, dag, uitsluitingen);
  const tegenVandaag = vergelijk(invoer, selectie, intrekkingen, dag, vandaagUitsluitingen);
  const sindsVorige = vorige ? {
    naam: vorige.naam,
    respons: vergelijk(perId(vorige.respons.filter(tijdensMeting)), responsVanVandaag, intrekkingen, dag, uitsluitingen),
    vandaag: vergelijk(perId(vorige.vandaag.filter(tijdensMeting)), selectie, intrekkingen, dag, vandaagUitsluitingen),
  } : null;
  historie.push({ naam, dag, respons, vandaag });
  const dagAfwijkingen = (kaarten: Kaart[]) => ({
    gisteren: kaarten.filter((k) => k.tijd !== null && k.tijd >= gisteren && k.tijd < begin).map((k) => k.id),
    ouder: kaarten.filter((k) => k.tijd !== null && k.tijd < gisteren).map((k) => k.id),
    onbekendeTijd: kaarten.filter((k) => k.tijd === null).map((k) => k.id),
    naMeetmoment: kaarten.filter((k) => k.tijd !== null && k.tijd > nu).map((k) => k.id),
  });
  const afwijkingen = dagAfwijkingen(vandaag);
  const ochtend = amsTijdstip(nu, 6, 0)!;
  const vroegeInvoer = geldigeInvoer.filter((k) => k.tijd! <= ochtend).length;
  const oudste = (kaarten: Kaart[]) => kaarten.filter(tijdensMeting).reduce<number | null>((t, k) => t === null ? k.tijd : Math.min(t, k.tijd!), null);
  const oudsteVandaag = oudste(vandaag), oudsteRespons = oudste(respons);
  const meetuur = ams(nu);
  const doelmoment = (meetuur.h === 12 || meetuur.h === 21) && meetuur.min === 0;
  const onbekendeInvoertijd = perId(actueel.filter((k) => k.tijd === null)).map((k) => k.id);
  const voorafBekend = bronstatus.some((b) => b.bron === "uur" && b.status === "passend") &&
    (!data.routine_gegenereerd || bronstatus.some((b) => b.bron === "statisch" && b.status === "passend"));
  const signalen = [tegenRespons, tegenVandaag, sindsVorige?.respons, sindsVorige?.vandaag];
  const verlies = signalen.some((v) => v?.verschillen.some((x) => x.soort === "onverklaard"));
  const behoud: Doel = !voorafBekend || !geldigeInvoer.length || onbekendeInvoertijd.length ? "onbekend" : verlies ? "niet gehaald" : "gehaald";
  const behoudWaargenomen: Doel = verlies ? "niet gehaald" : invoer.length ? "gehaald" : "onbekend";
  return {
    bronstatus, eerdereOpnamen: eerdere.map((h) => h.naam), geldigeInvoer: geldigeInvoer.length, onbekendeInvoertijd,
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
    `  Geldige invoer: ${m.geldigeInvoer}; onbekende invoertijd: ${lijst(m.onbekendeInvoertijd)}`,
    `  Volledige respons: ${m.respons.aantal}; gisteren: ${lijst(m.respons.gisteren)}; ouder: ${lijst(m.respons.ouder)}; onbekende tijd: ${lijst(m.respons.onbekendeTijd)}`,
    `  Volledige Vandaag-weergave: ${m.vandaag.aantal}; gisteren: ${lijst(m.vandaag.gisteren)}; ouder: ${lijst(m.vandaag.ouder)}; onbekende tijd: ${lijst(m.vandaag.onbekendeTijd)}`,
    ...toon("Invoer → respons", m.respons.vergelijking),
    ...toon("Invoer → Vandaag", m.vandaag.vergelijking),
    ...(m.sindsVorige ? [...toon(`Sinds ${m.sindsVorige.naam} → respons`, m.sindsVorige.respons), ...toon(`Sinds ${m.sindsVorige.naam} → Vandaag`, m.sindsVorige.vandaag)] : []),
    `  Tijdsdekking: ${m.tijdsdekking}; vroege invoer t/m 06:00: ${m.vroegeInvoer}; oudste (respons / Vandaag): ${m.oudsteRespons?.tijd ?? "onbekend"} / ${m.oudsteVandaag?.tijd ?? "onbekend"}`,
    `  Oudste Vandaag ≤06:00: ${m.oudsteUiterlijkZes}${m.doelmoment ? "" : " (buiten doelmoment)"}; de oudste kaart geeft enkel het begin van de gemeten spanne aan.`,
    "  Uur Amsterdam (start UTC) | geldige bekende invoer | respons | Vandaag | onverklaarde Vandaag-ID's",
    ...m.uren.map((u) => `    ${u.uur} (${u.startUtc.slice(11, 16)}) | ${u.invoer ?? "?"} | ${u.respons} | ${u.vandaag} | ${lijst(u.onverklaard)}`),
  ];
}
