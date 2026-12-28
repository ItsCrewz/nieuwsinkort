import { chat, type In, type Sum, type Usage } from "./ai";

export type VerifPaar = { id: number; bron: In; som: Sum };
export type VerifOordeel = { ok: boolean; reden?: string };
export type VerifResultaat =
  | { status: "ok"; oordelen: Map<number, VerifOordeel>; ms: number }
  | { status: "fout"; fout: string; ms: number };

const VERIF_SYS =
  "Je bent een strenge eindredacteur en feitencontroleur voor de Nederlandse nieuwssite 'Nieuws in het kort'. " +
  "Vergelijk elke samenvatting uitsluitend met de meegeleverde brontekst en titels. " +
  "Keur een samenvatting AF bij: (1) verzonnen of niet-onderbouwde feiten, (2) verkeerde of verwisselde nummers, telefoonnummers (zoals 0900-0904 vs 112), data, tijdstippen, adressen of bedragen, " +
  "(3) ongesourced commentaar, eigen conclusies, opvulling of dubbele/herhalende zinnen, " +
  "(4) ontbrekende of onjuiste toeschrijving bij beweringen, waarschuwingen, schattingen of verdenkingen (bijv. 'volgens de politie', 'meldt het KNMI', 'volgens het OM'), " +
  "of (5) bij politie/OM: een verdachte als dader presenteren, namen van verdachten noemen, of telefoonnummers/omschrijvingen bij getuigenoproepen en vermissingen onnauwkeurig weergeven. " +
  "Wees precies maar niet onredelijk: gewone B1-herformulering van feiten uit de bron is toegestaan. " +
  "Antwoord uitsluitend met geldige JSON, zonder uitleg of markdown.";

export function verifPrompt(paren: VerifPaar[]): string {
  const payload = paren.map((p) => ({
    id: p.id,
    bronnen: p.bron.bronnen,
    titels: p.bron.titels,
    brontekst: p.bron.tekst,
    samenvatting: {
      kop: p.som.kop,
      ai: p.som.ai,
      samenvatting: p.som.samenvatting,
      punten: p.som.punten,
    },
  }));
  return (
    "Controleer elke samenvatting streng op feitelijke juistheid, exacte nummers/telefoonnummers/data/bedragen, toeschrijving en afwezigheid van ongesourced commentaar of opvulling.\n" +
    'Antwoord als {"items":[{"id":1,"ok":true},{"id":2,"ok":false,"reden":"korte reden"}]}\n\n' +
    "Te controleren:\n" +
    JSON.stringify(payload)
  );
}

function parseJsonStrict(txt: string): any {
  const s = (txt || "").trim();
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return undefined;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return undefined; }
}

/** Fail-closed parser: alleen expliciet boolean ok === true telt als goedgekeurd; ontbrekende of kapotte uitvoer => null (uitval). */
export function leesVerificatie(txt: string, verwacht: number[]): Map<number, VerifOordeel> | null {
  const j = parseJsonStrict(txt);
  const arr = Array.isArray(j?.items) ? j.items : null;
  if (!arr) return null;
  const toegestaan = new Set(verwacht);
  const uit = new Map<number, VerifOordeel>();
  for (const x of arr) {
    const id = Number(x?.id);
    if (!toegestaan.has(id) || typeof x?.ok !== "boolean") continue;
    const reden = typeof x.reden === "string" ? x.reden.replace(/\s+/g, " ").trim().slice(0, 160) : undefined;
    uit.set(id, x.ok ? { ok: true } : { ok: false, reden: reden || "feitencontrole afgekeurd" });
  }
  return uit.size > 0 ? uit : null;
}

/** Verplichte AI-feitencontrole vóór publicatie. Bij uitval (timeout, HTTP-fout, ongeldige/afgekapte JSON, limiet) altijd status "fout" (fail-closed). */
export async function verifieerSommen(ai: Ai, model: string, paren: VerifPaar[], u: Usage): Promise<VerifResultaat> {
  if (!paren.length) return { status: "ok", oordelen: new Map(), ms: 0 };
  const start = Date.now();
  const small = /llama-3\.2-[13]b/.test(model);
  const maxTokens = 65 * paren.length + 60;
  u.verifCalls = (u.verifCalls || 0) + 1;
  try {
    const txt = await chat(ai, model, VERIF_SYS, verifPrompt(paren), maxTokens, u, !small);
    const ms = Date.now() - start;
    u.verifMs = (u.verifMs || 0) + ms;
    if (u.laatsteAfgekapt) {
      u.verifFouten = (u.verifFouten || 0) + 1;
      return { status: "fout", fout: "verificatie afgekapt", ms };
    }
    const oordelen = leesVerificatie(txt, paren.map((p) => p.id));
    if (!oordelen) {
      u.verifFouten = (u.verifFouten || 0) + 1;
      return { status: "fout", fout: "ongeldige verificatie-JSON", ms };
    }
    return { status: "ok", oordelen, ms };
  } catch (e: any) {
    const ms = Date.now() - start;
    u.verifMs = (u.verifMs || 0) + ms;
    u.verifFouten = (u.verifFouten || 0) + 1;
    return { status: "fout", fout: String(e?.message || e || "verificatie mislukt").slice(0, 120), ms };
  }
}

// ---- Inhoudelijke bronwijziging detecteren (her-samenvatten + "Bijgewerkt om HH:MM") ----
const STOP_KERN = new Set(
  "een het van voor met bij naar door over uit aan ook dat die dit deze zijn was waren wordt worden werd heeft hebben had hij zij haar hun niet maar als dan nog wel per zal zou kan kunnen moet wil gaat".split(" ")
);
const HERZ_SIGNAAL = /\b(?:ingetrokken|gevonden|terecht|gecorrigeerd|rectificatie|update|bijgewerkt|aangepast|herzien)\b/i;

function normKernDelen(tekst: string): { woorden: string[]; getallen: string[]; signaal: boolean } {
  const s = (tekst || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const getallen = [...new Set((s.match(/\b\d+(?:[-.,]\d+)*\b/g) || []).map((g) => g.replace(/[.,]/g, "")))].sort();
  const ws = [...new Set((s.match(/[\p{L}]{4,}/gu) || []).filter((w) => !STOP_KERN.has(w)))].slice(0, 50).sort();
  return { woorden: ws, getallen, signaal: HERZ_SIGNAAL.test(s) };
}

/** Compacte vingerafdruk van de inhoudelijke brontekst (getallen + inhoudswoorden + herzieningssignaal). */
export function bronTekstKern(tekst: string): string {
  const { woorden, getallen, signaal } = normKernDelen(tekst);
  return (signaal ? "1" : "0") + "|" + getallen.join(",") + "|" + woorden.join(" ");
}

/** True als de brontekst inhoudelijk is gewijzigd (ander getal/nummer, nieuw intrek-/gevonden-signaal, of >= 4 gewijzigde inhoudswoorden met Jaccard < 0,80). */
export function isInhoudelijkGewijzigd(oudeKern: string | undefined, nieuweTekst: string): boolean {
  if (!oudeKern) return false;
  const nieuw = bronTekstKern(nieuweTekst);
  if (oudeKern === nieuw) return false;
  const [oudSig, oudG, oudW] = oudeKern.split("|");
  const [nieuwSig, nieuwG, nieuwW] = nieuw.split("|");
  if (oudSig !== "1" && nieuwSig === "1") return true;
  if ((oudG || "") !== (nieuwG || "")) return true;
  const a = new Set((oudW || "").split(" ").filter(Boolean));
  const b = new Set((nieuwW || "").split(" ").filter(Boolean));
  if (!a.size || !b.size) return false;
  let gedeeld = 0;
  for (const w of a) if (b.has(w)) gedeeld++;
  const verschil = (a.size - gedeeld) + (b.size - gedeeld);
  const jaccard = gedeeld / (a.size + b.size - gedeeld);
  return verschil >= 4 && jaccard < 0.8;
}
