import { chat, type In, type Sum, type Usage } from "./ai";
import { isKleinModel } from "../../src/modellen";
import { primairVan } from "../../src/primaire-bronnen";
import { officieleUrl } from "../../src/aparte-kaart";

export const VOORWAARDEN_INSTRUCTIE =
  "Behoud bij elke claim de essentiële voorwaarden en beperkingen, ook als het veld los wordt getoond. " +
  "Controleer wie wat beweert en behoud ontkenning en onzekerheid. Bij nood: behoud het onderscheid tussen spoed (112) en geen spoed. " +
  "Bij gezondheid: behoud doelgroep, uitzonderingen en woorden als kan of vermoedelijk. Bij geld: behoud drempels, doelgroep en ingangs- of einddatum. " +
  "Bij wetgeving: onderscheid een plan of wetsvoorstel, een aangenomen voorstel en een geldende wet.";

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
  "of (5) bij het OM: een verdachte als dader presenteren of namen van verdachten noemen. " +
  "Wees precies maar niet onredelijk: gewone B1-herformulering van feiten uit de bron is toegestaan. " +
  "Antwoord uitsluitend met geldige JSON, zonder uitleg of markdown.";

export function verifPrompt(paren: VerifPaar[]): string {
  const payload = paren.map((p) => ({
    id: p.id,
    bronnen: p.bron.bronnen,
    titels: p.bron.titels,
    brontekst: p.bron.tekst,
    ...(officieleUrl(p.bron.url) ? {
      extraControle: "Keur AF als bij een beschreven geldbedrag, financiële regel, wet, wetsvoorstel of uitspraak een essentiële voorwaarde of beperking uit de bron ontbreekt. Controleer onder meer doelgroep, toepassingsbereik, termijnen, drempels en uitzonderingen. Keur ook af als weglaten de claim breder maakt, bijvoorbeeld als een toetsrente alleen geldt bij een rentevastperiode van minder dan tien jaar en die beperking ontbreekt. Beoordeel ook kop, korte kern en kernpunten afzonderlijk: die kunnen los van de samenvatting zichtbaar zijn. Gebruik de volledige brontekst als bewijs; de feedtitel alleen is onvoldoende." +
        (primairVan(p.bron.url)?.partij ? " Keur ook af als de kop, korte kern, samenvatting of een kernpunt een bewering, verzoek of voorstel van de fractie als vaststaand feit presenteert." : ""),
    } : {}),
    samenvatting: {
      kop: p.som.kop,
      ai: p.som.ai,
      samenvatting: p.som.samenvatting,
      punten: p.som.punten,
    },
  }));
  return (
    "Controleer kop, kern, samenvatting en ieder punt afzonderlijk. Keur het hele item af als één veld de bron sterker of ruimer maakt of als bewijs voor een claim ontbreekt. " +
    VOORWAARDEN_INSTRUCTIE + " Bij tegenstrijdigheid gaat actuele artikeltekst voor op een oudere feedtitel of beschrijving.\n" +
    (payload.some((p) => p.extraControle) ? "Volg per bericht ook de instructie in extraControle als dit veld aanwezig is.\n" : "") +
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
    const id = x?.id;
    if (!toegestaan.has(id)) continue;
    if (uit.has(id) || typeof x.ok !== "boolean") return null;
    const reden = typeof x.reden === "string" ? x.reden.replace(/\s+/g, " ").trim().slice(0, 160) : undefined;
    uit.set(id, x.ok ? { ok: true } : { ok: false, reden: reden || "feitencontrole afgekeurd" });
  }
  return uit.size > 0 ? uit : null;
}

/** Verplichte AI-feitencontrole vóór publicatie. Bij uitval (timeout, HTTP-fout, ongeldige/afgekapte JSON, limiet) altijd status "fout" (fail-closed). */
export async function verifieerSommen(ai: Ai, model: string, paren: VerifPaar[], u: Usage): Promise<VerifResultaat> {
  if (!paren.length) return { status: "ok", oordelen: new Map(), ms: 0 };
  const start = Date.now();
  const small = isKleinModel(model);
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
/** Compacte hash van de volledige tekst; alleen hoofdletters, witruimte en gewone leestekens vallen weg. Ontkenningen en woordvolgorde blijven behouden. */
export function tekstHash(tekst: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < tekst.length; i++) {
    const ch = tekst.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export function bronTekstKern(tekst: string): string {
  const s = (tekst || "").normalize("NFKC").toLowerCase();
  // Numerieke scheidingstekens, voortekens, valuta en percentages behouden.
  const delen = s.match(/(?:^|(?<=[\s(]))[-−+]\d+(?:[.,:\-/]\d+)*|\d+(?:[.,:\-/]\d+)*|[\p{L}\p{N}]+|[€$£%]/gu) || [];
  return "v2|" + tekstHash(delen.join(" "));
}

/** True als de brontekst inhoudelijk is gewijzigd. */
export function isInhoudelijkGewijzigd(oudeKern: string | undefined, nieuweTekst: string): boolean {
  if (!oudeKern) return false;
  return oudeKern !== bronTekstKern(nieuweTekst);
}

/** Vingerafdruk van de gepubliceerde inhoud: alleen na een geslaagde AI-controle opgeslagen. */
export function verificatieMerk(s: Pick<Sum, "kop" | "ai" | "samenvatting" | "punten">): string {
  return "v1:" + tekstHash(JSON.stringify([s.kop, s.ai, s.samenvatting, s.punten || []]));
}

export function isGeverifieerd(s: Sum): boolean {
  return typeof s.geverifieerd === "string" && s.geverifieerd === verificatieMerk(s);
}

export type BronVersie = { rss: Record<string, string>; art: Record<string, string>; feed?: Record<string, string> };
