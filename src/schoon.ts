import { dedupVideos } from "./dedup";
import { uniekeBeelden } from "./beeld";
import { veiligeUrl } from "./url";
import { eersteZin, herstelTekst, puntKlaar } from "./afkap";

// Een ongeldig item (null, string, getal) mag de opschoning van de rest niet breken: het valt weg.
const obj = (x: any) => !!x && typeof x === "object" && !Array.isArray(x);
const lijst = (x: any) => (Array.isArray(x) ? x.filter(obj) : []);

const heeftTekst = (i: any) => (typeof i.ai === "string" && !!i.ai.trim()) || (typeof i.samenvatting === "string" && !!i.samenvatting.trim());

/** Reeds gepubliceerde, afgebroken ai/samenvatting/kernpunten herstellen (#2612), in één item (muteert). Gebruikt door `schoon` én door de
 *  data-vooraf- en statische paden van /data.json, zodat elk pad dezelfde regels volgt. `ai` valt terug op de eerste hele zin van de samenvatting;
 *  blijft er van beide niets heel over, dan verbergt de aanroeper het item (een lege kaart of een afgebroken zin tonen we nooit). */
export function herstelItemTekst(rest: any): void {
  // Een neutrale verwijzing is bewust geen volledige zin; behoud exact de tekst van de gebruiker.
  if (rest.alleenLink === true && typeof rest.ai === "string" && rest.ai.startsWith("Lees bij ")) return;
  if (typeof rest.samenvatting === "string" && rest.samenvatting) rest.samenvatting = herstelTekst(rest.samenvatting);
  if (typeof rest.ai === "string" && rest.ai) rest.ai = herstelTekst(rest.ai) || eersteZin(rest.samenvatting || "");
  if (Array.isArray(rest.punten)) rest.punten = rest.punten.filter((p: any) => typeof p === "string").map((p: string) => puntKlaar(p)).filter(Boolean);
}

/** Herstelt een item (kopie). `null` als het tekst had en daar niets heels van over is: dan is er niets om te tonen en verbergen we het item. */
function herstelItem(i: any): any {
  const r = { ...i };
  const had = heeftTekst(r);
  herstelItemTekst(r);
  return had && !heeftTekst(r) ? null : r;
}

/** Overige AI-tekst op dagniveau (dagoverzicht, tabsamenvattingen): afgebroken tekst valt terug op de hele zinnen of vervalt (leeg wordt door de UI als
 *  "geen tekst" behandeld). Het weer blijft ongemoeid: de verwachting en waarschuwing komen letterlijk van KNMI (vaak zonder eindpunt) en een
 *  AI-weertekst wordt in de Worker bij het maken én hergebruiken al tot hele zinnen hersteld. Geeft een kopie; velden die niet kloppen blijven ongemoeid. */
export function herstelOverzicht(d: any): any {
  const uit = { ...d };
  const t = (x: any) => (typeof x === "string" ? herstelTekst(x) : x);
  if (typeof d.dag_samenvatting === "string") uit.dag_samenvatting = t(d.dag_samenvatting);
  if (obj(d.tab_samenvatting)) uit.tab_samenvatting = Object.fromEntries(Object.entries(d.tab_samenvatting).map(([k, v]: [string, any]) => [k, obj(v) && typeof v.tekst === "string" ? { ...v, tekst: t(v.tekst) } : v]));
  return uit;
}

/** Alle items van een dag met hersteld tekst, zonder de rest te raken (ontdubbelen e.d.); items zonder enige hele tekst vallen weg. */
export function herstelDag<T = any>(D: T): T {
  const d: any = D;
  if (!d || typeof d !== "object" || !Array.isArray(d.items)) return D;
  return { ...herstelOverzicht(d), items: d.items.map((i: any) => (obj(i) ? herstelItem(i) : i)).filter((i: any) => i !== null) } as T;
}

/** Laatste stap, ook zonder uur-data: geen dubbele filmpjes (ook niet tussen Filmpjes en Dumpert), foto's opgeschoond, bronnen zonder http(s)-href weg. */
export function schoon<T = any>(D: T): T;
export function schoon(D: any) {
  if (!D || typeof D !== "object") return D;
  const d = dedupVideos(lijst(D.dumpert));
  const films = lijst(D.filmpjes);
  const f = dedupVideos(films, films.some((v: any) => !v.gisteren) ? d.list.filter((v: any) => !v.gisteren) : d.list);
  const items = Array.isArray(D.items) ? D.items.filter(obj).map((i: any) => {
    const b = uniekeBeelden([...(Array.isArray(i.beelden) ? i.beelden : []), i.beeld]);
    const { beeld, beelden, ...rest } = i;
    if (Array.isArray(rest.bronnen)) rest.bronnen = rest.bronnen.filter((x: any) => veiligeUrl(x?.href));
    const h = herstelItem(rest);
    if (!h) return null; // niets heels over van ai én samenvatting: item verbergen
    return b.length ? { ...h, beelden: b } : h;
  }).filter((i: any) => i !== null) : D.items;
  return { ...herstelOverzicht(D), items, dumpert: d.list, filmpjes: f.list, ontdubbeld: { filmpjes: f.removed, dumpert: d.removed } };
}

