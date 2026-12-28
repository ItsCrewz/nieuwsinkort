import { haal } from "./haal";
import { OPEN_UA as UA } from "../../src/open-bronnen";

type Regel = { allow: boolean; pad: string };
type Groep = { agents: string[]; regels: Regel[]; signalen: string[] };
export type RobotsUitkomst = { artikel: boolean; bron: boolean; reden?: string; wachtTot?: number };

const TDM = /text and data mining|text-mining|text mining|tekst- en datamining|data mining activities|(?:scraping|screen scraping)[^\n]{0,160}(?:not permitted|not allowed|prohibited|forbidden)|(?:niet toegestaan)[^\n]{0,200}scraping|scraping[^\n]{0,200}niet toegestaan/i;

function past(pad: string, regel: string): boolean {
  if (!regel) return false;
  const eind = regel.endsWith("$");
  const p = eind ? regel.slice(0, -1) : regel;
  const re = p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp("^" + re + (eind ? "$" : "")).test(pad);
}

/** Robotsregels voor onze eigen crawler en expliciete voorbehouden voor AI-invoer. */
export function leesRobots(tekst: string, url: string): RobotsUitkomst {
  const groepen: Groep[] = [];
  let huidig: Groep | undefined;
  let regelsBegonnen = false;
  for (const ruw of tekst.split(/\r?\n/)) {
    const l = ruw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!huidig || regelsBegonnen) { huidig = { agents: [], regels: [], signalen: [] }; groepen.push(huidig); regelsBegonnen = false; }
      huidig.agents.push(v.toLowerCase());
    } else if (huidig && (k === "allow" || k === "disallow")) {
      regelsBegonnen = true;
      huidig.regels.push({ allow: k === "allow", pad: v });
    } else if (huidig && k === "content-signal") {
      regelsBegonnen = true;
      huidig.signalen.push(v.toLowerCase());
    }
  }
  const eigen = groepen.filter((g) => g.agents.some((a) => a === "nieuwsinkort"));
  const gekozen = eigen.length ? eigen : groepen.filter((g) => g.agents.includes("*"));
  const u = new URL(url), pad = u.pathname + u.search;
  let beste: Regel | undefined;
  for (const g of gekozen) for (const r of g.regels) {
    if (!past(pad, r.pad)) continue;
    if (!beste || r.pad.length > beste.pad.length || (r.pad.length === beste.pad.length && r.allow)) beste = r;
  }
  const signalen = groepen.filter((g) => g.agents.some((a) => a === "*" || a === "nieuwsinkort")).flatMap((g) => g.signalen);
  const comments = tekst.split(/\r?\n/).filter((l) => l.trim().startsWith("#")).map((l) => l.trim().replace(/^#+\s*/, "")).join(" ");
  if (signalen.some((s) => /ai-input\s*=\s*no/.test(s)) || TDM.test(comments)) return { artikel: false, bron: false, reden: "robots.txt: gebruik niet toegestaan" };
  if (beste && !beste.allow) {
    // Een gepubliceerde RSS-feed blijft bruikbaar als de uitgever AI-invoer expliciet toestaat.
    const aiJa = signalen.some((s) => /ai-input\s*=\s*yes/.test(s));
    return { artikel: false, bron: aiJa, reden: "robots.txt: artikel niet toegestaan" };
  }
  return { artikel: true, bron: true };
}

export function retryTijd(r: Response, now = Date.now()): number | undefined {
  const v = r.headers.get("retry-after");
  if (!v) return undefined;
  const t = /^\d+$/.test(v.trim()) ? now + Number(v.trim()) * 1000 : Date.parse(v);
  return Number.isFinite(t) && t > now ? t : undefined;
}

const cache = new Map<string, { at: number; p: Promise<string | RobotsUitkomst> }>();

export function wisRobotsCache() { cache.clear(); }

export async function controleerRobots(url: string): Promise<RobotsUitkomst> {
  const u = new URL(url), origin = u.origin;
  let c = cache.get(origin);
  if (c) {
    const vorig = await c.p;
    if (typeof vorig !== "string" && vorig.wachtTot) {
      if (Date.now() < vorig.wachtTot) return vorig;
      if (cache.get(origin) === c) cache.delete(origin);
      c = cache.get(origin);
    }
  }
  if (!c || Date.now() - c.at > 6 * 3600e3) {
    if (cache.size >= 300) cache.clear();
    const p = (async (): Promise<string | RobotsUitkomst> => {
      try {
        const r = await haal(origin + "/robots.txt", { ua: UA, accept: "text/plain", timeout: 5000, extern: true });
        if (r.ok) return (await r.text()).slice(0, 500000);
        await r.body?.cancel().catch(() => {});
        if (r.status === 404 || r.status === 410) return "";
        // Robotsbestand niet beschikbaar: geen artikel ophalen. De RSS-feed zelf kan nog toegestaan zijn.
        const wachtTot = retryTijd(r);
        return { artikel: false, bron: true, reden: `robots.txt HTTP ${r.status}`, ...(wachtTot ? { wachtTot } : {}) };
      } catch (e: any) {
        return { artikel: false, bron: true, reden: "robots.txt niet bereikbaar" };
      }
    })();
    c = { at: Date.now(), p };
    cache.set(origin, c);
  }
  const v = await c.p;
  if (typeof v !== "string") {
    // Tijdelijke fouten niet zes uur onthouden.
    if (Date.now() - c.at > 10 * 60e3 && !(v.wachtTot && Date.now() < v.wachtTot)) cache.delete(origin);
    return v;
  }
  return leesRobots(v, url);
}

/** Betaalmuur, cookiemuur of TDM-voorbehoud in een artikelantwoord. */
export function paginaBeperking(r: Response, html: string): string | null {
  if (r.headers.get("tdm-reservation")?.trim() === "1") return "TDM-voorbehoud";
  if (r.headers.get("cf-mitigated")?.toLowerCase() === "challenge") return "geblokkeerd";
  const robots = [r.headers.get("x-robots-tag") || "", ...[...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((m) => /name\s*=\s*["']?(robots|nieuwsinkort)["'\s>]/i.test(m))].join(" ");
  if (/\b(noai|noimageai)\b/i.test(robots)) return "AI-gebruik niet toegestaan";
  if (/<meta\b[^>]*name\s*=\s*["']tdm-reservation["'][^>]*content\s*=\s*["']1["']/i.test(html) || /<meta\b[^>]*content\s*=\s*["']1["'][^>]*name\s*=\s*["']tdm-reservation["']/i.test(html)) return "TDM-voorbehoud";
  if (r.url) {
    try {
      const u = new URL(r.url);
      if (/(^|[.-])(consent|myprivacy|privacywall|cookiewall)([.-]|$)/i.test(u.hostname) || /^\/(consent|cookie-?consent|cookiewall|privacywall|paywall|login|inloggen)(\/|$)/i.test(u.pathname)) return "cookie- of betaalmuur";
    } catch { /* geen geldige eind-URL */ }
  }
  const titel = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "";
  if (/just a moment|access denied|attention required|cookie.{0,20}(consent|instellingen)|toestemming/i.test(titel)) return "geblokkeerd of cookiemuur";
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: any;
    try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [j];
    while (stack.length) {
      const x = stack.pop();
      if (!x || typeof x !== "object") continue;
      if (Array.isArray(x)) { stack.push(...x); continue; }
      const typen = ([] as any[]).concat(x["@type"] || []).map(String);
      if (typen.some((t) => /Article$|NewsArticle|BlogPosting|Reportage|WebPage$/.test(t)) && betaald(x)) return "betaalmuur";
      if (x["@graph"]) stack.push(x["@graph"]);
    }
  }
  return null;
}
function betaald(x: any): boolean {
  const nee = (v: any) => v === false || String(v).toLowerCase() === "false";
  if (nee(x.isAccessibleForFree)) return true;
  return ([] as any[]).concat(x.hasPart || []).some((p: any) => p && typeof p === "object" && nee(p.isAccessibleForFree));
}
