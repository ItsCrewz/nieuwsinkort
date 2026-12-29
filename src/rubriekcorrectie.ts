import { officieleKaart } from "./aparte-kaart";
// Corrigeert ook al opgeslagen kaarten bij het uitgeven, zonder op de volgende Worker-run te wachten.
import { herindeel, opgeslagenNederlandsOnderwerp } from "./regio";
import { sportCatItem } from "../worker/src/sportcat";

export function corrigeerRubriek<T>(item: T): T {
  if (!item || typeof item !== "object") return item;
  const i = item as any;
  if (officieleKaart(i)) return i.cat === "nl" ? item : { ...i, cat: "nl" } as T;
  if (i.cat === "buitenland") {
    if (opgeslagenNederlandsOnderwerp(i)) return { ...i, cat: "nl" } as T;
    // Behoud de bestaande AEX-/Amsterdam-correctie die eerder in de frontend via herindeel() liep.
    const bestaand = herindeel(i);
    return bestaand.cat !== i.cat ? bestaand : item;
  }
  if (i.cat !== "nl" && i.cat !== "auto") return item;
  const bronnen = Array.isArray(i.bronnen) ? i.bronnen.filter((b: any) => b && typeof b === "object") : [];
  const cat = sportCatItem({
    cat: i.cat,
    kop: typeof i.kop === "string" ? i.kop : "",
    ai: typeof i.ai === "string" ? i.ai : "",
    samenvatting: typeof i.samenvatting === "string" ? i.samenvatting : "",
    bronnen: bronnen.map((b: any) => ({
      href: typeof b.href === "string" ? b.href : "",
      ft: typeof b.ft === "string" ? b.ft : "",
      fd: typeof b.fd === "string" ? b.fd : "",
    })),
  });
  if (i.cat === "auto") {
    // Alleen incidenten uit Auto terugzetten; andere sportindelingen blijven aan de Worker.
    return cat === "nl" || cat === "buitenland" ? { ...i, cat } as T : item;
  }
  if (cat === "auto") return { ...i, cat } as T;
  const beschrijvingen = [typeof i.omschrijving === "string" ? i.omschrijving : "", ...bronnen.map((b: any) => typeof b.fd === "string" ? b.fd : "")].filter(Boolean).join(" ");
  const nieuw = herindeel({ ...i, bronnen, omschrijving: beschrijvingen });
  return nieuw.cat !== i.cat ? { ...item, cat: nieuw.cat } as T : item;
}
