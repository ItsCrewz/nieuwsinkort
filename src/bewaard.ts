import { officieleKaart, officieelToegelaten } from "./aparte-kaart";
// Bewaar de inhoud lokaal, zodat een bericht na een dagwissel leesbaar blijft.
import type { Data, Item, Meer } from "./types";
import { artikelId, artikelPad, linkId, oudeLinkId, parsePad } from "./artikelid";
import { valideer } from "./valideer";
import { itemKey } from "./nieuws-hulp";
import { herstelItemTekst } from "./schoon";
import { BEWAARDE_CORRECTIES, INGETROKKEN_BERICHTEN, corrigeerItem, corrigeerMeer, herstelBronvermelding, pastBij } from "./correcties";
import { maakControleTerugval } from "./controle-terugval";
import { ams } from "./tijd";

export const BEWAARD_SLEUTEL = "nieuwsinkort-bewaard-v3";
export const bewaarId = (item: Item) => artikelId(item) || itemKey(item);
export type BewaardBericht = {
  item: Item;
  dag: string;
  datum?: string;
  adres?: string;
  uitgebreid?: Meer;
  status?: "gecorrigeerd" | "ingetrokken";
  /** Oud id waarvan de inhoud (nog) niet kon worden teruggevonden. */
  ontbreekt?: true;
};
const isDag = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const gelijk = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

export function schoonUitgebreid(v: unknown): Meer | undefined {
  if (!isObj(v)) return undefined;
  const uit: Meer = {};
  if (strings(v.uitleg)) uit.uitleg = [...v.uitleg];
  if (Array.isArray(v.perBron)) uit.perBron = v.perBron.filter((b) => isObj(b) && typeof b.site === "string" && typeof b.href === "string" && strings(b.punten)).map((b) => ({ site: b.site, href: b.href, punten: [...b.punten] }));
  return uit.uitleg?.length || uit.perBron?.length ? uit : undefined;
}

/** Alleen de gepubliceerde samenvatting en de gegevens die nodig zijn om het bericht terug te lezen. */
export function maakBewaard(item: Item, dag: string): BewaardBericht {
  const id = artikelId(item);
  const kopie: Item = {
    ...(id ? { id } : {}),
    cat: item.cat, kop: item.kop, ai: item.ai, samenvatting: item.samenvatting,
    punten: [...(item.punten ?? [])], tijd: item.tijd,
    bronnen: (item.bronnen ?? []).map(({ site, href, ft, licentie, licentieUrl, vermelding }) => ({ site, href, ...(ft ? { ft } : {}), licentie, licentieUrl, vermelding })),
    ...(strings(item.aanvulling) ? { aanvulling: [...item.aanvulling] } : {}),
  };
  if (item.officieel === true) kopie.officieel = true;
  if (item.geverifieerd !== undefined) kopie.geverifieerd = item.geverifieerd;
  if (item.alleenLink !== undefined) kopie.alleenLink = item.alleenLink;
  if (item.bijgewerkt !== undefined) kopie.bijgewerkt = item.bijgewerkt;
  if (item.t !== undefined) kopie.t = item.t;
  if (item.slug !== undefined) kopie.slug = item.slug;
  if (item.meer !== undefined) kopie.meer = item.meer;
  if (item.ruw !== undefined) kopie.ruw = item.ruw;
  if (item.beeld !== undefined) kopie.beeld = item.beeld;
  if (item.beelden !== undefined) kopie.beelden = [...item.beelden];
  return herstelBewaard({ item: kopie, dag, datum: dag, adres: artikelPad(kopie, dag) });
}

/** Beveilig alleen de weergave; de lokale kopie blijft beschikbaar voor correcties en verwijderen. */
export function toonBewaard(b: BewaardBericht): BewaardBericht {
  if (b.ontbreekt || b.status === "ingetrokken") return b;
  if (!officieelToegelaten(b.item)) return trekIn(b);
  if (b.item.geverifieerd === true && !b.item.alleenLink) return b;
  const item = b.item.alleenLink ? { ...b.item } : maakControleTerugval(b.item, b.item.bronnen.find((s) => typeof s.ft === "string" && s.ft.trim())?.ft);
  delete item.aanvulling;
  if (!b.item.alleenLink) { delete item.meer; delete item.bijgewerkt; }
  const uit = { ...b, item };
  delete uit.uitgebreid;
  return uit;
}

function trekIn(b: BewaardBericht): BewaardBericht {
  if (b.status === "ingetrokken") return b;
  const item: Item = { ...b.item, ai: "", samenvatting: "", punten: [] };
  delete item.aanvulling; delete item.meer; delete item.beeld; delete item.beelden; delete item.feitContext;
  const uit: BewaardBericht = { ...b, item, status: "ingetrokken" };
  delete uit.uitgebreid;
  return uit;
}

/** Eerder bewaarde berichten tonen met dezelfde tekstregels als verse data (#2612): afgebroken ai/samenvatting/kernpunten worden hersteld. Blijft er
 *  niets heel over, dan houdt het bericht alleen zijn kop en bronlinks (nooit een afgebroken zin); het blijft bewaard, zodat de gebruiker het kan verwijderen. */
export const herstelBewaard = (b: BewaardBericht): BewaardBericht => {
  const id = bewaarId(b.item);
  if (b.status === "ingetrokken" || b.item.ingetrokken || INGETROKKEN_BERICHTEN.some((v) => pastBij(v, id, b.dag))) return trekIn(b);
  let item: Item = { ...corrigeerItem(b.item) };
  for (const c of BEWAARDE_CORRECTIES) if (pastBij(c, id, b.dag)) item = { ...item, ...c.wijziging, id: b.item.id };
  if (!strings(item.aanvulling)) delete item.aanvulling;
  item.bronnen = item.bronnen.map((b) => {
    const bron = { ...b };
    for (const k of ["licentie", "licentieUrl", "vermelding"] as const) if (typeof bron[k] !== "string") delete bron[k];
    return herstelBronvermelding(bron);
  });
  herstelItemTekst(item);
  const uit: BewaardBericht = { ...b, item };
  if (officieleKaart(item)) { delete item.meer; delete uit.uitgebreid; }
  else if (b.uitgebreid !== undefined) {
    const m = schoonUitgebreid(corrigeerMeer(item, b.uitgebreid));
    if (m) uit.uitgebreid = m; else delete uit.uitgebreid;
  }
  if (!b.ontbreekt) {
    uit.datum = b.dag;
    const p = typeof b.adres === "string" ? parsePad(b.adres) : null;
    uit.adres = p && p.dag === b.dag && p.id === artikelId(item) ? b.adres : artikelPad(item, b.dag);
  }
  if (inhoud(b.item) !== inhoud(item) || (b.uitgebreid !== undefined && !gelijk(b.uitgebreid, uit.uitgebreid) && corrigeerItem(b.item) !== b.item)) {
    // Alleen een redactionele correctie is een correctie; het herstellen van afgebroken tekst niet.
    const redactioneel = corrigeerItem(b.item) !== b.item || BEWAARDE_CORRECTIES.some((c) => pastBij(c, id, b.dag));
    if (redactioneel) uit.status = "gecorrigeerd";
  }
  return uit;
};

const inhoud = (i: Item) => JSON.stringify([i.kop, i.ai, i.samenvatting, i.punten, i.aanvulling, (i.bronnen ?? []).map((b) => [b.site, b.href, b.licentie, b.licentieUrl, b.vermelding]), i.cat]);

function oudId(id: string, dag?: unknown, adres?: string): BewaardBericht | null {
  if (!id || id.length > 600) return null;
  const pad = parsePad(id);
  if (pad) return oudId(pad.id, pad.dag, id);
  const d = isDag(dag) ? dag : "";
  const item: Item = { cat: "nl", kop: "Eerder bewaard bericht", ai: "", samenvatting: "", punten: [], tijd: "", bronnen: [] };
  if (/^[a-z0-9]{8}$/.test(id)) item.id = id;
  else item.oudBewaardId = id;
  return { item, dag: d, ontbreekt: true, ...(adres ? { adres } : {}) };
}

export const bewaardSleutel = (b: BewaardBericht) => b.ontbreekt && b.item.oudBewaardId ? b.item.oudBewaardId : bewaarId(b.item);

function normaliseer(b: unknown): BewaardBericht | null {
  try {
    if (typeof b === "string") return oudId(b);
    if (!isObj(b)) return null;
    let item = b.item;
    let dag = b.dag ?? b.datum;
    // Een heel oud, los opgeslagen bericht zonder omhulling.
    if (item === undefined && typeof b.kop === "string") item = b;
    if (item === undefined && typeof b.id === "string") return oudId(b.id, dag);
    if (typeof item === "string") return oudId(item, dag);
    if (!isObj(item)) return null;
    if (!isDag(dag) && typeof item.t === "number" && Number.isFinite(item.t)) dag = ams(item.t).iso;
    if (b.ontbreekt === true) {
      const id = typeof item.id === "string" ? item.id : item.oudBewaardId;
      return typeof id === "string" ? oudId(id, dag, typeof b.adres === "string" ? b.adres : undefined) : null;
    }
    if (!isDag(dag)) return null;
    const kandidaat: Record<string, any> = { ...item };
    // Alleen een los opgeslagen oud bericht kan tekstvelden missen.
    if (item === b) {
      kandidaat.ai ??= "";
      kandidaat.samenvatting ??= "";
      kandidaat.punten ??= [];
      kandidaat.tijd ??= "";
      kandidaat.bronnen ??= [];
      delete kandidaat.dag;
      delete kandidaat.datum;
    }
    if (valideer({ gegenereerd: `${dag}T12:00:00Z`, datum: dag, items: [kandidaat], filmpjes: [] }).data.items.length !== 1) return null;
    const uit: BewaardBericht = item === b ? { item: kandidaat as Item, dag } : { ...b, item: kandidaat as Item, dag };
    return herstelBewaard(uit);
  } catch { return null; }
}

export function leesBewaard(storage?: Pick<Storage, "getItem"> | null): BewaardBericht[] {
  try {
    const waarde: unknown = JSON.parse(storage?.getItem(BEWAARD_SLEUTEL) || "[]");
    if (!Array.isArray(waarde)) return [];
    return waarde.map(normaliseer).filter((b): b is BewaardBericht => b !== null).slice(0, 100);
  } catch { return []; } // Geblokkeerde of beschadigde opslag mag lezen niet verhinderen.
}

export function wisselBewaard(lijst: BewaardBericht[], item: Item, dag: string): BewaardBericht[] {
  const id = item.oudBewaardId || bewaarId(item);
  return lijst.some((b) => bewaardSleutel(b) === id) ? lijst.filter((b) => bewaardSleutel(b) !== id) : [maakBewaard(item, dag), ...lijst].slice(0, 100);
}

function vindLive(b: BewaardBericht, items: Item[]): Item | undefined {
  const id = bewaardSleutel(b);
  const exact = items.find((i) => bewaarId(i) === id);
  if (exact) return exact;
  const alias = items.filter((i) => i.bronnen?.some((s) => linkId(s.href) === id || oudeLinkId(s.href) === id));
  if (alias.length === 1) return alias[0];
  if (b.ontbreekt) {
    const oud = items.filter((i) => itemKey(i) === id);
    if (oud.length === 1) return oud[0];
  }
  return undefined;
}

/** Verwerk correcties, intrekkingen en hercontrole; afwezigheid door een dagwissel laat een bladwijzer intact. */
export function werkBewaardBij(lijst: BewaardBericht[], data: Data | null, live = true): BewaardBericht[] {
  let gewijzigd = false;
  const t = Date.parse(data?.gegenereerd || "");
  const dag = Number.isFinite(t) ? ams(t).iso : "";
  const hercontrole = new Set(Array.isArray(data?.hercontrole) ? data.hercontrole : []);
  const uit = lijst.map((oud) => {
    let b = herstelBewaard(oud);
    if (data && live && dag) {
      const id = bewaardSleutel(b);
      const intrekkingen = Array.isArray(data.ingetrokken) ? data.ingetrokken : [];
      if (intrekkingen.some((v) => pastBij(v, id, b.dag))) b = trekIn(b);
      if (b.status !== "ingetrokken") {
        const correcties = Array.isArray(data.bewaardeCorrecties) ? data.bewaardeCorrecties : [];
        // Correcties staan van oud naar nieuw: voeg ze samen, met de nieuwste waarde per veld.
        let expliciet: Partial<Item> | undefined;
        for (const c of correcties) if (c && pastBij(c, id, b.dag) && isObj(c.item)) {
          const wijziging = { ...c.item };
          // fotos() geeft beelden voorrang: houd beide beeldvelden gelijk aan de nieuwste beeldcorrectie.
          const heeftBeeld = Object.prototype.hasOwnProperty.call(wijziging, "beeld");
          const heeftBeelden = Object.prototype.hasOwnProperty.call(wijziging, "beelden");
          if (heeftBeeld && !heeftBeelden) wijziging.beelden = wijziging.beeld ? [wijziging.beeld] : [];
          else if (heeftBeelden && !heeftBeeld) wijziging.beeld = wijziging.beelden?.[0];
          expliciet = { ...expliciet, ...wijziging };
          // Een intrekking blijft definitief, ook als er later nog een correctie volgt.
          if (c.item.ingetrokken) break;
        }
        let nieuw: Item | undefined;
        if (expliciet) nieuw = { ...b.item, ...expliciet };
        // Hetzelfde bericht kan op een latere dag opnieuw, en gecorrigeerd, in de live data staan.
        else if (!b.dag ? b.ontbreekt : b.dag <= dag) {
          if (b.dag === dag || b.ontbreekt) nieuw = vindLive(b, data.items ?? []);
          else nieuw = (data.items ?? []).find((i) => bewaarId(i) === id);
        }
        if (nieuw?.ingetrokken) b = trekIn(b);
        else if (hercontrole.has(id) && b.dag <= dag && !b.ontbreekt) {
          const titel = b.item.bronnen.find((bron) => typeof bron.ft === "string" && bron.ft.trim())?.ft;
          const item = maakControleTerugval({ ...b.item, geverifieerd: false }, titel);
          delete item.aanvulling; delete item.meer; delete item.bijgewerkt;
          b = { ...b, item: { ...item, bronnen: b.item.bronnen } };
          delete b.uitgebreid;
        }
        else if (nieuw) {
          const nieuweDag = b.ontbreekt && !b.dag ? dag : b.dag;
          if (b.ontbreekt) b = maakBewaard(nieuw, nieuweDag);
          else {
            const kandidaat = maakBewaard(nieuw, b.dag);
            // Het oorspronkelijke id blijft de identiteit van de bladwijzer.
            if (bewaarId(kandidaat.item) !== id) {
              if (/^[a-z0-9]{8}$/.test(id)) {
                kandidaat.item.id = id;
                kandidaat.adres = artikelPad(kandidaat.item, b.dag);
              }
            }
            const veranderd = inhoud(b.item) !== inhoud(kandidaat.item);
            const meerVeranderd = b.item.meer !== kandidaat.item.meer;
            const controle = (i: Item) => [i.geverifieerd, i.alleenLink, i.bijgewerkt];
            const controleVeranderd = !gelijk(controle(b.item), controle(kandidaat.item));
            const meta = (i: Item) => [i.tijd, i.t, i.ruw, i.beeld, i.beelden];
            const metaVeranderd = !!expliciet && !gelijk(meta(b.item), meta(kandidaat.item));
            if (veranderd || meerVeranderd || metaVeranderd || controleVeranderd) {
              const volgende: BewaardBericht = { ...kandidaat, adres: b.adres || kandidaat.adres, status: veranderd || metaVeranderd ? "gecorrigeerd" : b.status };
              if (!volgende.status) delete volgende.status;
              if (!veranderd && !meerVeranderd && b.uitgebreid) volgende.uitgebreid = b.uitgebreid;
              else if (!veranderd && !kandidaat.item.meer && b.uitgebreid) volgende.uitgebreid = b.uitgebreid;
              b = volgende;
            }
          }
        }
      }
    }
    if (!gelijk(b, oud)) { gewijzigd = true; return b; }
    return oud;
  });
  return gewijzigd ? uit : lijst;
}

/** Bewaar onleesbare oude invoer ongewijzigd, zodat een migratie niets stil verwijdert. */
export function onleesbareBewaarde(ruw: string | null): unknown[] {
  try {
    const waarde: unknown = JSON.parse(ruw || "[]");
    return Array.isArray(waarde) ? waarde.filter((b) => normaliseer(b) === null) : [];
  } catch { return []; }
}
