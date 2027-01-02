// Nette bericht-URL's in de app (#1611): een geopend bericht staat op /bericht/<dag>/<id>-<slug> (History API, zonder hash).
// Rubrieken en andere weergaven blijven hashroutes op /. Oudere bewaarde berichten houden hun #/bericht/-link, omdat de
// serverpagina van een verlopen dag naar de voorpagina doorstuurt en de lokale kopie dan niet meer bereikbaar zou zijn.
import { artikelId, artikelPad, parsePad, vindArtikel } from "./artikelid";
import { itemKey } from "./nieuws-hulp";
import { ams } from "./tijd";

type ItemLike = { id?: string; slug?: string; kop: string; bronnen?: { href: string }[] };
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

// Zet de hash van een tabwissel goed als we op een berichtpad staan.
export function verlaatBerichtPadVoorHash(hash: string): boolean {
  if (!isBerichtPad()) return false;
  window.history.pushState(null, "", `/${window.location.search}${hash}`);
  meldRoute();
  return true;
}

function padVanOudeSleutel(id: string): string | undefined {
  const vast = paden.get(id);
  if (vast || !laatsteItems) return vast;
  const item = vindArtikel(laatsteItems, id);
  return item && paden.get(artikelId(item));
}

// Oude /#/bericht/<id>-links: vervang door de nette URL als het bericht van de huidige dag is.
export function stuurOudeBerichtlinkDoor(): boolean {
  const { pathname, search, hash } = window.location;
  const { history } = window;
  const id = oudeBerichtIdUitHash(hash);
  const doel = id && padVanOudeSleutel(id);
  // Een hash vanaf een artikel krijgt voorrang, ook bij een wissel naar een rubriek.
  const huidig = hash && hash !== "#" && hash !== "#/" && parsePad(pathname);
  if (huidig) {
    const pad = doel || (id === huidig.id ? pathname : "");
    history.replaceState(history.state, "", pad ? pad + search : "/" + search + hash);
    return true;
  }
  if (pathname !== "/" || !doel) return false;
  history.replaceState(history.state, "", doel + search);
  return true;
}

export function oudeBerichtIdUitHash(hash: string): string | null {
  if (!hash.startsWith("#/bericht/")) return null;
  try { return decodeURIComponent(hash.slice(10)); } catch { return null; }
}
