// Gepubliceerde kaarten van vandaag blijven staan als ze uit de bronfeed vallen (#1653). De vorige `uur` is de dagstand:
// geen extra opslag en geen AI. Een verse kaart wint altijd; bij twijfel komt een oude kaart niet terug, met een reden voor het dagrapport.
import { aparteKaart } from "../../src/aparte-kaart";
import { dagFeitenVergelijker, dagVergelijker, dagWoorden } from "../../src/dagontdubbel";
import { openKaart } from "../../src/open-kaart";
import { alleenTekst } from "../../src/primaire-bronnen";
import { magPubliceren, schoonPubItem } from "../../src/publicatie";
import { ams } from "../../src/tijd";
import { zelfdeVerhaal } from "../../src/verhaaldubbel";
import { normLink, sim, toks } from "./cluster";
import { broncontrole, VERWIJDERD, type Controle } from "./dagcontrole";
import { verouderd, type KvStand } from "./opslag";
import type { RunCtx } from "./run-ctx";
import { hash } from "./state";

export type DagVervangen = { id: string; reden: string; naar: string[] };
const MAX_KAARTEN = 800;

const links = (i: any): string[] => (Array.isArray(i?.bronnen) ? i.bronnen : []).flatMap((b: any) => typeof b?.href === "string" && b.href ? [normLink(b.href)] : []);

/** Alleen gewone kaarten met gecontroleerde samenvatting; officiële, open en primaire stukken houden hun eigen dagstand. */
const bewaarbaar = (i: any) => i?.geverifieerd === true && !i.alleenLink && !i.ingetrokken && !i.officieel && !openKaart(i) && !aparteKaart(i)
  && links(i).length > 0 && !i.bronnen.some((b: any) => alleenTekst(b.href)) && magPubliceren(i);

/** Iets ruimer dan de gewone ontdubbeling (die verbindt vanaf 0,9), maar altijd met bewijs uit de kop:
 *  woorden in de uitleg alleen (storing, bank, e-mail) verbinden ook verschillende nieuwsfeiten. */
export function misschienZelfde(kaarten: any[]) {
  const dag = dagVergelijker(kaarten), botsen = dagFeitenVergelijker(kaarten);
  const tok = new Map<any, { kop: Set<string>; vol: Set<string> }>();
  const van = (i: any) => tok.get(i) || tok.set(i, { kop: toks(i.kop || ""), vol: toks(`${i.kop || ""} ${i.ai || ""}`) }).get(i)!;
  const namen = (i: any) => dagWoorden((String(i.kop || "").match(/(?<!\p{L})\p{Lu}[\p{L}-]+/gu) || []).join(" "));
  const inhoud = new Map<any, Set<string>>();
  const woorden = (i: any) => inhoud.get(i) || inhoud.set(i, new Set(dagWoorden(`${i.kop || ""} ${i.ai || ""} ${i.samenvatting || ""}`))).get(i)!;
  // Beide koppen noemen iets dat in het andere bericht niet voorkomt (Haarlem en Leiden): dan telt alleen de strenge vergelijking.
  const eigenNaam = (a: any, b: any) => namen(a).some((n) => !woorden(b).has(n));
  const verhaal = (i: any) => ({ kop: i.kop || "", tekst: `${i.ai || ""} ${i.samenvatting || ""}`, tijd: i.t || 0 });
  return (a: any, b: any): boolean => {
    // Een veto (andere deelnemers, plaats, bedrag, uitslag…) gaat vóór elke ruime woordovereenkomst.
    if (botsen(a, b)) return false;
    const score = dag(a, b);
    if (score >= 0.9 || zelfdeVerhaal(verhaal(a), verhaal(b))) return true;
    if (eigenNaam(a, b) && eigenNaam(b, a)) return false;
    const kop = sim(van(a).kop, van(b).kop), vol = sim(van(a).vol, van(b).vol);
    return kop.n >= 3 && (kop.j >= 0.4 || score >= 0.5) || kop.n >= 2 && vol.n >= 4 && vol.j >= 0.2;
  };
}

/** Feedvermeldingen per link, ook buiten het feedmaximum: daar staat een correctie het eerst. */
function feedTeksten(c: RunCtx) {
  const uit = new Map<string, { t: string; s: string }[]>();
  for (const f of c.srcFeeds) for (const u of f.urls) for (const e of c.R.get(u)?.entries || []) {
    if (!e.l) continue;
    const k = normLink(e.l);
    (uit.get(k) || uit.set(k, []).get(k)!).push({ t: (e.t || "").slice(0, 200), s: (e.s || "").slice(0, 300) });
  }
  return uit;
}

function bronGewijzigd(i: any, feeds: ReturnType<typeof feedTeksten>) {
  return i.bronnen.some((b: any) => {
    if (typeof b?.href !== "string" || typeof b.ft !== "string") return false;
    const nu = feeds.get(normLink(b.href));
    return !!nu && (nu.some((e) => e.t !== b.ft) || !nu.some((e) => e.s === (b.fd || "")));
  });
}

/** Links van clusters waarvan de inhoud deze run is herzien of afgekeurd. */
function ingehaald(c: RunCtx) {
  const uit = new Set<string>();
  for (const k of c.clusters) {
    if (!(c.geweigerd?.has(k.key) || c.herzienClusters?.has(k.key) || c.artikelGewijzigd?.has(k.key) || c.controleUitval?.has(k.key) || c.st.somAfgekeurd?.[k.key])) continue;
    for (const b of k.c) uit.add(normLink(b.href));
  }
  return uit;
}

export async function dagkaarten(c: RunCtx): Promise<void> {
  const vorig = c.vorigUur as any;
  const feeds = feedTeksten(c), bekend = new Set(c.srcFeeds.map((f) => f.s.naam));
  const teControleren = (i: any): Controle[] => i.bronnen.filter((b: any) => bekend.has(b.site));
  // Een verse kaart zonder enig feedbericht komt uit de samenvatwachtrij (gecachete samenvatting): ook die controleren bij de bron.
  const uitFeed: any[] = c.items.filter((i) => bewaarbaar(i) && !links(i).some((l) => feeds.has(l)));
  const vandaag = (t: unknown) => typeof t === "number" && Number.isFinite(t) && ams(t).iso === c.A.iso;
  const dagstand = !!vorig && Array.isArray(vorig.items) && vandaag(Date.parse(vorig.gegenereerd));

  const vervangen = new Map<string, DagVervangen>((dagstand && Array.isArray(vorig.dagVervangen) ? vorig.dagVervangen : []).map((v: DagVervangen) => [v.id, v]));
  // Nog in de feed: de eerste controle legt dan vast hoe de pagina er bij publicatie uitziet.
  const inFeed = c.items.filter((i) => bewaarbaar(i) && !uitFeed.includes(i)).flatMap(teControleren);
  const ids = new Set(c.items.map((i) => i.id));
  const aanwezig: any[] = [...c.items, ...(c.statItems || [])];
  const dragers = new Map<string, any>();
  for (const i of aanwezig) for (const l of links(i)) dragers.set(l, i);
  // Ook clusterleden die niet op de kaart passen (zes bronnen) horen bij dat verse bericht.
  for (const k of c.shown || []) {
    const drager = k.c.map((b) => dragers.get(normLink(b.href))).find(Boolean);
    if (drager) for (const b of k.c) dragers.set(normLink(b.href), drager);
  }
  const oud: any[] = dagstand ? vorig.items.filter((i: any) => i?.id && !ids.has(i.id) && vandaag(i.t) && bewaarbaar(i)) : [];
  const zelfde = misschienZelfde([...aanwezig, ...oud]);
  const herzien = ingehaald(c);
  const terug: any[] = [];
  // Buiten de feed ziet de Worker een correctie of verwijdering alleen op de artikelpagina zelf.
  const buitenFeed = [...uitFeed, ...oud.filter((i) => !links(i).some((l) => dragers.has(l)))].flatMap(teControleren);
  const weg = await broncontrole(c, buitenFeed, inFeed);
  for (const i of uitFeed) {
    const reden = links(i).map((l) => weg.get(l)).find(Boolean);
    if (!reden) continue;
    c.items.splice(c.items.indexOf(i), 1);
    aanwezig.splice(aanwezig.indexOf(i), 1);
    for (const l of links(i)) dragers.delete(l);
    ids.delete(i.id);
    vervangen.set(i.id, { id: i.id, reden, naar: [] });
  }
  // Ook wat nog in de feed staat: een verwijderd artikel blijft niet gelinkt, zonder andere bron vervalt de kaart.
  for (const i of c.items.filter(bewaarbaar)) {
    const over = i.bronnen.filter((b: any) => typeof b?.href !== "string" || weg.get(normLink(b.href)) !== VERWIJDERD);
    if (over.length === i.bronnen.length) continue;
    if (over.length) { i.bronnen = over; continue; }
    c.items.splice(c.items.indexOf(i), 1);
    aanwezig.splice(aanwezig.indexOf(i), 1);
    for (const l of links(i)) dragers.delete(l);
    ids.delete(i.id);
    vervangen.set(i.id, { id: i.id, reden: VERWIJDERD, naar: [] });
  }
  // Meeste bronnen eerst: van twee oude kaarten over hetzelfde feit blijft de volledigste.
  for (const i of [...oud].sort((a, b) => b.bronnen.length - a.bronnen.length || b.t - a.t)) {
    const eigen = links(i);
    const drager = eigen.map((l) => dragers.get(l)).find(Boolean) || aanwezig.find((a) => zelfde(i, a));
    const reden = drager ? "zelfde verhaal staat op een andere kaart"
      : eigen.map((l) => weg.get(l)).find(Boolean) || (eigen.some((l) => herzien.has(l)) || bronGewijzigd(i, feeds) ? "bron gewijzigd of samenvatting ingetrokken" : "")
      || (!i.bronnen.some((b: any) => bekend.has(b.site)) ? "bron niet meer ingesteld"
      : ids.size >= MAX_KAARTEN ? "dagstand vol" : "");
    if (reden) { vervangen.set(i.id, { id: i.id, reden, naar: drager?.id ? [drager.id] : [] }); continue; }
    const kaart = schoonPubItem({ ...i, bronnen: i.bronnen.filter((b: any) => bekend.has(b.site)) });
    terug.push(kaart);
    aanwezig.push(i); // het origineel: de vergelijker kent alleen de vooraf opgegeven kaarten
    ids.add(kaart.id);
    for (const l of eigen) dragers.set(l, kaart);
  }
  for (const id of ids) vervangen.delete(id);
  c.dagVervangen = [...vervangen.values()].slice(-MAX_KAARTEN);
  if (!terug.length) return;
  await bewaarLeesVerder(c, terug);
  c.items.push(...terug);
  c.items.sort((a, b) => (b.t || 0) - (a.t || 0));
}

/** "Lees verder" staat in een eigen KV-blob die elke run opnieuw wordt opgebouwd: neem de tekst van teruggezette kaarten mee. */
async function bewaarLeesVerder(c: RunCtx, kaarten: any[]) {
  if (!kaarten.some((i) => i.meer)) return;
  let blob: any = null, gelezen = true;
  try {
    const tekst = await c.env.NIEUWS.get("meer");
    try { blob = tekst ? JSON.parse(tekst) : null; } catch { console.error("dagkaarten: KV meer onleesbaar"); }
  } catch { console.error("dagkaarten: KV meer lezen mislukt"); gelezen = false; }
  // Ontbreekt een tekst door een mislukte of achterlopende lezing, dan publiceert deze run niet: anders is hij definitief weg.
  if (kaarten.some((i) => i.meer && !c.meer[i.meer] && !blob?.items?.[i.meer])) {
    const stand = ((await c.opslag.get("kvstand")) as KvStand | undefined)?.meer;
    if (!gelezen || verouderd(stand, blob?.gegenereerd, blob ? await hash(JSON.stringify({ datum: blob.datum, items: blob.items })) : undefined, c.now)) c.publicatieOverslaan = true;
  }
  for (const i of kaarten) {
    if (!i.meer) continue;
    const tekst = c.meer[i.meer] || blob?.items?.[i.meer];
    if (!tekst) { delete i.meer; continue; }
    if (!c.meer[i.meer]) { c.meer[i.meer] = tekst; c.meerKeys.push(i.meer); }
  }
}
