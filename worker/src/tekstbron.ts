// Documenttekst van #1615-bronnen die geen gewone webpagina hebben: Kamerstukken (docx) en uitspraken (XML van de open-data-API).
import { primairVan } from "../../src/primaire-bronnen";
import { decode } from "./parse";

const MAX_TEKST = 3500;
const MAX_BYTES = 2_000_000;

/** Leest hooguit MAX_BYTES en stopt de stroom daarboven; null = te groot. */
async function begrensd(s: ReadableStream | null): Promise<ArrayBuffer | null> {
  if (!s) return new ArrayBuffer(0);
  const lezer = s.getReader(), delen: BlobPart[] = [];
  for (let n = 0;;) {
    const { done, value } = await lezer.read();
    if (done) return new Blob(delen).arrayBuffer();
    if ((n += value.byteLength) > MAX_BYTES) { lezer.cancel().catch(() => {}); return null; } // best-effort
    delen.push(value);
  }
}

/** Ophaaladres en lezer voor een bronlink; null = gewone artikelpagina, "" = geen document (alleen de feedtekst). */
export function documentBron(url: string): { url: string; lees: (r: Response) => Promise<string[]> } | "" | null {
  const p = primairVan(url);
  if (p?.id === "rechtspraak") {
    const ecli = /[?&]id=(ECLI:[A-Z0-9:.]+)/i.exec(url)?.[1];
    return ecli ? { url: "https://data.rechtspraak.nl/uitspraken/content?id=" + ecli, lees: async (r) => uitspraakTekst(new TextDecoder().decode((await begrensd(r.body)) || new ArrayBuffer(0))) } : "";
  }
  if (!p?.partij) return null;
  const id = /[?&]doc=([0-9a-f-]{36})(?:&|$)/i.exec(url)?.[1];
  return id ? { url: `https://gegevensmagazijn.tweedekamer.nl/OData/v4/2.0/Document(${id})/resource`, lees: async (r) => { const b = await begrensd(r.body); return b ? docxTekst(b) : []; } } : "";
}

function alineas(xml: string): string[] {
  return xml.split(/<\/para>|<\/title>/).map((a) => decode(a.replace(/<\?[^>]*\?>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()).filter(Boolean);
}

function kap(al: string[]): string[] {
  const uit: string[] = [];
  let n = 0;
  for (const a of al) {
    if (n + a.length > MAX_TEKST) break;
    uit.push(a);
    n += a.length + 1;
  }
  return uit;
}

/** Inhoudsindicatie en beslissing; zonder inhoudsindicatie niets. De pseudonimisering van de bron blijft staan. */
export function uitspraakTekst(xml: string): string[] {
  const inhoud = /<inhoudsindicatie\b[^>]*>([\s\S]*?)<\/inhoudsindicatie>/.exec(xml)?.[1];
  if (!inhoud) return [];
  const beslissing = /<section\b[^>]*role="beslissing"[^>]*>([\s\S]*?)<\/section>/.exec(xml)?.[1] || "";
  return kap([...alineas(inhoud), ...alineas(beslissing)]);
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
      if (!uit) return [];
      const xml = dec.decode(uit);
      return kap(xml.split("</w:p>").map((a) => decode([...a.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")).replace(/\s+/g, " ").trim()).filter(Boolean));
    }
    p += 46 + naamLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return [];
}
