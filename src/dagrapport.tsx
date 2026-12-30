// Offline dagrapport (#1616): dagfeed, API-hoofdselectie, standaard-Home en rubriek Nederland per opgeslagen meetmoment.
// Alleen voor scripts/dagrapport.mjs en de tests; niet door de site geïmporteerd. Geen netwerk, rekenmoment = meettijd uit het manifest.
import { renderToStaticMarkup } from "react-dom/server";
import { officieelToegelaten } from "./aparte-kaart";
import Redactie from "./redactie";
import { bewaarId } from "./bewaard";
import { gemisteGebeurtenissen, vergelijkDagrangorde, woordenVan, type OpgenomenHoofdselectie } from "./dagrangorde";
import { meetDubbels } from "./dubbelmeting";
import { clusterRegels, controleerBehoud, controleerKaarten, doelFout, doelOverbodig, doelTop, type Doel } from "./samenvoegcontrole";
import { feitGroepen, type FeitGroep } from "./feitdubbelmeting";
import { meetRubriekDag, rubriekRegels } from "./rubriekdagmeting";
import { STANDAARD, filterNieuws } from "./filters";
import { schoon } from "./schoon";
import { ams } from "./tijd";
import type { Data, Item } from "./types";
import { bronSleutel } from "./uitgever";
import { valideer } from "./valideer";
import { alleenVandaag, dataVerouderd } from "./vandaag";
import { leesMeettijd, meetVandaag, vandaagRegels, type Responsbron, type VandaagHistorie } from "./vandaagmeting";

export type Opname = {
  naam: string; tijd: string; respons: string; commit?: string;
  /** Velden die niet in de opname zitten; hun uitkomst is onbekend in plaats van nul. */
  onbekendeVelden?: Kaartveld[];
  kv?: { uur?: string | null; "data-vooraf"?: string | null };
  browseropname?: string | null;
  statisch?: string | null;
  responsbron?: Responsbron;
};
export type Manifest = { versie: 1; dedup1608?: string | null; opnamen: Opname[] };
/** Bestandsinhoud per opname; `null` = niet opgegeven of niet gevonden. */
export type Invoer = { respons: string | null; sha256: string | null; kv: Record<string, string | null>; browseropname: string | null; statisch?: string | null };
export type Dedup1608 = { versie: string; opnamen: Record<string, { groepen: string[][] }> };
export type Browseropname = { responsSha256: string; tijd: string; hoe: string; mobiel: string[]; desktop: string[] };

export const HOME_PLAATSEN = 15;
const LABELS: Record<string, string> = { homeMobiel: `Home eerste ${HOME_PLAATSEN} mobiel`, homeDesktop: `Home eerste ${HOME_PLAATSEN} desktop`, homeVolledigMobiel: "Home volledig mobiel", homeVolledigDesktop: "Home volledig desktop" };
const KV_NAMEN = ["uur", "data-vooraf"] as const;
type Kaartveld = "ruw" | "alleenLink" | "geverifieerd";
const vergelijk = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const amsterdam = (t: number) => { const a = ams(t); return `${a.iso} ${String(a.h).padStart(2, "0")}:${String(a.min).padStart(2, "0")} Europe/Amsterdam`; };

export function controleerManifest(m: unknown): Manifest {
  const x = m as Manifest;
  if (!x || x.versie !== 1 || !Array.isArray(x.opnamen) || !x.opnamen.length) throw new TypeError("Manifest: versie 1 en minstens één opname verwacht");
  const namen = new Set<string>();
  for (const o of x.opnamen) {
    if (!o?.naam || namen.has(o.naam) || typeof o.respons !== "string" || !o.respons) throw new TypeError("Manifest: elke opname heeft een unieke naam en een responsbestand");
    if (!Number.isFinite(leesMeettijd(o.tijd))) throw new TypeError(`Manifest: tijd met tijdzone verwacht bij ${o.naam}`);
    if (o.responsbron !== undefined && !["statisch", "uurmerge", "data-vooraf"].includes(o.responsbron)) throw new TypeError(`Manifest: ongeldige responsbron bij ${o.naam}`);
    namen.add(o.naam);
  }
  return x;
}

/** De gedeelde filters lezen de klok; tijdens de meting is dat het meetmoment. */
function opTijd<T>(nu: number, f: () => T): T {
  const echt = Date.now;
  Date.now = () => nu;
  try { return f(); } finally { Date.now = echt; }
}

/** De client eist deze velden; een ingekorte opname krijgt lege waarden, met telling in het rapport. */
function vulAan(data: any) {
  const aangevuld: Record<string, number> = {};
  const zet = (o: any, k: string, v: unknown, naam: string) => { if (o[k] !== undefined) return o; aangevuld[naam] = (aangevuld[naam] || 0) + 1; return { ...o, [k]: v }; };
  let d = zet(zet(data, "datum", "", "datum"), "filmpjes", [], "filmpjes");
  d = { ...d, items: d.items.map((i: any) => (i && typeof i === "object" ? ["punten", "ai", "samenvatting", "tijd"].reduce((k, veld) => zet(k, veld, veld === "punten" ? [] : "", veld), i) : i)) };
  return { data: d, aangevuld };
}

type Kaartstatus = "dagfeed" | "niet-vandaag" | "afgewezen" | "verborgen" | "dubbele-id";

/** Elke kaart uit de respons krijgt precies één status, langs dezelfde stappen als de client. */
function verwerk(data: any, nu: number) {
  const leeg = { ...data, filmpjes: [] };
  const gezien = new Set<string>();
  return (data.items as any[]).map((ruwItem) => {
    const geldig = valideer({ ...leeg, items: [ruwItem] }).data.items;
    const item: Item | undefined = geldig.length ? (schoon({ ...leeg, items: geldig }) as Data).items[0] : undefined;
    const id = bewaarId((item ?? { kop: String(ruwItem?.kop ?? ""), bronnen: [], ...(ruwItem?.id ? { id: ruwItem.id } : {}) }) as Item);
    let status: Kaartstatus = !geldig.length ? "afgewezen" : !item ? "verborgen" : "dagfeed";
    const uitsluiting = !geldig.length ? "clientvalidatie wijst de kaart af" : item ? undefined
      : officieelToegelaten(geldig[0]) ? "client verbergt afgebroken tekst" : "client verbergt de kaart volgens de regel voor officiële bronnen";
    if (item && !alleenVandaag({ ...leeg, items: [item] }, nu).items.length) status = "niet-vandaag";
    if (status === "dagfeed") { if (gezien.has(id)) status = "dubbele-id"; else gezien.add(id); }
    return { id, kop: String(ruwItem?.kop ?? ""), status, item, uitsluiting };
  });
}

/** Zichtbare kaarten van de echte Home-component, in volgorde; smal verbergt "Meest besproken", breed de herhaling in de lijst. */
function homeKaarten(data: Data, items: Item[]) {
  // Geef alleen in de offline render elke kaart een eigen sleutel, ook bij een gedeeld artikel-ID.
  const meetItems = items.map((item, n) => ({ ...item, id: n.toString(36).padStart(8, "0") }));
  const html = renderToStaticMarkup(<Redactie items={meetItems} data={data} view="alles" bionic={false} onOpen={() => {}} empty={null} footer={null} zoekterm="">{null}</Redactie>);
  const kaarten = (deel: string, zonderHerhaling = false) => {
    const gezien = new Set<string>();
    return [...deel.matchAll(/<article class="([^"]*)" data-id="([a-z0-9]{8})"/g)].flatMap(([, klasse, sleutel]) => {
      if (zonderHerhaling && klasse.includes("besproken-herhaal")) return [];
      const item = items[parseInt(sleutel, 36)];
      const id = bewaarId(item);
      if (gezien.has(id)) return [];
      gezien.add(id);
      return [item];
    });
  };
  const zonderBesproken = html.replace(/<section class="besproken"[\s\S]*?<\/section>/, "");
  return { mobiel: kaarten(zonderBesproken), desktop: kaarten(html, true) };
}

function standaardHomeFilter(data: Data) {
  return filterNieuws(data.items, STANDAARD, 0, data.gegenereerd, true);
}

type Dagbeoordeling = { dagtype: "rustig" | "druk"; beoordelaar: string; essentieel: string[] };

export function vergelijkDagrangordeOpname(
  respons: Data & { hoofdselectie?: OpgenomenHoofdselectie }, nu: number, groepen: string[][], beoordeling?: Dagbeoordeling,
) {
  const { groepssleutels, ...vergelijking } = vergelijkDagrangorde(respons.items, nu, groepen, respons.hoofdselectie);
  const client = schoon(valideer(vulAan(respons).data).data) as Data;
  const kaarten = opTijd(nu, () => homeKaarten(client, standaardHomeFilter(client).items));
  const meet = (volgorde: Item[]) => {
    const eerste = volgorde.slice(0, HOME_PLAATSEN);
    const ids = eerste.map(bewaarId);
    const woorden = eerste.reduce((som, item) => som + woordenVan(item), 0);
    return { ids, woorden, leestijdMinuten: Math.round(woorden / 230 * 100) / 100, laatsteId: ids.at(-1) ?? null };
  };
  const huidigeHome = { mobiel: meet(kaarten.mobiel), desktop: meet(kaarten.desktop) };
  const verschilMetHome = ({ ids }: ReturnType<typeof meet>) => ({
    scoreNietInHome: gemisteGebeurtenissen(vergelijking.score.ids, ids, groepssleutels),
    homeNietInScore: gemisteGebeurtenissen(ids, vergelijking.score.ids, groepssleutels),
  });
  const essentieel = beoordeling && gemisteGebeurtenissen(beoordeling.essentieel, [], groepssleutels);
  const meetGemist = (ids: string[] | undefined) => {
    if (!ids || !essentieel) return null;
    const gemist = gemisteGebeurtenissen(essentieel, ids, groepssleutels);
    return { aantal: gemist.length, ids: gemist };
  };
  const essentieleVerhalen = beoordeling && essentieel ? {
    dagtype: beoordeling.dagtype, beoordelaar: beoordeling.beoordelaar, totaal: essentieel.length,
    score: meetGemist(vergelijking.score.ids), tijdvolgorde: meetGemist(vergelijking.tijdvolgorde.ids),
    huidigeHoofdselectie: meetGemist(vergelijking.huidigeHoofdselectie?.ids),
    homeMobiel: meetGemist(huidigeHome.mobiel.ids), homeDesktop: meetGemist(huidigeHome.desktop.ids),
  } : null;
  return { ...vergelijking, huidigeHome, essentieleVerhalen, verschil: {
    ...vergelijking.verschil, homeMobiel: verschilMetHome(huidigeHome.mobiel), homeDesktop: verschilMetHome(huidigeHome.desktop),
  } };
}

function meetOppervlak(items: Item[], opname: Opname, nu: number, groepen: FeitGroep[], dedup: Dedup1608 | null) {
  const uniek = [...new Map(items.map((i) => [bewaarId(i), i])).values()];
  const n = uniek.length, ids = new Set(uniek.map(bewaarId));
  const tijden = uniek.map((i) => i.t).filter((t): t is number => typeof t === "number" && Number.isFinite(t)).sort((a, b) => a - b);
  const sites = uniek.map((i) => new Set((i.bronnen ?? []).map((b) => bronSleutel(b.site)).filter(Boolean)));
  const uitgevers = new Map<string, number>();
  for (const s of sites) for (const naam of s) uitgevers.set(naam, (uitgevers.get(naam) || 0) + 1);
  const deel = (teller: number, noemer: number, onbekend: number) => ({ teller: noemer ? teller : null, noemer, onbekend });
  const veld = (k: Kaartveld) => opname.onbekendeVelden?.includes(k) ? { teller: null, noemer: n, onbekend: n } : deel(uniek.filter((i) => i[k] === true).length, n, 0);
  const woorden = uniek.reduce((s, i) => s + `${i.kop} ${i.ai} ${i.samenvatting}`.trim().split(/\s+/u).filter(Boolean).length, 0);
  const raak = (g: string[][]) => {
    const binnen = g.map((groep) => [...new Set(groep)].filter((id) => ids.has(id))).filter((groep) => groep.length > 1);
    return { groepen: binnen, overbodig: binnen.reduce((s, x) => s + x.length - 1, 0) };
  };
  const feiten = raak(groepen.map((g) => g.ids));
  const oud = meetDubbels(uniek, nu);
  const extern = dedup?.opnamen?.[opname.naam]?.groepen;
  return {
    kaarten: n,
    spanne: { oudste: tijden.length ? amsterdam(tijden[0]) : null, nieuwste: tijden.length ? amsterdam(tijden.at(-1)!) : null, uren: tijden.length > 1 ? Math.round((tijden.at(-1)! - tijden[0]) / 36e4) / 10 : null, zonderTijd: n - tijden.length },
    eenBron: deel(sites.filter((s) => s.size === 1).length, n, sites.filter((s) => !s.size).length),
    uitgevers: [...uitgevers].sort((a, b) => b[1] - a[1] || vergelijk(a[0], b[0])),
    ruw: veld("ruw"), alleenLink: veld("alleenLink"), geverifieerd: veld("geverifieerd"),
    woorden, leestijdMinuten: Math.round(woorden / 23) / 10,
    dubbeleFeiten: n ? { groepen: feiten.groepen, overbodig: feiten.overbodig, noemer: n } : null,
    oudeTellerIndicatie: n ? { groepen: oud.groepen, overbodig: oud.overbodig, noemer: oud.totaal } : null,
    dedup1608: extern && n ? { versie: dedup!.versie, ...raak(extern) } : "niet beschikbaar",
  };
}

/** Controle op samenvoegingen (#1618) over de dagfeed; een opname met een afkeurreden haalt nooit een doel. */
function samenvoegSectie(kaarten: { raw: any; item: Item }[], groepen: string[][], home: { mobiel: string[]; desktop: string[] }, koppen: Map<string, string>, geldig: boolean) {
  const controle = controleerKaarten(kaarten.map((k) => k.item));
  const overbodig = doelOverbodig(groepen, kaarten.length, false);
  const top = { mobiel: doelTop(groepen, home.mobiel), desktop: doelTop(groepen, home.desktop) };
  const nooit = (d: Doel): Doel => (!geldig && d === "gehaald" ? "onbekend" : d);
  const topDoelen = [top.mobiel.doel, top.desktop.doel];
  return {
    ...controle,
    overbodig: { ...overbodig, doel: nooit(overbodig.doel) },
    top,
    doelen: {
      overbodig: nooit(overbodig.doel),
      foutSamengevoegd: nooit(doelFout(controle.meting)),
      geenBekendDubbelInTop: nooit(topDoelen.includes("niet gehaald") ? "niet gehaald" : topDoelen.includes("onbekend") ? "onbekend" : "gehaald"),
    },
    behoudClient: controleerBehoud(kaarten.map((k) => ({ voor: [k.raw], na: k.item }))),
    // De respons bevat alleen de uitkomst van het samenvoegen, niet de kaarten van ervoor.
    behoudSamenvoegen: "onbekend (geen invoer van vóór het samenvoegen)",
    terugkoppeling1608: {
      fout: [...controle.clusters, ...controle.eenUitgever].filter((c) => c.onterecht === true).map((c) => ({ id: c.id, kop: c.kop, conflicten: c.conflicten })),
      gemist: groepen.map((ids) => ({ ids, koppen: ids.map((id) => koppen.get(id) ?? "") })),
    },
  };
}

function leesJson(tekst: string | null): any {
  if (tekst === null) return undefined;
  try { return JSON.parse(tekst); } catch { return null; }
}

/** `data-vooraf` heeft twee kopregels (tijd en ETag) voor de JSON. */
function leesKv(tekst: string | null, ids: Set<string>, generatie: string | undefined) {
  if (tekst === null) return { status: "ontbreekt" as const };
  const data = leesJson(tekst.startsWith("{") ? tekst : tekst.split("\n").slice(2).join("\n"));
  if (!data || !Array.isArray(data.items) || !Number.isFinite(leesMeettijd(data.gegenereerd))) return { status: "onleesbaar" as const };
  const kv = new Set<string>(data.items.filter((i: any) => i && typeof i.kop === "string").map((i: any) => bewaarId({ ...i, bronnen: i.bronnen ?? [] })));
  return {
    status: "gelezen" as const, gegenereerd: data.gegenereerd ?? null, items: data.items.length, zelfdeGeneratie: data.gegenereerd === generatie,
    alleenKv: [...kv].filter((id) => !ids.has(id)).sort(), alleenRespons: [...ids].filter((id) => !kv.has(id)).sort(),
  };
}

function verschil(api: string[], home: string[]) {
  const a = new Set(api), h = new Set(home);
  const gedeeld = api.filter((id) => h.has(id));
  return { alleenApi: api.filter((id) => !h.has(id)), alleenHome: home.filter((id) => !a.has(id)), gedeeld: gedeeld.length, zelfdeVolgorde: api.length === home.length && api.every((id, n) => home[n] === id) };
}

function vergelijkBrowser(tekst: string | null, sha: string | null, nu: number, model: { mobiel: string[]; desktop: string[] }) {
  const b = leesJson(tekst) as Browseropname | null | undefined;
  if (b === undefined) return { status: "ontbreekt" as const };
  if (!b || !Array.isArray(b.mobiel) || !Array.isArray(b.desktop)) return { status: "onleesbaar" as const };
  if (b.responsSha256 !== sha || Date.parse(b.tijd) !== nu) return { status: "niet vergelijkbaar (andere invoer of tijd)" as const };
  const per = (naam: "mobiel" | "desktop") => {
    const gezien = b[naam], verwacht = model[naam];
    const afwijkingen = Array.from({ length: Math.max(gezien.length, verwacht.length) }, (_, n) => ({ plaats: n + 1, model: verwacht[n] ?? null, browser: gezien[n] ?? null })).filter((x) => x.model !== x.browser);
    return { vergeleken: Math.max(gezien.length, verwacht.length), gezien: gezien.length, afwijkingen };
  };
  return { status: "vergeleken" as const, hoe: b.hoe, mobiel: per("mobiel"), desktop: per("desktop") };
}

function meetOpname(opname: Opname, invoer: Invoer, dedup: Dedup1608 | null, historie: VandaagHistorie) {
  const nu = Date.parse(opname.tijd);
  const basis = { naam: opname.naam, tijd: amsterdam(nu), tijdUtc: new Date(nu).toISOString(), commit: opname.commit ?? "onbekend", responsSha256: invoer.sha256 };
  const ontbrekend: string[] = [];
  if (!opname.commit) ontbrekend.push("versie (commit)");
  if (dedup === null) ontbrekend.push("#1608-uitkomst");
  else if (!Array.isArray(dedup.opnamen?.[opname.naam]?.groepen)) ontbrekend.push("#1608-uitkomst (niet voor deze opname)");
  const data0 = leesJson(invoer.respons);
  const gen = leesMeettijd(data0?.gegenereerd);
  if (!data0 || !Array.isArray(data0.items) || !Number.isFinite(gen)) {
    return { ...basis, oordeel: "onbekend", redenen: [data0 === undefined ? "respons ontbreekt" : "respons onleesbaar of zonder items en generatietijd"], ontbrekend, rubrieken: null };
  }
  return opTijd(nu, () => {
    const { data, aangevuld } = vulAan(data0);
    const kaarten = verwerk(data, nu);
    const client = schoon(valideer(data).data) as Data;
    const zichtbaar = client.items ?? [];
    const rubriekKaarten = kaarten.map((k, n) => ({
      id: data0.items[n] && typeof data0.items[n].kop === "string" ? k.id : `onleesbare-kaart-${n + 1}`,
      cat: data0.items[n]?.cat, kop: k.kop, bronnen: data0.items[n]?.bronnen,
    }));
    const uurRubrieken = leesJson(invoer.kv.uur ?? null);
    const routine = data0.routine_gegenereerd;
    const bekendeMerge = opname.responsbron === "uurmerge" || routine === null || Number.isFinite(leesMeettijd(routine));
    const uurGen = leesMeettijd(data0.uur?.gegenereerd ?? (bekendeMerge ? data0.gegenereerd : null));
    const passendUur = opname.responsbron !== "statisch" && Array.isArray(uurRubrieken?.items) &&
      Number.isFinite(uurGen) && uurGen <= nu && uurGen <= gen && leesMeettijd(uurRubrieken.gegenereerd) === uurGen;
    const frontendRubrieken = new Map<string, string | null>();
    for (const item of zichtbaar) {
      const id = bewaarId(item);
      frontendRubrieken.set(id, frontendRubrieken.has(id) && frontendRubrieken.get(id) !== item.cat ? null : item.cat);
    }
    const rubrieken = meetRubriekDag(rubriekKaarten, frontendRubrieken,
      passendUur ? uurRubrieken.items.filter((i: unknown) => i && typeof i === "object") : null);
    const dagfeed = kaarten.filter((k) => k.status === "dagfeed").map((k) => k.item!);
    const heeftSelectie = Array.isArray(data.hoofdselectie?.items);
    const api: Item[] = heeftSelectie ? data.hoofdselectie.items.filter((i: any) => i && typeof i.kop === "string").map((i: any) => ({ ai: "", samenvatting: "", bronnen: [], ...i })) : [];
    const homeFilter = standaardHomeFilter(client);
    const homeKaartenPerScherm = homeKaarten(client, homeFilter.items);
    const home = { mobiel: homeKaartenPerScherm.mobiel.map(bewaarId), desktop: homeKaartenPerScherm.desktop.map(bewaarId) };
    const nederland = filterNieuws(zichtbaar.filter((i) => i.cat === "nl"), STANDAARD, 0, data.gegenereerd, false).items;
    const groepen = feitGroepen([...dagfeed, ...api, ...zichtbaar].map((i) => ({ ...i, id: bewaarId(i) })));
    const meet = (items: Item[]) => meetOppervlak(items, opname, nu, groepen, dedup);
    const oppervlakken = { dagfeed: meet(dagfeed), api: heeftSelectie ? meet(api) : null, homeMobiel: meet(homeKaartenPerScherm.mobiel.slice(0, HOME_PLAATSEN)), homeDesktop: meet(homeKaartenPerScherm.desktop.slice(0, HOME_PLAATSEN)), homeVolledigMobiel: meet(homeKaartenPerScherm.mobiel), homeVolledigDesktop: meet(homeKaartenPerScherm.desktop), nederland: meet(nederland) };
    const apiIds = api.map(bewaarId);
    const lidVan = { dagfeed: dagfeed.map(bewaarId), api: apiIds, homeMobiel: home.mobiel.slice(0, HOME_PLAATSEN), homeDesktop: home.desktop.slice(0, HOME_PLAATSEN), homeVolledigMobiel: home.mobiel, homeVolledigDesktop: home.desktop, nederland: nederland.map(bewaarId) };
    const statussen: Record<Kaartstatus, number> = { dagfeed: 0, "niet-vandaag": 0, afgewezen: 0, verborgen: 0, "dubbele-id": 0 };
    for (const k of kaarten) statussen[k.status]++;

    const redenen: string[] = [];
    if (dataVerouderd(data, nu)) redenen.push("verouderde respons");
    if (gen > nu + 20 * 60e3) redenen.push("respons is na de meettijd gegenereerd");
    if (!dagfeed.length) redenen.push("lege dagfeed");
    if (!heeftSelectie) redenen.push("respons zonder hoofdselectie");
    else if (!api.length) redenen.push("lege selectie");
    const kv = Object.fromEntries(KV_NAMEN.map((naam) => [naam, leesKv(invoer.kv[naam] ?? null, new Set(data.items.filter(Boolean).map((i: any) => bewaarId({ ...i, bronnen: i.bronnen ?? [] }))), data.gegenereerd)]));
    for (const naam of KV_NAMEN) if (kv[naam].status !== "gelezen") ontbrekend.push(`KV ${naam} (${kv[naam].status})`);
    for (const v of opname.onbekendeVelden ?? []) ontbrekend.push(`veld ${v}`);
    const browser = vergelijkBrowser(invoer.browseropname, invoer.sha256, nu, home);
    if (browser.status !== "vergeleken") ontbrekend.push("browseropname");
    const kanttekeningen = [
      ...(ontbrekend.length ? ["ontbrekende invoer"] : []),
      ...(browser.status === "vergeleken" && browser.mobiel.afwijkingen.length + browser.desktop.afwijkingen.length ? ["browserafwijkingen"] : []),
    ];

    const volledigVandaag = filterNieuws(zichtbaar, { ...STANDAARD, tijd: "vandaag" }, 0, data.gegenereerd, true).items;
    const clientRedenen = new Map(kaarten.flatMap((k) => k.status === "verborgen" && k.uitsluiting ? [[k.id, k.uitsluiting]] : []));
    const vandaag = meetVandaag(
      opname.naam, nu, data0, { ...invoer.kv, statisch: invoer.statisch ?? null }, volledigVandaag, historie, clientRedenen, opname.responsbron,
      { uitsluitingen: kaarten.map((k) => k.uitsluiting), voorDagfilter: zichtbaar },
    );
    const render = {
      homeFilter: homeFilter.tijd, kandidaten: new Set(homeFilter.items.map(bewaarId)).size,
      model: { mobiel: home.mobiel.length, desktop: home.desktop.length },
      browser: browser.status === "vergeleken" ? { mobiel: browser.mobiel.gezien, desktop: browser.desktop.gezien } : null,
    };
    const dagPaar = kaarten.flatMap((k, n) => (k.status === "dagfeed" ? [{ raw: data.items[n], item: k.item! }] : []));
    const samenvoeging = samenvoegSectie(dagPaar, oppervlakken.dagfeed.dubbeleFeiten?.groepen ?? [], { mobiel: lidVan.homeMobiel, desktop: lidVan.homeDesktop }, new Map(kaarten.map((k) => [k.id, k.kop])), !redenen.length);

    return {
      ...basis,
      samenvoeging, vandaag, render, rubrieken,
      oordeel: redenen.length ? "onbekend" : kanttekeningen.length ? `gemeten met ${kanttekeningen.join(" en ")}` : "gemeten",
      redenen, ontbrekend,
      generatie: { gegenereerd: data.gegenereerd, amsterdam: amsterdam(gen), ouderdomMinuten: Math.round((nu - gen) / 60e3), model: data.uur?.model ?? "onbekend", aiStand: data.uur?.ai ?? "onbekend" },
      aangevuld,
      homeTijdfilter: homeFilter.tijd,
      verantwoording: { invoer: data.items.length, verantwoord: Object.values(statussen).reduce((a, b) => a + b, 0), statussen, apiNietInDagfeed: apiIds.filter((id) => !lidVan.dagfeed.includes(id)) },
      bronmix: oppervlakken.dagfeed.uitgevers,
      selectie: heeftSelectie ? { omvang: api.length, woorden: data.hoofdselectie.woorden ?? null, tekort: data.hoofdselectie.tekort ?? null, leestijdMinuten: typeof data.hoofdselectie.leestijd === "number" ? Math.round(data.hoofdselectie.leestijd * 10) / 10 : null } : null,
      oppervlakken,
      apiTegenHome: heeftSelectie ? { mobiel: verschil(apiIds, lidVan.homeMobiel), desktop: verschil(apiIds, lidVan.homeDesktop) } : null,
      home: { mobiel: lidVan.homeMobiel, desktop: lidVan.homeDesktop },
      homeVolledig: home,
      browser,
      dubbelgroepen: groepen,
      kv,
      kaarten: kaarten.map((k) => ({ id: k.id, kop: k.kop, status: k.status, in: (Object.keys(lidVan) as (keyof typeof lidVan)[]).filter((o) => k.status === "dagfeed" && lidVan[o].includes(k.id)) })),
    };
  });
}

export function maakDagrapport(manifest: unknown, invoer: Record<string, Invoer>, dedup: Dedup1608 | null = null) {
  const m = controleerManifest(manifest);
  const gezien = new Map<number, string>();
  const overgeslagen: { naam: string; reden: string }[] = [];
  const opnamen = [...m.opnamen].sort((a, b) => Date.parse(a.tijd) - Date.parse(b.tijd)).filter((o) => {
    const t = Date.parse(o.tijd), eerder = gezien.get(t);
    if (eerder !== undefined) overgeslagen.push({ naam: o.naam, reden: `dubbel meettijdstip (zelfde als ${eerder}); telt niet mee` });
    else gezien.set(t, o.naam);
    return eerder === undefined;
  });
  const historie: VandaagHistorie = [];
  return {
    dedup1608: dedup ? dedup.versie : "niet beschikbaar",
    overgeslagen,
    opnamen: opnamen.map((o) => meetOpname(o, invoer[o.naam], dedup, historie)),
  };
}

export type Dagrapport = ReturnType<typeof maakDagrapport>;

export function rapportTekst(r: Dagrapport): string {
  const uit: string[] = ["Dagrapport (offline meting; geen gevalideerde percentages)", `#1608-uitkomst: ${r.dedup1608}`];
  for (const o of r.overgeslagen) uit.push(`Overgeslagen: ${o.naam}: ${o.reden}`);
  const q = (x: { teller: number | null; noemer: number; onbekend: number }) => `${x.teller ?? "onbekend"}/${x.noemer}${x.onbekend ? ` (onbekend ${x.onbekend})` : ""}`;
  const lijst = (x: string[]) => x.join(", ") || "-";
  for (const o of r.opnamen) {
    uit.push("", `== ${o.naam}: ${o.tijd} (${o.tijdUtc}), commit ${o.commit}`, `Oordeel: ${o.oordeel}${o.redenen.length ? ` (${o.redenen.join("; ")})` : ""}`, `Ontbrekende invoer: ${lijst(o.ontbrekend)}`);
    uit.push(...(o.rubrieken ? rubriekRegels(o.rubrieken) : ["Rubriekmeting (#1620): onbekend (geen bruikbare respons)"]));
    if (!("oppervlakken" in o)) {
      uit.push("Controle op samenvoegingen (#1618): onbekend (geen bruikbare respons)", "Controle Vandaag (#1619): onbekend (geen bruikbare respons)");
      continue;
    }
    uit.push(...vandaagRegels(o.vandaag));
    const weergave = (x: typeof o.render.model | null) => x ? `${x.mobiel}/${x.desktop}` : "onbekend";
    uit.push(`Render apart (Home ${o.render.homeFilter}): ${o.render.kandidaten} kandidaten; model mobiel/desktop ${weergave(o.render.model)}; browser ${weergave(o.render.browser)}`);
    const s = o.verantwoording.statussen;
    uit.push(
      `Generatie: ${o.generatie.amsterdam}, ${o.generatie.ouderdomMinuten} min oud, model ${o.generatie.model}, AI ${o.generatie.aiStand}`,
      `Aangevulde velden: ${lijst(Object.entries(o.aangevuld).map(([k, v]) => `${k} ${v}x`))}`,
      `Verantwoord: ${o.verantwoording.verantwoord}/${o.verantwoording.invoer} (dagfeed ${s.dagfeed}, niet vandaag ${s["niet-vandaag"]}, afgewezen ${s.afgewezen}, verborgen ${s.verborgen}, dubbele id ${s["dubbele-id"]})`,
      o.selectie ? `API-selectie: ${o.selectie.omvang} kaarten, ${o.selectie.woorden ?? "onbekend"} woorden, ${o.selectie.leestijdMinuten ?? "onbekend"} min, tekort ${o.selectie.tekort ?? "onbekend"}` : "API-selectie: onbekend",
      `Home: tijdfilter "${o.homeTijdfilter}" (eerste bezoek), eerste ${HOME_PLAATSEN} en alle zichtbare kaarten`,
    );
    for (const [naam, m] of Object.entries(o.oppervlakken)) {
      const label = m && naam.startsWith("homeVolledig") ? `${LABELS[naam]} (${m.kaarten} kaarten)` : LABELS[naam] ?? naam;
      if (!m) { uit.push(`[${label}] onbekend`); continue; }
      uit.push(
        `[${label}] ${m.kaarten} kaarten; spanne ${m.spanne.uren ?? "onbekend"} u (${m.spanne.oudste ?? "?"} t/m ${m.spanne.nieuwste ?? "?"}); ${m.woorden} woorden, ${m.leestijdMinuten} min`,
        `  één bron ${q(m.eenBron)}; ruw ${q(m.ruw)}; alleen link ${q(m.alleenLink)}; geverifieerd ${q(m.geverifieerd)}`,
        `  dubbele feiten (automatisch, beperkt): ${m.dubbeleFeiten ? `${m.dubbeleFeiten.groepen.length} groepen, ${m.dubbeleFeiten.overbodig} overbodig van ${m.dubbeleFeiten.noemer}` : "onbekend"}; oude teller (indicatie): ${m.oudeTellerIndicatie ? `${m.oudeTellerIndicatie.overbodig} overbodig` : "onbekend"}; #1608: ${typeof m.dedup1608 === "string" ? m.dedup1608 : `${m.dedup1608.overbodig} overbodig`}`,
        `  uitgevers: ${lijst(m.uitgevers.slice(0, 8).map(([u, n]) => `${u} ${n}`))}${m.uitgevers.length > 8 ? ` (+${m.uitgevers.length - 8})` : ""}`,
      );
    }
    for (const g of o.dubbelgroepen) {
      uit.push(`Dubbelgroep (${g.soort}), overbodig ${g.ids.length - 1}:`);
      g.ids.forEach((id, n) => uit.push(`  ${id}  ${g.koppen[n]}  [${lijst(o.kaarten.find((k) => k.id === id)?.in ?? [])}]`));
    }
    const s2 = o.samenvoeging, behoud = (x: { totaal: number; verdwenen: unknown[] }) => (x.totaal ? `${x.totaal - x.verdwenen.length}/${x.totaal}` : "onbekend (geen in de invoer)");
    uit.push(
      "Controle op samenvoegingen (#1618, automatisch):",
      ...clusterRegels(s2, s2.doelen.foutSamengevoegd),
      `Overbodig: ${s2.overbodig.overbodig}/${s2.overbodig.noemer} kaarten${s2.overbodig.aandeel === null ? "" : ` (${(s2.overbodig.aandeel * 100).toFixed(1)}%, ondergrens)`} (doel <2%: ${s2.doelen.overbodig})`,
      `Bekend dubbel in Home eerste ${HOME_PLAATSEN}: mobiel ${lijst(s2.top.mobiel.dubbel.map((g) => g.join("+")))}, desktop ${lijst(s2.top.desktop.dubbel.map((g) => g.join("+")))} (doel geen: ${s2.doelen.geenBekendDubbelInTop})`,
      `Behoud na clientverwerking: bronlinks ${behoud(s2.behoudClient.links)}, beelden ${behoud(s2.behoudClient.beelden)}; bij het samenvoegen: ${s2.behoudSamenvoegen}`,
      `Voor #1608, fout samengevoegd: ${lijst(s2.terugkoppeling1608.fout.map((f) => f.id))}; gemist: ${lijst(s2.terugkoppeling1608.gemist.map((g) => g.ids.join("+")))}`,
    );
    if (o.apiTegenHome) for (const [naam, v] of Object.entries(o.apiTegenHome)) uit.push(`API tegen Home ${naam}: gedeeld ${v.gedeeld}, zelfde volgorde ${v.zelfdeVolgorde ? "ja" : "nee"}; alleen API: ${lijst(v.alleenApi)}; alleen Home: ${lijst(v.alleenHome)}`);
    if (o.browser.status === "vergeleken") {
      for (const naam of ["mobiel", "desktop"] as const) uit.push(`Browseropname ${naam}: ${o.browser[naam].vergeleken} plaatsen, ${o.browser[naam].afwijkingen.length} afwijkingen${o.browser[naam].afwijkingen.map((a) => ` [${a.plaats}: model ${a.model}, browser ${a.browser}]`).join("")}`);
    } else uit.push(`Browseropname: ${o.browser.status}`);
    for (const [naam, kv] of Object.entries(o.kv)) {
      uit.push(kv.status !== "gelezen" ? `KV ${naam}: ${kv.status}` : `KV ${naam}: ${kv.items} items, ${kv.zelfdeGeneratie ? "zelfde" : "andere"} generatie (${kv.gegenereerd ?? "onbekend"}); alleen KV: ${lijst(kv.alleenKv)}; alleen respons: ${lijst(kv.alleenRespons)}`);
    }
  }
  return uit.join("\n") + "\n";
}
