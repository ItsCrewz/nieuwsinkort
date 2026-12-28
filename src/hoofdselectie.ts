import { veiligeUrl } from "./url";
import { vanVandaag } from "./vandaag";
import { ontdubbelVerhalen } from "./verhaaldubbel";

type Kandidaat = {
  id?: string; kop: string; ai?: string; samenvatting?: string; cat?: string;
  t?: number; ruw?: boolean; bronnen?: { site: string; href: string }[];
};

export const isColumnKop = (kop: string) => /^\s*column\s*[:|–—-]/iu.test(kop) || /[:|–—-]\s*column\s*$/iu.test(kop) || /^\s*\(\s*column\s*\)(?:\s|$)/iu.test(kop) || /(?:^|\s)\(\s*column\s*\)\s*$/iu.test(kop);
const norm = (s: string) => s.trim().toLocaleLowerCase("nl");
export const isGelijkeTekst = (i: { kop: string; ai: string; samenvatting: string }) => norm(i.kop) === norm(i.ai) && norm(i.ai) === norm(i.samenvatting);

/** Selectie uit de beschikbare dagberichten; bronbereikbaarheid en inhoud vergen aparte controle. */
export function hoofdselectie<T extends Kandidaat>(items: T[], nu: number) {
  const geschikt = items.map((i) => i && { ...i, bronnen: Array.isArray(i.bronnen) ? i.bronnen.filter((b) => typeof b?.site === "string" && typeof b.href === "string") : [] }).filter((i) => {
    if (!i || i.ruw || (i as any).alleenLink || i.cat === "politiek" || !vanVandaag(i.t, nu)) return false;
    if (typeof i.kop !== "string" || !i.kop.trim() || typeof i.ai !== "string" || typeof i.samenvatting !== "string") return false;
    if (isColumnKop(i.kop)) return false;
    if (!i.ai.trim() || !i.samenvatting.trim() || isGelijkeTekst(i as { kop: string; ai: string; samenvatting: string })) return false;
    return Array.isArray(i.bronnen) && i.bronnen.some((b) => typeof b?.href === "string" && !!veiligeUrl(b.href));
  });
  const gekozen: T[] = [];
  let woorden = 0;
  for (const item of ontdubbelVerhalen(geschikt).sort((a, b) => (b.t || 0) - (a.t || 0))) {
    const aantal = `${item.kop} ${item.ai} ${item.samenvatting}`.trim().split(/\s+/u).length;
    if (gekozen.length === 15) break;
    if (woorden + aantal > 1150) continue;
    gekozen.push(item); woorden += aantal;
  }
  return { items: gekozen, tekort: Math.max(0, 10 - gekozen.length), woorden, leestijd: woorden / 230 };
}
