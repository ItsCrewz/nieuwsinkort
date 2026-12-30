import { openBron, PRORAIL_SITEMAP, type OpenBron } from "../../src/open-bronnen";
import { ams, midnight } from "../../src/tijd";
import { decode, parseFeed, type Entry } from "./parse";

export const OPEN_ONVOLLEDIG = "[artikeltekst onvolledig]";
export const OPEN_UITGESLOTEN = "[artikel uitgesloten: auteursrecht]";
export const PRORAIL_VENSTER_MS = 48 * 3600e3;
export const PRORAIL_MAX_KANDIDATEN = 10;
export const PRORAIL_MAX_ARTIKELEN = 5;

/** Alleen artikelen op het eigen domein; http-links (CPB) direct naar https. */
export function openArtikelUrl(feed: string, link: string): string | null {
  const p = openBron(feed);
  if (!p || openBron(link)?.id !== p.id) return null;
  try {
    const u = new URL(link);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.port) return null;
    u.protocol = "https:";
    u.hash = "";
    if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|gif|webp|mp4)$/i.test(u.pathname)) return null;
    if (p.id === "eu" && !u.pathname.startsWith("/nieuws-en-evenementen/nieuws/")) return null;
    if (p.id === "surf" && !/^\/nieuws\/[^/]+/.test(u.pathname)) return null;
    if (p.id === "cpb" && /^\/(?:column|blog|blogs|agenda|vacatures?)(?:\/|$)/i.test(u.pathname)) return null;
    if (p.id === "prorail" && !/^\/nieuws\/(?:[^/]+|\d{4}\/\d{2}\/[^/]+(?:\/[^/]+)?)\/?$/.test(u.pathname)) return null;
    if (!["eu", "surf", "cpb", "prorail"].includes(p.id) && !/^\/actueel\/nieuws\/.+/.test(u.pathname)) return null;
    return u.toString();
  } catch { return null; }
}

export function openAuteursrecht(t: string): boolean {
  return /auteursrecht(?:elijk)?(?:e)? (?:beschermd|voorbehouden|beperking|uitzondering)|alle rechten voorbehouden|all rights reserved|niet (?:toegestaan|zonder toestemming) (?:over te nemen|te gebruiken)|overname (?:is )?niet toegestaan|(?:deze|dit) (?:tekst|artikel|bericht) valt niet onder|(?:tekst|artikel|bericht)\s*:\s*©|©\s*(?:anp|reuters|afp)/i.test(t || "");
}

const GEEN_NIEUWS = [
  /\bvacatures?\b|\bstageplek(?:ken)?\b|\bstages?\b|\btrainee(?:ship)?\b|werken bij|solliciteer/i,
  /\bbenoemingen?\b|^benoeming\b|\bbenoemd tot\b|\bnieuwe directeur\b/i,
  /\bwerkbezoek\b|\bwebinar(?:s)?\b|\bnieuwsbrief\b|\bpodcast\b|\bterugkijken\b|save the date|\bcolumn\b|\bblog\b/i,
  /\bopeningstijden\b|\bgewijzigde bereikbaarheid\b|\bcontactpersonen\b/i,
  /\bkerst(?:- en nieuwjaars)?wensen\b|\bnieuwjaarswensen\b|\bfelicitatie\b|\bverjaardag\b/i,
  /\b(?:meld je aan|schrijf je in|kom langs|erop uit|ontdek europa|europa experience|winactie|quiz|puzzel)\b/i,
  /\b(?:ledenraad|capture the flag|winnaars?|award|collegedag)\b/i,
  /\b(?:geloofsbrieven|jubileumviering)\b|\bprogramma\s*$/i,
  /\bverzoek tot overname\b|\baanbiedingsbrief\b|\bbeantwoording\b.*\bkamervragen\b|\bantwoorden op kamervragen\b/i,
  /\bhandreiking\b|\bmethodologisch/i,
];
export const OPEN_WAARSCHUWING = /waarschuw|terugroep|gevaar|risico|\blet op\b|bijwerking|uit de handel|storing|geen treinverkeer|geen treinen|kwetsbaar|dreiging|incident|boete/i;

export function openNieuwswaardig(titel: string, tekst = "", url = ""): boolean {
  const t = (titel || "").trim();
  if (!t || openAuteursrecht(t + " " + (tekst || ""))) return false;
  const p = openBron(url);
  if (/\bvacatures?\b|\bcolumn\b/i.test(t)) return false;
  if (p?.id === "koninklijkhuis") {
    if (/werkbezoek|geloofsbrieven|jubileum|verjaardag|felicitatie|reikt .* uit|\b(?:koning|koningin(?: máxima)?|koninklijk paar) bezoekt\b|\baanwezig bij\b|\bbij viering\b|\bopnames\b|\bprogramma\b/i.test(t)) return false;
  }
  if (p?.id === "eu" && /ontdek recepten|europa experience|^erop uit/i.test(t)) return false;
  if (OPEN_WAARSCHUWING.test(t)) return true;
  return !GEEN_NIEUWS.some((r) => r.test(t));
}

function xmlTijd(v: string): number | null {
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i.test(s)) return null;
  const dag = s.slice(0, 10);
  const controle = new Date(dag + "T00:00:00Z");
  if (!Number.isFinite(controle.getTime()) || controle.toISOString().slice(0, 10) !== dag) return null;
  const t = s.length === 10 ? midnight(Date.parse(dag + "T12:00:00Z")) : Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

function xmlVeld(b: string, naam: string, prefix: string): string {
  const tag = (prefix ? prefix + ":" : "") + naam;
  const m = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + "\\s*>", "i").exec(b);
  if (!m) return "";
  return decode(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
}

/** ProRail-sitemap: alleen recente nieuws-URL's, nieuwste eerst. lastmod is geen publicatiedatum. */
export function parseProRailSitemap(body: string, now = Date.now()): Entry[] {
  const xml = body.replace(/<!--[\s\S]*?-->/g, "");
  const root = /<(?:([\w-]+):)?urlset(?:\s[^>]*)?>/i.exec(xml);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !root) throw new Error("geen geldige ProRail-sitemap");
  const prefix = root[1] || "";
  const tag = (prefix ? prefix + ":" : "") + "url";
  const re = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + "\\s*>", "gi");
  const gezien = new Map<string, Entry>();
  for (const m of xml.matchAll(re)) {
    const l = openArtikelUrl(PRORAIL_SITEMAP, xmlVeld(m[1], "loc", prefix));
    if (!l) continue;
    const d = xmlTijd(xmlVeld(m[1], "lastmod", prefix));
    if (d == null || d > now + 15 * 60e3 || now - d > PRORAIL_VENSTER_MS) continue;
    const jaar = /\/nieuws\/(\d{4})\/(\d{2})\//.exec(new URL(l).pathname);
    if (jaar) {
      const maanden = [ams(now), ams(now - PRORAIL_VENSTER_MS)].map((a) => a.iso.slice(0, 7));
      if (!maanden.includes(jaar[1] + "-" + jaar[2])) continue;
    }
    const slug = new URL(l).pathname.replace(/\/$/, "").split("/").pop() || "";
    let t = slug;
    try { t = decodeURIComponent(slug); } catch { /* slug ongewijzigd gebruiken */ }
    t = t.replace(/[-_]+/g, " ").trim();
    if (!t) continue;
    t = t[0].toUpperCase() + t.slice(1);
    const vorig = gezien.get(l);
    if (!vorig || (vorig.d || 0) < d) gezien.set(l, { t, l, d, s: "" });
  }
  return [...gezien.values()].sort((a, b) => (b.d || 0) - (a.d || 0)).filter((e) => openNieuwswaardig(e.t, "", e.l)).slice(0, PRORAIL_MAX_KANDIDATEN);
}

/** RSS van de nieuwe bronnen: eigen links, alleen tekst en alleen nieuwswaardige berichten. */
export function parseOpenFeed(body: string, url: string, now = Date.now(), signalen?: {
  uitgeslotenLinks: string[]; ingetrokkenLinks: string[]; ingetrokkenRefs: string[];
}): Entry[] {
  if (url === PRORAIL_SITEMAP) return parseProRailSitemap(body, now);
  const out: Entry[] = [], gezien = new Set<string>();
  for (const e of parseFeed(body, url)) {
    const l = openArtikelUrl(url, e.l);
    if (e.ingetrokken) {
      if (l) signalen?.ingetrokkenLinks.push(l);
      if (e.feedId) signalen?.ingetrokkenRefs.push(e.feedId);
      continue;
    }
    if (!l || gezien.has(l)) continue;
    if (!openNieuwswaardig(e.t, e.s, l)) { signalen?.uitgeslotenLinks.push(l); continue; }
    gezien.add(l);
    out.push({ t: e.t, l, d: e.d, s: e.s, ...(e.feedId ? { feedId: e.feedId } : {}) });
  }
  return out;
}

function divs(html: string, test: (cls: string) => boolean): string[] {
  const out: string[] = [];
  let start = -1, depth = 0;
  for (const m of html.matchAll(/<(\/?)div\b([^>]*)>/gi)) {
    if (start < 0) {
      if (m[1]) continue;
      const cls = /\bclass\s*=\s*["']([^"']*)["']/i.exec(m[2])?.[1] || "";
      if (test(cls)) { start = (m.index ?? 0) + m[0].length; depth = 1; }
    } else if (m[1]) {
      depth--;
      if (depth === 0) { out.push(html.slice(start, m.index)); start = -1; }
    } else depth++;
  }
  return out;
}

const tekstVanHtml = (s: string) => decode(s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function openArtikelTekst(html: string, url: string): string[] {
  const p = openBron(url);
  if (!p) return [];
  const body0 = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|figure|figcaption|aside|nav|button|form|header|footer)\b[\s\S]*?<\/\1>/gi, " ");
  let delen: string[] = [];
  if (p.id === "prorail") {
    const intro = /<p\b[^>]*class\s*=\s*["']intro["'][^>]*>([\s\S]*?)<\/p>/i.exec(body0)?.[1];
    delen = [...(intro ? ["<p>" + intro + "</p>"] : []), ...divs(body0, (c) => /(^|\s)rich-text--main(\s|$)/.test(c))];
  } else if (p.id === "eu") {
    const a = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(body0)?.[1];
    if (a) delen = [a];
  } else if (p.id === "cpb") {
    delen = divs(body0, (c) => /(^|\s)(?:page-introduction__text|field--name-body|field--name-field-wide-body|field--name-field-body)(\s|$)/.test(c));
  } else if (p.id === "surf") {
    delen = divs(body0, (c) => /(^|\s)(?:field--name-field-teaser|field--name-field-body|field--name-body)(\s|$)/.test(c));
  } else {
    delen = divs(body0, (c) => /(^|\s)rich-text(\s|$)/.test(c));
  }
  const veilig = p.id === "cbg";
  const max = veilig ? 8000 : 3500;
  const out: string[] = [], seen = new Set<string>();
  let n = 0;
  // Een auteursrechtelijke uitzondering geldt ook als die verderop in het artikel staat.
  for (const deel of delen) if (openAuteursrecht(tekstVanHtml(deel))) return [OPEN_UITGESLOTEN];
  for (const deel of delen) {
    const d = deel.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_m, r: string) => {
      const cellen = [...r.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => tekstVanHtml(c[1])).filter(Boolean);
      return cellen.length ? "<p>" + cellen.join(" | ") + "</p>" : " ";
    });
    const blokken = [...d.matchAll(/<(p|li|h2|h3|h4|dt|dd|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => ({ tag: m[1].toLowerCase(), t: tekstVanHtml(m[2]) }));
    if (!blokken.length) {
      const t = tekstVanHtml(d);
      if (t) blokken.push({ tag: "p", t });
    }
    for (const { tag, t } of blokken) {
      if (!t) continue;
      if (/^h/.test(tag) && /^(?:Blijf op de hoogte|Zie ook|Lees ook|Lees meer|Meer informatie|Meer over dit onderwerp|Hoort bij|Relevante links|Bronnen|Downloads|Gerelateerde onderwerpen|Contactpersonen)\b/i.test(t)) {
        if (!veilig) break;
      }
      if (/^(?:Foto|Beeld|Afbeelding|Vergroot afbeelding)\b/i.test(t) || /©/.test(t)) continue;
      if (/cookie|nieuwsbrief|deel deze pagina/i.test(t) && t.length < 260) continue;
      if (/^Meer weten\?\s*Bekijk/i.test(t)) continue;
      if (seen.has(t)) continue;
      seen.add(t);
      if (n + t.length > max) {
        if (veilig) out.push(OPEN_ONVOLLEDIG);
        return out;
      }
      out.push(t);
      n += t.length + 1;
    }
  }
  return out;
}

/** Oorspronkelijke publicatiedatum en kop uit de ProRail-artikelpagina; nooit dateModified gebruiken. */
export function prorailMeta(html: string): { titel: string; datum: string } | null {
  let titel = "", datum = "";
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: any;
    try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [j];
    while (stack.length) {
      const x = stack.pop();
      if (!x || typeof x !== "object") continue;
      if (Array.isArray(x)) { stack.push(...x); continue; }
      if (x["@graph"]) stack.push(x["@graph"]);
      const typen = ([] as any[]).concat(x["@type"] || []).map(String);
      if (typen.some((t) => /^(?:NewsArticle|Article|BlogPosting|ReportageNewsArticle)$/.test(t))) {
        if (typeof x.datePublished === "string") datum = x.datePublished;
        if (typeof x.headline === "string") titel = x.headline;
        else if (typeof x.name === "string") titel = x.name;
      }
    }
    if (datum) break;
  }
  if (!datum) {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      if (/(?:property|name)\s*=\s*["']article:published_time["']/i.test(m[0])) datum = /content\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1] || "";
    }
  }
  if (!titel) titel = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] || "";
  titel = tekstVanHtml(titel);
  return titel && xmlTijd(datum) != null ? { titel, datum } : null;
}

/** Publicatietijd voor een ProRail-artikel. Een datum zonder tijd krijgt de wijzigingstijd van diezelfde dag. */
export function prorailPublicatie(datum: string, lastmod: number | null, now: number): number | null {
  const t = xmlTijd(datum);
  if (t == null) return null;
  if (datum.trim().length === 10) {
    if (lastmod != null && lastmod <= now + 15 * 60e3 && ams(lastmod).iso === datum.trim()) return Math.min(lastmod, now);
    return t <= now ? t : null;
  }
  return t <= now + 15 * 60e3 ? Math.min(t, now) : null;
}

export type OpenSom = { kop: string; ai: string; samenvatting: string; punten: string[]; aanvulling?: string[] };

export function cbgDetails(titel: string, artikel: string[]): string[] {
  const waarschuwing = /waarschuw|terugroep|teruggeroepen|recall|\blet op\b|bijwerking|risico|gevaar|tekort|uit de handel|niet gebruiken|stop (?:met|niet)|veiligheidsinformatie|nieuwe adviezen|advies(?:en)? (?:voor|bij)|dosering/i;
  if (!waarschuwing.test([titel, ...artikel].join(" "))) return [];
  // Bij een geneesmiddelwaarschuwing blijven alle waarschuwingen en adviezen letterlijk behouden.
  if (waarschuwing.test([titel, ...artikel.slice(0, 3)].join(" "))) return [...new Set(artikel.filter((a) => a !== OPEN_ONVOLLEDIG && a !== OPEN_UITGESLOTEN))];
  return artikel.flatMap((a) => a.split(/(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Þ])/)).filter((z) => waarschuwing.test(z) || /adviseert|advies|raadpleeg|huisarts|apotheker|\barts\b|patiënten/i.test(z));
}

export function openPrompt(p: OpenBron): string {
  return [
    "Schrijf alle beweringen toe aan " + p.volgens + ", bijvoorbeeld 'Volgens " + p.volgens + " ...' of '..., meldt " + p.volgens + "'. Doe dit in ai én samenvatting. Suggereer geen instemming of samenwerking.",
    "Schrijf een eigen korte samenvatting; neem geen volledige alinea's over.",
    'Als dit alleen een vacature, interne mededeling, agenda, evenement, promotie, column of droge administratieve mededeling zonder nieuwswaarde is, geef dan "nieuwswaarde": false.',
    p.id === "cbg" ? "Laat belangrijke waarschuwingen en adviezen van het CBG over geneesmiddelen niet weg: noem het geneesmiddel, het risico en wat patiënten of zorgverleners moeten doen." : "",
    p.id === "nctv" ? "Een verdachte is geen dader. Noem geen namen van verdachten." : "",
  ].filter(Boolean).join(" ");
}

function toegeschreven(t: string, p: OpenBron): boolean {
  const a = p.alias.source;
  const werkwoord = "(?:meldt|melden|meldde|zegt|zei|schrijft|schreef|verwacht|verwachtte|waarschuwt|waarschuwde|adviseert|adviseerde|concludeert|concludeerde|berekent|berekende|stelt|stelde|ziet|zag|raamt|raamde|publiceert|publiceerde|kondigt|kondigde|legt|legde|onderzoekt|onderzocht|constateert|constateerde|oordeelt|oordeelde|roept|riep|geeft|gaf|heeft|had|wil|gaat|start|opent|keurt|keurde|vindt|vond|laat|liet|werkt|deelt|deelde|informeert|informeerde|bevestigt|bevestigde|bekritiseert|betreurt|spreekt|sprak)";
  return new RegExp("(?:volgens|meldt|zegt|schrijft|waarschuwt|adviseert|aldus)\\s+(?:(?:de|het)\\s+)?(?:" + a + ")", "i").test(t)
    || new RegExp("(?:" + a + ")(?:\\s*\\([^)]*\\))?\\s+" + werkwoord + "\\b", "i").test(t)
    || new RegExp("(?:" + a + ")\\s*:", "i").test(t);
}

export function schrijfOpenToe(t: string, p: OpenBron): string {
  if (!t || toegeschreven(t, p)) return t;
  return p.volgens[0].toUpperCase() + p.volgens.slice(1) + " meldt: " + t;
}

/** Toeschrijving en CBG-details afdwingen. null = niet publiceren. */
export function pasOpenToe<T extends OpenSom>(som: T, url: string, artikel: string[], titel = ""): T | null {
  const p = openBron(url);
  if (!p) return som;
  if (!artikel.length || artikel.includes(OPEN_ONVOLLEDIG) || artikel.includes(OPEN_UITGESLOTEN)) return null;
  if (!openNieuwswaardig(titel || som.kop, artikel.join(" "), url)) return null;
  const uit = { ...som, punten: [...(som.punten || [])] };
  uit.ai = schrijfOpenToe(uit.ai, p);
  uit.samenvatting = schrijfOpenToe(uit.samenvatting, p);
  const details = p.id === "cbg" ? cbgDetails(titel, artikel) : [];
  if (details.length) uit.aanvulling = details;
  else delete uit.aanvulling;
  return uit;
}
