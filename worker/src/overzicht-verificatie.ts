import type { RunCtx } from "./run-ctx";
import { isPromptEcho } from "./ai";
import { bevatMetaZin, bevatOpvulling, telefoonnummerFout, verzonnenCijfer } from "./somcheck";
import { isWeigering } from "./weigering";
import { verifieerSommen } from "./verificatie";
import { eindigtNetjes, eersteZin } from "../../src/afkap";
import { overzichtMerk } from "../../src/overzicht-merk";

export { overzichtMerk };

export function deterministischeOverzichtFout(tekst: string, bron: string): string | null {
  if (!tekst.trim()) return "overzicht leeg";
  if (!eindigtNetjes(tekst)) return "afgebroken tekst";
  const som = { kop: "", ai: tekst, samenvatting: "", punten: [] as string[] };
  if (isPromptEcho(tekst) || isWeigering(som)) return "geen bruikbaar overzicht";
  if (bevatMetaZin(tekst)) return "meta-zin in overzicht";
  if (bevatOpvulling(som, bron)) return "opvulling of herhaling in overzicht";
  if (telefoonnummerFout(som, bron)) return "verkeerd telefoonnummer vs bron";
  if (verzonnenCijfer(som, bron)) return "verzonnen cijfer vs bron";
  return null;
}

/** Gebruik een hele zin uit de samenvatting of val terug op de kop. */
function tabZin(i: { kop: string; ai?: string }): string {
  const hele = eersteZin(i.ai || "");
  if (hele && hele.length <= 160) return hele.replace(/[.!?]+$/, ".");
  const kop = (i.kop || "").replace(/\s+/g, " ").trim().replace(/[\s,:;–—-]+$/, "");
  if (!kop) return hele;
  if (kop.length <= 159) return /[.!?…]$/.test(kop) ? kop : `${kop}.`;
  return `${kop.slice(0, 159).replace(/\s+\S*$/, "").replace(/[\s.,:;!?-]+$/, "")}…`;
}

/** Terugval bestaat alleen uit reeds gecontroleerde berichten. */
export function overzichtTerugval(items: any[]): string {
  return items.filter((i) => i && i.geverifieerd === true && !i.alleenLink && !i.ruw)
    .slice(0, 3).map(tabZin).filter(Boolean).join(" ");
}

export function overzichtAiBeschikbaar(c: RunCtx): boolean {
  if (c.tijdelijk) return false;
  const extern = !!(c.env.GROQ_API_KEY || c.env.ZAI_API_KEY || c.env.OPENROUTER_API_KEY || c.env.MISTRAL_API_KEY);
  if (c.usage?.llm?.cloudflare === false) return extern;
  if (c.quotaOut || c.tier() >= 4) return extern;
  return !!c.env.AI || extern;
}

/** Deterministische controle en verplichte AI-feitencontrole; hooguit één strengere herpoging. */
export async function controleerOverzicht(
  c: RunCtx,
  tekst: string,
  items: any[],
  bron: string,
  opnieuw?: (reden: string) => Promise<string>,
): Promise<string | null> {
  let huidig = tekst;
  for (let poging = 0; poging < 2; poging++) {
    let reden = deterministischeOverzichtFout(huidig, bron);
    if (!reden) {
      if (!overzichtAiBeschikbaar(c)) return null;
      const v = await verifieerSommen(c.env.AI, c.modelNu(), [{
        id: 1,
        bron: {
          id: 1, cat: "", 
          bronnen: [...new Set(items.flatMap((i) => (i.bronnen || []).map((b: any) => b?.site).filter((x: any) => typeof x === "string" && x)))],
          titels: items.map((i) => String(i.kop || "")),
          tekst: bron,
        },
        som: { kop: "", ai: huidig, samenvatting: "", punten: [] },
      }], c.usage);
      await c.cfStand?.();
      if (v.status === "fout") return null;
      const o = v.oordelen.get(1);
      if (!o) return null;
      if (o.ok) return huidig;
      reden = o.reden || "feitencontrole afgekeurd";
    }
    c.usage.verifAfgekeurd = (c.usage.verifAfgekeurd || 0) + 1;
    if (poging === 1 || !opnieuw || !overzichtAiBeschikbaar(c)) return null;
    try {
      huidig = await opnieuw(reden);
    } catch (e) {
      await c.aiFoutAf?.(e);
      return null;
    } finally {
      await c.cfStand?.();
    }
  }
  return null;
}
