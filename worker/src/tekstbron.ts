// Documenttekst van #1615-bronnen die geen gewone webpagina hebben: Kamerstukken (XML of docx) en uitspraken (XML van de open-data-API).
import { primairVan } from "../../src/primaire-bronnen";
import { decode } from "./parse";
import { begrensOfficieel, elementInhoud, tekstUitMarkup } from "./primair-regels";
import { PRIMAIR_UA } from "../../src/primaire-bronnen";
import { haal } from "./haal";

const TK_API = "https://gegevensmagazijn.tweedekamer.nl/OData/v4/2.0/";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const MAX_BYTES = 2_000_000;

/** Leest hooguit MAX_BYTES en stopt de stroom daarboven; null = te groot. */
async function begrensd(s: ReadableStream | null): Promise<ArrayBuffer | null> {
  if (!s) return new ArrayBuffer(0);
  const lezer = s.getReader(), delen: ArrayBuffer[] = [];
  for (let n = 0;;) {
    const { done, value } = await lezer.read();
    if (done) return new Blob(delen).arrayBuffer();
    if ((n += value.byteLength) > MAX_BYTES) { lezer.cancel().catch(() => {}); return null; } // best-effort
    delen.push(new Uint8Array(value).buffer);
  }
}

/** Ophaaladres en lezer voor een bronlink. Een leeg adres betekent dat het stuk afvalt. */
export function documentBron(url: string): { url: string; lees: (r: Response) => Promise<string[]>; vastAdres?: true } | "" | null {
  const p = primairVan(url);
  if (p?.id === "rechtspraak") {
    const ecli = /[?&]id=(ECLI:[A-Z0-9:.]+)/i.exec(url)?.[1];
    return ecli ? { url: "https://data.rechtspraak.nl/uitspraken/content?id=" + ecli, lees: async (r) => uitspraakTekst(await leesTekst(r)) } : "";
  }
  if (!p?.partij) return p?.id === "tweedekamer" && /^\/kamerstukken\/detail\/?$/i.test(new URL(url).pathname) ? "" : null;
  const params = new URL(url).searchParams;
  const id = params.get("doc");
  if (!id || !UUID.test(id)) return "";
  const pad = TK_API + `Document(${id})`;
  return params.get("xml") === "1"
    ? { url: pad + "?$expand=DocumentVersie($expand=DocumentPublicatie)", lees: leesKamerpublicatie, vastAdres: true }
    : { url: pad + "/resource", lees: async (r) => { const b = await begrensd(r.body); return b ? docxTekst(b) : []; }, vastAdres: true };
}

async function leesTekst(r: Response): Promise<string> {
  const b = await begrensd(r.body);
  return b ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b) : "";
}

async function leesKamerpublicatie(r: Response): Promise<string[]> {
  const d = JSON.parse(await leesTekst(r) || "null");
  if (d?.Verwijderd || !Array.isArray(d?.DocumentVersie) || d["DocumentVersie@odata.nextLink"]) return [];
  const versies = d.DocumentVersie.filter((v: any) => v && !v.Verwijderd);
  if (versies.length > 1 && !versies.every((v: any) => Number.isInteger(v.Versienummer))) return [];
  versies.sort((a: any, b: any) => b.Versienummer - a.Versienummer);
  const versie = versies[0];
  if (!versie || (versies.length > 1 && versie.Versienummer === versies[1].Versienummer) ||
      !Array.isArray(versie.DocumentPublicatie) || versie["DocumentPublicatie@odata.nextLink"]) return [];
  const xml = versie.DocumentPublicatie.filter((p: any) => p?.DocumentType === "Xml" && !p.Verwijderd);
  if (xml.length !== 1 || typeof xml[0].Id !== "string" || !UUID.test(xml[0].Id)) return [];
  const url = TK_API + `DocumentPublicatie(${xml[0].Id})/resource`;
  const antwoord = await haal(url, { ua: PRIMAIR_UA, accept: "application/xml, text/xml", timeout: 10000, extern: true, weigerRedirect: () => true });
  if (antwoord.status !== 200 || (antwoord.url && antwoord.url !== url)) {
    antwoord.body?.cancel().catch(() => {}); // best-effort
    return [];
  }
  return kamerXmlTekst(await leesTekst(antwoord));
}

/** Alleen een volledig XML-document zonder externe entiteiten of onbekende XML-constructies. */
function compleetXml(xml: string, wortel: string): string {
  const schoon = xml.trim().replace(/^<\?xml [^?]*\?>/, "").replace(/<!--[\s\S]*?-->|<\?(?:linebreak|xpp afbreek)\?>/g, " ").trim();
  const stapel: string[] = [];
  let einde = 0, wortels = 0;
  for (const m of schoon.matchAll(/<(\/?)([a-z][\w.:-]*)((?:\s+(?:[^"'<>]|"[^"]*"|'[^']*')*?)?)(\/?)>/gi)) {
    const tussen = schoon.slice(einde, m.index);
    if (tussen.includes("<") || (!stapel.length && tussen.trim())) return "";
    einde = m.index + m[0].length;
    if (m[1]) {
      if (stapel.pop() !== m[2] || m[3].trim() || m[4]) return "";
    } else {
      if (!stapel.length && (m[2] !== wortel || ++wortels > 1)) return "";
      if (!m[4]) stapel.push(m[2]);
    }
  }
  return wortels === 1 && stapel.length === 0 && !schoon.slice(einde).trim() ? schoon : "";
}

export function kamerXmlTekst(xml: string): string[] {
  return begrensOfficieel(tekstUitMarkup(compleetXml(xml, "officiele-publicatie").replace(/\s+/g, " ")));
}

/** Inhoudsindicatie én alle beslissingssecties, met de pseudonimisering van de bron. */
export function uitspraakTekst(xml: string): string[] {
  const schoon = compleetXml(xml, "open-rechtspraak");
  const inhoud = elementInhoud(schoon, "inhoudsindicatie");
  const beslissing = elementInhoud(schoon, "section", (a) => /\brole\s*=\s*(?:"beslissing"|'beslissing')/.test(a));
  if (inhoud.length !== 1 || !beslissing.length) return [];
  const indicatie = tekstUitMarkup(inhoud[0].replace(/\s+/g, " "));
  const uitkomst = beslissing.flatMap((s) => tekstUitMarkup(s.replace(/\s+/g, " ")));
  return indicatie.length && uitkomst.length ? begrensOfficieel([...indicatie, ...uitkomst]) : [];
}

/** Alineatekst uit word/document.xml; een ander of kapot bestand geeft niets. */
export async function docxTekst(buf: ArrayBuffer): Promise<string[]> {
  const v = new DataView(buf), dec = new TextDecoder();
  let eind = buf.byteLength - 22;
  while (eind >= 0 && v.getUint32(eind, true) !== 0x06054b50) eind--;
  if (eind < 0) return [];
  let p = v.getUint32(eind + 16, true);
  for (let n = v.getUint16(eind + 10, true); n > 0 && p + 46 <= buf.byteLength; n--) {
    const naamLen = v.getUint16(p + 28, true);
    if (dec.decode(new Uint8Array(buf, p + 46, naamLen)) === "word/document.xml") {
      const methode = v.getUint16(p + 10, true), lokaal = v.getUint32(p + 42, true);
      if (v.getUint32(p + 24, true) > MAX_BYTES) return [];
      const start = lokaal + 30 + v.getUint16(lokaal + 26, true) + v.getUint16(lokaal + 28, true);
      const data = new Uint8Array(buf, start, v.getUint32(p + 20, true));
      // De opgegeven grootte kan liegen: ook de echte uitvoer begrenzen.
      const uit = methode === 8 ? await begrensd(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))) : data.byteLength > MAX_BYTES ? null : data;
      if (!uit || (methode !== 0 && methode !== 8)) return [];
      const xml = dec.decode(uit);
      if (!compleetXml(xml, "w:document") || /<w:(?:footnoteReference|endnoteReference|altChunk|drawing|object|del|ins)\b/.test(xml)) return [];
      return begrensOfficieel(xml.split("</w:p>").map((a) => decode([...a.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")).replace(/\s+/g, " ").trim()).filter(Boolean));
    }
    p += 46 + naamLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return [];
}
