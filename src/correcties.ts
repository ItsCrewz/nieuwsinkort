// Gerichte correctie (hotfix #2812): het brandweerbericht over 0900-0904 stelde dat dit nummer "in plaats van 112" is. Dat is onjuist:
// 0900-0904 is alleen voor niet-spoedeisende meldingen. Bestaande data in KV/DO blijft zo staan; daarom wordt hier bij het uitgeven
// (data.json, SSR, metadata, dag-/tabsamenvatting) en bij het lezen van lokale kopieën (offline, bewaard) gecorrigeerd.
const HREF = "wel-brandweer-maar-geen-spoed-bel-0900-0904";
export const BRAND_AI = "0900-0904 is alleen voor niet-spoedeisende meldingen. Bij brand, gewonden of direct gevaar altijd 112 bellen.";
export const BRAND_SAMENVATTING = "Rond de jaarwisseling is het druk bij de hulpdiensten. Het nummer 0900-0904 is alleen voor niet-spoedeisende meldingen, zoals een omgevallen boom. Bij brand, gewonden of direct gevaar bel je altijd 112, zodat de meldkamer bereikbaar blijft voor echte noodsituaties.";
export const BRAND_ZIN = "In Haarlem vraagt de brandweer om 0900-0904 alleen te bellen voor niet-spoedeisende meldingen; bij brand, gewonden of direct gevaar bel je altijd 112.";
// Zin met 0900-0904 (begint op een niet-spatie: de spatie na de vorige zin blijft staan) die het nummer als vervanging van 112 voorstelt (met de vaste vervolgzin van de oude tekst).
const FOUT_ZIN = /(?:[^\s.!?\n][^.!?\n]*)?0900-0904[^.!?\n]*in plaats van 112[^.!?\n]*[.!?]?(?:\s*Dit is om de meldkamer bereikbaar te houden\.)?/g;

const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const isBrand = (i: any) => isObj(i) && Array.isArray(i.bronnen) && i.bronnen.some((b: any) => typeof b?.href === "string" && b.href.includes(HREF));

export const OUDE_BRONVERMELDING = /(De tekst is bewerkt door Nieuws in )het kort\b/;

/** Werk de sitenaam ook bij in bronvermeldingen uit oudere kopieën. */
export function herstelBronvermelding<T>(bron: T): T {
  if (!isObj(bron) || typeof bron.vermelding !== "string") return bron;
  const vermelding = bron.vermelding.replace(OUDE_BRONVERMELDING, "$1Kort");
  return vermelding === bron.vermelding ? bron : { ...bron, vermelding };
}

function corrigeerDagItem<T>(i: T): T {
  if (!isObj(i) || !Array.isArray(i.bronnen)) return i;
  const bronnen = i.bronnen.map(herstelBronvermelding);
  return bronnen.some((b, n) => b !== i.bronnen[n]) ? { ...i, bronnen } : i;
}

export function corrigeerItem<T>(i: T): T {
  if (isObj(i) && i.id === "47jfbzvx" && i.geverifieerd === true &&
    i.kop === "Negen woningen ontruimd in Heeswijk-Dinther door vuurwerkbom" &&
    typeof i.samenvatting === "string" && i.samenvatting.includes("dat er geen explosief was")) {
    return { ...i, kop: "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis" };
  }
  if (!isBrand(i)) return i;
  const x: any = i;
  return { ...x, ai: BRAND_AI, samenvatting: BRAND_SAMENVATTING } as T;
}
const zin = (s: string) => s.includes("0900-0904") ? s.replace(FOUT_ZIN, BRAND_ZIN) : s;
const diep = (v: any, n = 0): any => typeof v === "string" ? zin(v) : n < 4 && Array.isArray(v) ? v.map((x) => diep(x, n + 1)) : n < 4 && isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, diep(w, n + 1)])) : v;

/** Dagdata (data.json): items, hoofdselectie, dag- en tabsamenvatting. Geeft hetzelfde object terug als er niets te corrigeren valt. */
export function corrigeerData<T>(d: T, corrigeer = corrigeerItem): T {
  if (!isObj(d)) return d;
  const x: any = d;
  let uit = x;
  const zet = (k: string, w: unknown) => { if (w !== x[k]) uit = uit === x ? { ...x, [k]: w } : { ...uit, [k]: w }; };
  const items = (l: any) => { if (!Array.isArray(l)) return l; const n = l.map((i) => corrigeerDagItem(corrigeer(i))); return n.some((v, k) => v !== l[k]) ? n : l; };
  zet("items", items(x.items));
  if (isObj(x.hoofdselectie)) { const h = items(x.hoofdselectie.items); if (h !== x.hoofdselectie.items) zet("hoofdselectie", { ...x.hoofdselectie, items: h }); }
  if (typeof x.dag_samenvatting === "string") zet("dag_samenvatting", zin(x.dag_samenvatting));
  if (x.tab_samenvatting != null && JSON.stringify(x.tab_samenvatting).includes("in plaats van 112")) zet("tab_samenvatting", diep(x.tab_samenvatting));
  return uit;
}

/** Blijvende intrekkingen: ook bewaarde berichten van eerdere dagen krijgen zo een melding. */
export type Intrekking = string | { id: string; dag?: string };
export const INGETROKKEN_BERICHTEN: Intrekking[] = [];

/** Blijvende correcties voor bewaarde berichten die niet meer in de dagelijkse data staan. */
export const BEWAARDE_CORRECTIES: { id: string; dag?: string; wijziging: Partial<import("./types").Item> }[] = [];

export function pastBij(verwijzing: unknown, id: string, dag: string): boolean {
  if (typeof verwijzing === "string") return verwijzing === id;
  return isObj(verwijzing) && verwijzing.id === id && (verwijzing.dag === undefined || verwijzing.dag === dag);
}

export function corrigeerMeer<T>(item: unknown, meer: T): T {
  if (!isBrand(item) || !isObj(meer)) return meer;
  const uit: Record<string, any> = { ...meer };
  if (Array.isArray(uit.uitleg)) uit.uitleg = uit.uitleg.map((p: unknown) => typeof p === "string" ? zin(p) : p);
  if (Array.isArray(uit.perBron)) uit.perBron = uit.perBron.map((b: any) => isObj(b) && Array.isArray(b.punten) ? { ...b, punten: b.punten.map((p: unknown) => typeof p === "string" ? zin(p) : p) } : b);
  return uit as T;
}
