// Nette bericht-URL's in de app (#1611): een geopend bericht staat op /bericht/<dag>/<id>-<slug> (History API, zonder hash).
// Navigatie binnen de app gebruikt hashroutes op /. Oudere bewaarde berichten houden hun #/bericht/-link, omdat de
// serverpagina van een verlopen dag naar de voorpagina doorstuurt en de lokale kopie dan niet meer bereikbaar zou zijn.
import { artikelId, artikelPad, parsePad } from "./artikelid";
import { itemKey } from "./nieuws-hulp";
import { ams } from "./tijd";
import { rubriekOpPad } from "./rubrieken-config";

type ItemLike = { id?: string; kop: string; bronnen?: { href: string }[] };
const paden = new Map<string, string>();
let dagVanData = "";
let laatsteItems: ItemLike[] | undefined;
let laatsteGeneratie: string | undefined;

// Door App bijgewerkt zodra de dagdata er is.
export function registreerBerichten(items: ItemLike[] | undefined, gegenereerd: string | undefined) {
  if (items === laatsteItems && gegenereerd === laatsteGeneratie) return;
  const t = Date.parse(gegenereerd || "");
  if (!items || !Number.isFinite(t)) return;
  const dag = ams(t).iso;
  if (dag !== dagVanData) paden.clear();
  dagVanData = dag;
  laatsteItems = items;
  laatsteGeneratie = gegenereerd;
  for (const item of items) {
    const pad = artikelPad(item, dag);
    if (!pad) continue;
    paden.set(artikelId(item), pad);
    const k = itemKey(item as never);
    if (k && !paden.has(k)) paden.set(k, pad);
  }
}

export const berichtPadVan = (sleutel: string): string | undefined => paden.get(sleutel);

// href voor een interne berichtlink: de nette URL als het bericht van de huidige dag is, anders de oude hashlink.
export function berichtHref(sleutel: string): string {
  return paden.get(sleutel) ?? `#/bericht/${encodeURIComponent(sleutel)}`;
}

export const isBerichtPad = (pathname = window.location.pathname) => !!parsePad(pathname);
export const isRubriekPad = () => !!rubriekOpPad(window.location.pathname);

export function meldRoute() {
  window.dispatchEvent(new Event("hashchange"));
}

// Opent een bericht vanuit de app: nette URL met pushState, anders de oude hashroute.
export function openBericht(sleutel: string, state: Record<string, unknown>): void {
  const pad = paden.get(sleutel);
  if (!pad) { window.location.hash = `#/bericht/${sleutel}`; window.history.replaceState({ ...window.history.state, ...state }, ""); return; }
  window.history.pushState({ ...state }, "", `${pad}${window.location.search}`);
  meldRoute();
}

// Terug naar een hashroute (rubriek, home, bewaard) vanaf een berichtpad.
export function naarHash(hash: string, vervang = false): void {
  if (isBerichtPad()) {
    const url = `/${window.location.search}${hash}`;
    if (vervang) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState(null, "", url);
    meldRoute();
    return;
  }
  if (vervang) { window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${hash}`); meldRoute(); }
  else window.location.hash = hash;
}

// Zet een tabwissel op de voorpagina als we op een gedeeld pad staan.
export function verlaatBerichtPadVoorHash(hash: string): boolean {
  if (!isBerichtPad() && !isRubriekPad()) return false;
  window.history.pushState(null, "", `/${window.location.search}${hash}`);
  meldRoute();
  return true;
}

// Oude /#/bericht/<id>-links: vervang door de nette URL als het bericht van de huidige dag is.
export function stuurOudeBerichtlinkDoor(): boolean {
  // Ook /bericht/<oud>#/bericht/<ander> of /bericht/<oud>#/bewaard: de hashroute wint en het pad gaat terug naar /.
  if (isBerichtPad() && window.location.hash && window.location.hash !== "#" && window.location.hash !== "#/") {
    const ander = oudeBerichtIdUitHash(window.location.hash);
    const doel = ander ? paden.get(ander) : undefined;
    if (doel) window.history.replaceState(window.history.state, "", `${doel}${window.location.search}`);
    else if (ander && ander === parsePad(window.location.pathname)?.id) window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    else window.history.replaceState(window.history.state, "", `/${window.location.search}${window.location.hash}`);
    return true;
  }
  if (isRubriekPad() && window.location.hash.startsWith("#/")) {
    window.history.replaceState(window.history.state, "", `/${window.location.search}${window.location.hash}`);
    return true;
  }
  if (window.location.pathname !== "/" || !window.location.hash.startsWith("#/bericht/")) return false;
  let id: string;
  try { id = decodeURIComponent(window.location.hash.slice(10)); } catch { return false; }
  const pad = paden.get(id);
  if (!pad) return false;
  window.history.replaceState(window.history.state, "", `${pad}${window.location.search}`);
  return true;
}

export function oudeBerichtIdUitHash(hash: string): string | null {
  if (!hash.startsWith("#/bericht/")) return null;
  try { return decodeURIComponent(hash.slice(10)); } catch { return null; }
}
