// Offline replay van bronlinkbewijs per opname. Dezelfde URL krijgt één oordeel.
import { bronlinkUitslag, telBronlinkUitslagen, type Uitslag } from "../scripts/bronlink-meting.mjs";
import { externeUrl } from "../worker/src/url";
import { veiligeUrl } from "./url";
import { bronSleutel } from "./uitgever";
import { leesMeettijd } from "./vandaagmeting";

const PAGINAS = ["artikel", "foutpagina", "homepage", "zoekpagina", "blokkade", "onbekend"] as const;
const PROBLEMEN = ["timeout", "blokkade", "netwerkfout"] as const;
type Controle = {
  tijdstip: string;
  status: number | null;
  eindUrl?: string;
  pagina?: (typeof PAGINAS)[number];
  artikelUrl?: string;
  probleem?: (typeof PROBLEMEN)[number];
};
type UrlBewijs = {
  url: string;
  verwachtArtikel?: string;
  http?: Controle;
  lezerscontrole?: Controle & { toegestaan: boolean };
};
export type Bronlinkbewijs = { versie: 1; opnametijd: string; controles: UrlBewijs[] };
type Bron = { site?: unknown; href?: unknown };
type Kaart = { id: string; site?: unknown; ai?: unknown; samenvatting?: unknown; alleenLink?: unknown; bronnen?: (Bron | null)[] };
type Opname = { naam: string; tijd: string; commit?: string; respons: { items: Kaart[] } | null; bronlinkbewijs?: Bronlinkbewijs | null };

function publiekeUrl(waarde: unknown) {
  const adres = typeof waarde === "string" && veiligeUrl(waarde);
  if (!adres || !externeUrl(adres)) return null;
  const url = new URL(adres);
  if (url.username || url.password || !url.hostname.replace(/\.$/, "").includes(".")) return null;
  return url.href;
}

function zelfdeArtikel(verwacht: string, gezien: string) {
  return verwacht === gezien || (verwacht.startsWith("http://") && "https://" + verwacht.slice(7) === gezien);
}

function beoordeel(url: string, bewijs?: UrlBewijs) {
  const invoer = bewijs?.lezerscontrole?.toegestaan === true ? bewijs.lezerscontrole : bewijs?.http;
  const verwacht = bewijs?.verwachtArtikel ?? url;
  const controle = invoer ? {
    methode: invoer === bewijs?.lezerscontrole ? "lezerscontrole" : "http",
    tijdstip: invoer.tijdstip,
    status: invoer.status,
    eindUrl: publiekeUrl(invoer.eindUrl),
    pagina: invoer.pagina ?? "onbekend",
    artikelUrl: publiekeUrl(invoer.artikelUrl),
    verwachtArtikel: verwacht,
  } : null;
  const uitslag = (uitslag: Uitslag, reden: string) => ({ uitslag, reden, controle });
  if (!controle || !invoer) return uitslag("onbekend", "geen-controle");
  const { status, eindUrl, pagina, artikelUrl } = controle;
  if (invoer.probleem || pagina === "blokkade" || status === 401 || status === 403 || status === 429) {
    return uitslag("onbekend", invoer.probleem ?? "blokkade");
  }
  if (invoer.eindUrl !== undefined && !eindUrl) return uitslag("onbekend", "geweigerde-bestemming");
  if (status === 404 || status === 410) return uitslag("niet-werkend", "http-fout");
  if (status === null || status < 200 || status >= 300 || status === 204 || status === 205) return uitslag("onbekend", "status-onbeslist");
  if (!eindUrl) return uitslag("onbekend", "geen-eindbestemming");
  if (pagina === "foutpagina") return uitslag("niet-werkend", "foutpagina");
  if (pagina === "homepage" || pagina === "zoekpagina" || new URL(eindUrl).origin + "/" === eindUrl) {
    return uitslag("niet-werkend", "verkeerde-bestemming");
  }
  if (pagina !== "artikel" || !artikelUrl) return uitslag("onbekend", "geen-artikelbewijs");
  if (zelfdeArtikel(verwacht, artikelUrl)) {
    return zelfdeArtikel(verwacht, eindUrl) ? uitslag("werkend", "artikel-bevestigd") : uitslag("onbekend", "bestemming-en-artikel-verschillen");
  }
  if (bewijs?.verwachtArtikel) return uitslag("niet-werkend", "ander-artikel");
  return uitslag("onbekend", "afwijkende-identiteit-onbeslist");
}

function indexeer(bewijs: Bronlinkbewijs | null | undefined, meettijd: number) {
  const index = new Map<string, UrlBewijs>();
  if (bewijs == null) return index;
  if (bewijs.versie !== 1 || !Array.isArray(bewijs.controles)) throw new Error("Bronlinkbewijs: versie 1 met een lijst controles verwacht");
  if (leesMeettijd(bewijs.opnametijd) !== meettijd) throw new Error("Bronlinkbewijs: opnametijd komt niet overeen");
  for (const rij of bewijs.controles) {
    const url = publiekeUrl(rij?.url);
    if (!url || index.has(url)) throw new Error("Bronlinkbewijs: ongeldige of dubbele URL");
    const verwachtArtikel = publiekeUrl(rij.verwachtArtikel);
    if (rij.verwachtArtikel !== undefined && !verwachtArtikel) throw new Error("Bronlinkbewijs: ongeldige verwachte artikel-URL");
    for (const controle of [rij.http, rij.lezerscontrole]) {
      if (controle === undefined) continue;
      const tijd = leesMeettijd(controle?.tijdstip);
      if (!Number.isFinite(tijd) || tijd < meettijd) throw new Error("Bronlinkbewijs: controletijd moet op of na de opnametijd liggen");
      if (controle.status !== null && (!Number.isInteger(controle.status) || controle.status < 100 || controle.status > 599)) {
        throw new Error("Bronlinkbewijs: ongeldige HTTP-status");
      }
      if ((controle.pagina !== undefined && !PAGINAS.includes(controle.pagina)) ||
          (controle.probleem !== undefined && !PROBLEMEN.includes(controle.probleem))) {
        throw new Error("Bronlinkbewijs: ongeldig paginatype of probleem");
      }
    }
    if (rij.lezerscontrole?.toegestaan === true && rij.http && leesMeettijd(rij.lezerscontrole.tijdstip) < leesMeettijd(rij.http.tijdstip)) {
      throw new Error("Bronlinkbewijs: lezerscontrole moet op of na de HTTP-controle liggen");
    }
    index.set(url, { ...rij, verwachtArtikel: verwachtArtikel ?? undefined });
  }
  return index;
}

function tel(kaarten: Uitslag[]) {
  const telling = telBronlinkUitslagen(kaarten);
  const doel = telling.totaal === 0 ? "onbekend" : telling.werkend === telling.totaal ? "gehaald" : "niet-aangetoond";
  return { ...telling, doel };
}

const naamVan = (naam: unknown) => typeof naam === "string" && naam.trim() ? naam.trim() : null;
const alleenLink = (kaart: Kaart) => kaart.alleenLink === true ||
  (kaart.alleenLink !== false && typeof kaart.ai === "string" && kaart.ai.startsWith("Lees bij ") && !naamVan(kaart.samenvatting));

function meetOpname({ naam, tijd, commit, respons, bronlinkbewijs }: Opname, meettijd: number) {
  const opname = { naam, tijd, commit, bronlinkbewijsOntbreekt: bronlinkbewijs == null };
  if (respons === null) return { ...opname, reden: "geen-dagrespons", telling: null, alleenLink: null, perUitgever: null, urls: null, kaarten: null };

  if (!Array.isArray(respons.items)) throw new Error("Dagrespons: items verwacht");
  const bewijs = indexeer(bronlinkbewijs, meettijd);
  const urls = new Map<string, ReturnType<typeof beoordeel>>();
  const uitgevers = new Map<string, { uitgever: string; werkend: number; defect: number; onbekend: number; ontbrekend: number }>();
  const ids = new Set<string>();
  const kaarten = respons.items.map((kaart) => {
    if (typeof kaart?.id !== "string" || !kaart.id.trim() || ids.has(kaart.id)) throw new Error("Dagrespons: elke kaart heeft een unieke ID nodig");
    ids.add(kaart.id);
    const gezien = new Set<string>();
    const koppelingen = [];
    const uitslagen: Uitslag[] = [];
    const bronnen = Array.isArray(kaart.bronnen) && kaart.bronnen.length ? kaart.bronnen : [null];
    for (const bron of bronnen) {
      const uitgever = naamVan(bron?.site) ?? naamVan(kaart.site) ?? "Onbekende uitgever";
      const sleutel = bronSleutel(uitgever);
      const url = publiekeUrl(bron?.href);
      const koppeling = JSON.stringify([sleutel, url]);
      if (gezien.has(koppeling)) continue;
      gezien.add(koppeling);

      const telling = uitgevers.get(sleutel) ?? { uitgever, werkend: 0, defect: 0, onbekend: 0, ontbrekend: 0 };
      uitgevers.set(sleutel, telling);
      if (!url) telling.ontbrekend++;
      else {
        const resultaat = urls.get(url) ?? beoordeel(url, bewijs.get(url));
        urls.set(url, resultaat);
        uitslagen.push(resultaat.uitslag);
        telling[resultaat.uitslag === "niet-werkend" ? "defect" : resultaat.uitslag]++;
      }
      koppelingen.push({ uitgever: telling.uitgever, url });
    }
    return { id: kaart.id, alleenLink: alleenLink(kaart), uitslag: bronlinkUitslag(uitslagen), bronnen: koppelingen };
  });

  return {
    ...opname,
    telling: tel(kaarten.map((k) => k.uitslag)),
    alleenLink: tel(kaarten.filter((k) => k.alleenLink).map((k) => k.uitslag)),
    perUitgever: [...uitgevers.keys()].sort().map((sleutel) => uitgevers.get(sleutel)!),
    urls: [...urls].map(([url, resultaat]) => ({ url, ...resultaat })),
    kaarten,
  };
}

export function meetBronlinkOpnamen(opnamen: Opname[]) {
  const gezien = new Set<number>();
  const dubbeleOpnamen = [];
  const metingen = [];
  for (const opname of opnamen) {
    const tijd = leesMeettijd(opname.tijd);
    if (!Number.isFinite(tijd)) throw new Error("Opname: tijd met tijdzone verwacht");
    if (gezien.has(tijd)) { dubbeleOpnamen.push(opname.naam); continue; }
    gezien.add(tijd);
    metingen.push(meetOpname(opname, tijd));
  }
  const telling = tel(metingen.flatMap((m) => m.kaarten?.map((k) => k.uitslag) ?? []));
  const ontbrekendeOpnamen = metingen.filter((m) => !m.kaarten?.length).length;
  return {
    methode: "automatisch",
    ondergrensDoel: 100,
    telling: { ...telling, doel: telling.doel === "gehaald" && ontbrekendeOpnamen ? "onbekend" : telling.doel },
    ontbrekendeOpnamen,
    dubbeleOpnamen,
    opnamen: metingen,
  };
}
