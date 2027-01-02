// Bewaar de laatst gepubliceerde artikelversie per id, ook tijdens hercontrole.
import { artikelId, artikelSlug } from "../../src/artikelid";
import { artikelTijd } from "../../src/artikeldatums";
import { herstelItemTekst } from "../../src/schoon";
import type { Item } from "../../src/types";
import { tekstHash } from "./verificatie";

export const ARTIKEL_SEO = "artikel-seo";
type Versie = { slug: string; gepubliceerd: number; inhoud: string; gewijzigd?: number };
export type ArtikelSeo = { dag: string; versies: Record<string, Versie> };

export async function schrijfUurMetSeo(
  opslag: { put(sleutel: string, stand: ArtikelSeo): Promise<unknown>; delete(sleutel: string): Promise<unknown> },
  seo: ReturnType<typeof versieerArtikelen>,
  vorige: ArtikelSeo | undefined,
  publiceer: () => Promise<void>,
) {
  if (!seo.veranderd) return publiceer();
  await opslag.put(ARTIKEL_SEO, seo.stand);
  try { await publiceer(); }
  catch (fout) {
    // Een geweigerde uurversie mag de eerstvolgende publicatie niet als herziening laten tellen.
    try {
      if (vorige) await opslag.put(ARTIKEL_SEO, vorige);
      else await opslag.delete(ARTIKEL_SEO);
    } catch { console.error("artikelmetadata terugzetten mislukt"); }
    throw fout;
  }
}

function inhoudVan(item: Item): string {
  const tekst = { ...item };
  herstelItemTekst(tekst);
  const normaal = (s?: string) => s?.normalize("NFC").trim().replace(/\s+/g, " ") || "";
  return tekstHash(JSON.stringify([
    normaal(tekst.kop), normaal(tekst.ai), normaal(tekst.samenvatting),
    (tekst.punten || []).map(normaal), (tekst.aanvulling || []).map(normaal),
  ]));
}

export function versieerArtikelen(items: Item[], dag: string, nu: number, vorige?: ArtikelSeo, oudereItems: Item[] = []) {
  const versies = vorige?.dag === dag ? { ...vorige.versies } : {};
  let veranderd = vorige?.dag !== dag;
  const registreer = (item: Item, seed: boolean) => {
    if (item.geverifieerd !== true || item.alleenLink || item.ingetrokken) return;
    const id = artikelId(item);
    const oud = versies[id];
    if (!id || (seed && oud)) return;
    const inhoud = inhoudVan(item);
    if (inhoud === oud?.inhoud) return;
    const t = artikelTijd(item.gepubliceerd ?? item.t);
    const gewijzigd = artikelTijd(item.gewijzigd);
    versies[id] = {
      inhoud,
      slug: oud?.slug ?? (item.slug || artikelSlug(item.kop) || "bericht"),
      gepubliceerd: oud?.gepubliceerd ?? (Number.isFinite(t) ? t : nu),
      ...(oud ? { gewijzigd: Math.max(nu, oud.gepubliceerd, oud.gewijzigd || 0) }
        : Number.isFinite(gewijzigd) && gewijzigd >= t && gewijzigd <= nu ? { gewijzigd } : {}),
    };
    veranderd = true;
  };
  for (const item of oudereItems) registreer(item, true);
  for (const item of items) registreer(item, false);
  const bijgewerkt = items.map((item) => {
    const versie = versies[artikelId(item)];
    if (!versie || item.geverifieerd !== true || item.alleenLink || item.ingetrokken) return item;
    return {
      ...item,
      slug: versie.slug === (artikelSlug(item.kop) || "bericht") ? undefined : versie.slug,
      gepubliceerd: versie.gepubliceerd,
      gewijzigd: versie.gewijzigd,
    };
  });
  return { items: bijgewerkt, stand: { dag, versies }, veranderd };
}
