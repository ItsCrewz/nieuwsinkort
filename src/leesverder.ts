import { aparteKaart, officieleKaart } from "./aparte-kaart";
import { rechtVoorHost } from "./bronrechten";
import { openKaart, openUrl } from "./open-kaart";
import type { Item } from "./types";

export const LINKKAART_MELDING = "Er is nog geen gecontroleerde samenvatting. Lees het nieuws bij de bronnen hieronder.";

// Ook ruwe berichten kunnen op de kaart ingekort zijn en bronnen hebben.
export function heeftLeesVerder(item: Item): boolean {
  return !item.alleenLink && !officieleKaart(item) && !!(item.meer || item.ai?.trim() || item.samenvatting?.trim() || item.punten?.length);
}

// #1278: de zichtbare tekst "Lees verder" blijft vooraan, de kop maakt de bestemming herkenbaar voor schermlezers.
export function leesVerderNaam(kop: string): string {
  const k = kop.replace(/\s+/g, " ").trim();
  return k ? `Lees verder: ${k}` : "Lees verder";
}

export function detailInhoud(item: Item) {
  return {
    paragraphs: (item.samenvatting || "").split(/\n\s*\n/).filter((p) => p.trim()),
    punten: item.punten ?? [],
    bronnen: item.bronnen ?? [],
  };
}

export const fotos = (it: Item): string[] => openKaart(it) || aparteKaart(it) ? [] : (it.beelden?.length ? it.beelden : it.beeld ? [it.beeld] : []).filter((url) => rechtVoorHost(url, "beeld") && !openUrl(url));
export const bronnenTekst = (n: number) => `${n} ${n === 1 ? "bron" : "bronnen"}`;
