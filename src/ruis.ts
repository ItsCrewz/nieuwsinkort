import { isPromotieItem, isPuzzelLink } from "../worker/src/puzzel";
import { veiligeUrl } from "./url";
import { alleenVandaag, vanVandaag } from "./vandaag";

export type RuisKaart = {
  kop?: string; ai?: string; samenvatting?: string; cat?: string; t?: number;
  alleenLink?: boolean; ruw?: boolean; geverifieerd?: boolean;
  bronnen?: { site?: string; href?: string; ft?: string; fd?: string }[];
};

const REDENEN = ["alleenLink", "ruw", "ongeverifieerd", "legeTekst", "politiek", "social", "column", "opinie", "promotie", "puzzel", "gelijkeTekst", "zonderBron"] as const;
export type Ruisreden = typeof REDENEN[number];

const tekst = (waarde: unknown) => typeof waarde === "string" ? waarde.trim() : "";
function vormlabel(label: string) {
  const naam = `(?:${label})`;
  const haakjes = `(?:\\(\\s*${naam}\\s*\\)|\\[\\s*${naam}\\s*\\])`;
  return new RegExp(
    `^${naam}\\s*[:|–—-]|[:|–—-]\\s*${naam}$|^${haakjes}(?:\\s|[:|–—-]|$)|(?:^|\\s)${haakjes}$`, "iu",
  );
}
const COLUMN = vormlabel("column");
const OPINIE = vormlabel("opinie|opiniestuk|lezersbrief|ingezonden brief");
const PARTIJPOST = vormlabel("partijpost|partijbericht");
const SOCIALPOST = vormlabel("socialpost|sociale-mediapost|socialemediapost");

function isSocialPost(url: URL) {
  const host = url.hostname.replace(/^(?:www|m|mobile)\./u, "");
  const pad = url.pathname;
  switch (host) {
    case "x.com": case "twitter.com": return /^\/(?:[^/]+|i\/web)\/status\/\d+(?:\/|$)/u.test(pad);
    case "instagram.com": return /^\/(?:p|reels?|tv)\/[^/]+/u.test(pad);
    case "facebook.com": return /^\/[^/]+\/(?:posts|videos)\/[^/]+|^\/(?:reel\/[^/]+|(?:permalink|story)\.php$)/u.test(pad);
    case "threads.net": case "threads.com": return /^\/@[^/]+\/post\/[^/]+/u.test(pad);
    case "bsky.app": return /^\/profile\/[^/]+\/post\/[^/]+/u.test(pad);
    case "tiktok.com": return /^\/@[^/]+\/video\/\d+/u.test(pad);
    default: return false;
  }
}

/** Redenen die automatisch herkenbaar zijn, zonder tekst over het onderwerp als label te lezen. */
export function ruisredenen(i: RuisKaart): Ruisreden[] {
  const redenen: Ruisreden[] = [];
  const kop = tekst(i.kop), kern = tekst(i.ai), sam = tekst(i.samenvatting);
  if (i.alleenLink) redenen.push("alleenLink");
  if (i.ruw) redenen.push("ruw");
  if (i.geverifieerd !== true) redenen.push("ongeverifieerd");
  if (!kop || !kern || !sam) redenen.push("legeTekst");
  else if (kop.toLowerCase() === kern.toLowerCase() && kern.toLowerCase() === sam.toLowerCase()) redenen.push("gelijkeTekst");

  const bronnen = (Array.isArray(i.bronnen) ? i.bronnen : []).flatMap((b) => {
    const href = typeof b?.site === "string" && veiligeUrl(tekst(b.href));
    return href ? [{ bron: b, url: new URL(href) }] : [];
  });
  if (!bronnen.length) redenen.push("zonderBron");
  const alleBronnen = (test: (b: (typeof bronnen)[number]) => boolean) => bronnen.length > 0 && bronnen.every(test);
  const alleSocial = alleBronnen(({ url }) => isSocialPost(url));
  // De Worker gebruikt de rubriek Politiek voor partijaccounts. Een nieuwsbron kan een post als extra bron hebben.
  if (PARTIJPOST.test(kop) || alleBronnen(({ bron }) => PARTIJPOST.test(tekst(bron.ft))) ||
      (i.cat === "politiek" && alleBronnen(({ url, bron }) => isSocialPost(url) || /\s\(YouTube\)$/iu.test(tekst(bron.site))))) redenen.push("politiek");
  if (SOCIALPOST.test(kop) || alleSocial || alleBronnen(({ bron }) => SOCIALPOST.test(tekst(bron.ft)))) redenen.push("social");
  if (COLUMN.test(kop) || alleBronnen(({ bron, url }) => COLUMN.test(tekst(bron.ft)) || /^\/columns?\//iu.test(url.pathname))) redenen.push("column");
  if (OPINIE.test(kop) || alleBronnen(({ bron, url }) => OPINIE.test(tekst(bron.ft)) || /^\/(?:opinie|opinions?)\//iu.test(url.pathname))) redenen.push("opinie");

  if (alleBronnen(({ url }) => isPuzzelLink(url.href))) redenen.push("puzzel");
  else if (isPromotieItem({ ...i, bronnen: bronnen.map(({ bron }) => bron) })) redenen.push("promotie");
  return redenen;
}

const geldig = (i: unknown): i is RuisKaart => !!i && typeof i === "object" && !Array.isArray(i);

function telRuis(items: RuisKaart[]) {
  const perReden = Object.fromEntries(REDENEN.map((reden) => [reden, 0])) as Record<Ruisreden, number>;
  let ruis = 0;
  for (const i of items) {
    const redenen = ruisredenen(i);
    for (const reden of redenen) perReden[reden]++;
    if (redenen.length) ruis++;
  }
  return { totaal: items.length, ...perReden, ruis, aandeel: items.length ? ruis / items.length : null };
}

/** Telt automatisch herkenbare ruis onder de berichten van vandaag. */
export function meetRuis(items: unknown[], nu: number) {
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  return telRuis(items.filter(geldig).filter((i) => vanVandaag(i.t, nu)));
}

/** Meet de feed van vandaag en de hoofdselectie uit een opgeslagen datarespons. */
export function meetRuisBestand(data: unknown, nu: number) {
  if (!data || typeof data !== "object" || !Array.isArray((data as { items?: unknown }).items)) throw new TypeError("Respons bevat geen items-lijst");
  if (!Number.isFinite(nu)) throw new TypeError("Ongeldig meettijdstip");
  const respons = data as { items: unknown[]; hoofdselectie?: { items?: unknown } };
  const feed = alleenVandaag(respons, nu).items.filter(geldig);
  const selectie = respons.hoofdselectie?.items;
  return { ...telRuis(feed), selectie: telRuis(Array.isArray(selectie) ? selectie.filter(geldig) : []) };
}
