// Artikeltekst uit een nieuwspagina halen (zonder AI, zonder DOM): JSON-LD articleBody, anders de <p>'s
// uit <article>/<main>. Alleen alinea's met echte zinnen; cookie-, abonnee- en deelteksten eruit.
import { decode } from "./parse";

const RUIS = /notificatie|meldingen ontvangen|cookie|abonne|abonnement|log ?in|inloggen|registreer|nieuwsbrief|newsletter|subscribe|sign up|advertent|lees ook|lees meer|meer over dit onderwerp|deel dit|share this|privacy|javascript|copyright|©|alle rechten|download de app|volg ons|follow us|klik hier|click here|related|gerelateerd|tip de redactie|whatsapp|reageer|comments?\b|this article|dit artikel is|premium|plus-artikel|al abonnee|probeer gratis|advertisement|sponsored|gesponsord|affiliate|getty images|anp\s*$|foto:|beeld:/i;

const clean = (s: string) => decode(s.replace(/<(script|style|figure|figcaption|aside|nav|button|form|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function zinnig(p: string) {
  if (p.length < 60 || p.length > 2500) return false;
  if (/(\.\.\.|…)$/.test(p)) return false; // teaser van een ander artikel
  if (/^\p{Extended_Pictographic}/u.test(p)) return false; // "📧 Tip de redactie" e.d.
  if (/web application firewall|request was blocked|access denied|enable javascript/i.test(p)) return false;
  if (RUIS.test(p) && p.length < 260) return false;
  if (!/[.!?:"”’)]$/.test(p) && p.length < 160) return false; // geen zin (menu, kopje, bijschrift)
  const woorden = p.split(" ").length;
  return woorden >= 10 && (p.match(/[a-zà-ÿ]/gi)?.length || 0) / p.length > 0.6;
}

// Overlange JSON-LD-alinea's (#1604) in stukken van hele zinnen.
function inStukken(p: string): string[] {
  if (p.length <= 2500) return [p];
  const uit: string[] = [""];
  for (const z of p.split(/(?<=[^\d\s][.!?]["”’)]?)\s+(?=[\p{Lu}"“‘])/u)) {
    if (uit[uit.length - 1] && uit[uit.length - 1].length + z.length > 600) uit.push("");
    uit[uit.length - 1] += (uit[uit.length - 1] ? " " : "") + z;
  }
  return uit;
}

function ldBody(html: string, splits = false): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: any;
    try { j = JSON.parse(m[1].trim()); } catch { continue; } // kapotte ld+json van de uitgever: blok overslaan
    const stack = [j];
    while (stack.length) {
      const x = stack.pop();
      if (!x || typeof x !== "object") continue;
      if (Array.isArray(x)) { stack.push(...x); continue; }
      if (typeof x.articleBody === "string" && x.articleBody.length > 200) {
        const t = decode(x.articleBody.replace(/<[^>]+>/g, "\n"));
        out.push(...t.split(/\n\s*\n|\r?\n/).map((p) => p.replace(/\s+/g, " ").trim()).flatMap((p) => splits ? inStukken(p) : [p]).filter(zinnig));
      }
      if (x["@graph"]) stack.push(x["@graph"]);
    }
    if (out.length) break;
  }
  return out;
}

export const ART_KERN = 2400;
export const ART_MAX = 6000;

/** Hele alinea's tot ~maxLen tekens, zonder dubbele. */
export function begrensAlineas(ps: string[], maxLen: number): string[] {
  const out: string[] = [], seen = new Set<string>();
  let n = 0;
  for (const p of ps) {
    const k = p.slice(0, 80).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    if (n + p.length > maxLen && out.length) break;
    out.push(p.length > maxLen ? p.slice(0, maxLen).replace(/\s+\S*$/, "") + "…" : p);
    n += p.length;
  }
  return out;
}

// Per positie het binnenste <article> (0 = geen).
function artikelBij(body: string): (i: number) => number {
  const grenzen: [number, number][] = [], stapel: number[] = [];
  let nr = 0;
  for (const m of body.matchAll(/<(\/?)article\b[^>]*>/gi)) {
    if (m[1]) stapel.pop(); else stapel.push(++nr);
    grenzen.push([m.index!, stapel[stapel.length - 1] || 0]);
  }
  return (i) => { let id = 0; for (const [p, a] of grenzen) { if (p > i) break; id = a; } return id; };
}

/** Alinea's van het artikel (max ~maxLen tekens, hele alinea's). Leeg = niets bruikbaars.
 *  `ruim` (#1604): ook over grote gaten binnen hetzelfde <article> en overlange JSON-LD-alinea's; uit voor pagina's met een beperking. */
export function artikelTekst(html: string, maxLen = ART_MAX, ruim = true): string[] {
  let ps = ldBody(html);
  let overbrugd = false;
  if (ps.join(" ").length < 300) {
    // Zonder JSON-LD: de langste aaneengesloten reeks zinnige <p>'s (gat tussen twee alinea's < 4000 tekens HTML).
    // Zo vallen zijbalken, teasers en "lees ook"-blokken buiten de tekst.
    const body = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, (m) => " ".repeat(Math.min(m.length, 50)));
    const artikel = ruim ? artikelBij(body) : () => 0;
    let best: string[] = [], bestN = 0, cur: string[] = [], curN = 0, end = -1;
    for (const m of body.matchAll(/<p[\s>][\s\S]*?<\/p>/gi)) {
      const p = clean(m[0]);
      if (!zinnig(p)) continue;
      if (end >= 0 && m.index! - end > 4000) {
        if (artikel(m.index!) && artikel(m.index!) === artikel(end - 1)) overbrugd = true;
        else { cur = []; curN = 0; }
      }
      cur.push(p); curN += p.length; end = m.index! + m[0].length;
      if (curN > bestN) { best = [...cur]; bestN = curN; }
    }
    if (bestN > ps.join(" ").length) ps = best;
    // Alleen als er verder niets bruikbaars is, zodat bestaande uitkomsten niet verschuiven.
    if (ruim && ps.join(" ").length < 300) { const ld = ldBody(html, true); if (ld.join(" ").length > ps.join(" ").length) ps = ld; }
  }
  const begrensd = begrensAlineas(ps, maxLen);
  if (!overbrugd || maxLen <= ART_KERN || begrensd.length === ps.length) return begrensd;
  // Een lange aanloop mag het blok waarop bestaande samenvattingen rusten niet verdringen.
  const kern = artikelTekst(html, ART_KERN, false);
  if (kern.every((p) => begrensd.includes(p))) return begrensd;
  let begin = ps.indexOf(kern[0]);
  if (begin < 0 || !kern.every((p) => ps.includes(p))) return kern;
  let ruimte = maxLen - kern.reduce((n, p) => n + p.length, 0);
  while (begin > 0 && ps[begin - 1].length <= ruimte) ruimte -= ps[--begin].length;
  return begrensAlineas(ps.slice(begin), maxLen);
}

const LIJST_ITEM_RE = /^\d+\.\s+\S/;

/** Kortere genummerde lijstitems (bv. "1. Amsterdam — 900.000 inwoners") mogen ook korter zijn dan 60 tekens (#2512). */
function zinnigLijstItem(p: string): boolean {
  if (!LIJST_ITEM_RE.test(p)) return false;
  if (p.length < 8 || p.length > 2500) return false;
  if (/web application firewall|request was blocked|access denied|enable javascript/i.test(p)) return false;
  if (RUIS.test(p) && p.length < 260) return false;
  const w = p.split(" ").filter(Boolean);
  return w.length >= 2 && /[a-zà-ÿ]{2,}/i.test(p);
}

/** Schoon één markdown-blok van r.jina.ai op met behoud van genummerde lijstmarkeringen (#2512). */
function schoonJinaBlok(blok: string): string[] {
  const schoongemaakt = blok
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")            // afbeeldingen
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")           // links -> tekst
    .replace(/^\s{0,3}(#{1,6}|[*+-]|>)\s+/gm, "")        // koppen, bullets, citaten
    .replace(/^\s{0,3}(\d+\.)\s+/gm, "$1 ")               // genummerde lijsten: marker bewaren (#2512)
    .replace(/[*_`]{1,3}/g, "");
  // Als een blok meerdere genummerde regels op losse regels bevat, behoud elk rangnummer als eigen item.
  const regels = schoongemaakt.split(/\r?\n/).map((r) => r.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (regels.filter((r) => LIJST_ITEM_RE.test(r)).length >= 2) return regels;
  const geheel = regels.join(" ").trim();
  return geheel ? [geheel] : [];
}

/** Tekst uit r.jina.ai (Reader, markdown) -> alinea's, met behoud van genummerde lijsten (#2512). */
export function jinaTekst(md: string, maxLen = 2400): string[] {
  const body = md.split(/\nMarkdown Content:\n/)[1] ?? md;
  const kandidaten = body.split(/\n\s*\n/).flatMap(schoonJinaBlok);
  const heeftLijst = kandidaten.filter((p) => LIJST_ITEM_RE.test(p)).length >= 2;
  const ps = kandidaten.filter((p) => zinnig(p) || (heeftLijst && zinnigLijstItem(p)));
  const out: string[] = [], seen = new Set<string>();
  let n = 0;
  let lijstAfgekapt = false;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const k = p.slice(0, 80).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    if (n + p.length > maxLen && out.length) {
      if (heeftLijst && ps.slice(i).some((x) => LIJST_ITEM_RE.test(x))) lijstAfgekapt = true;
      break;
    }
    out.push(p); n += p.length;
  }
  if (lijstAfgekapt) out.push("[lijst ingekort: niet alle rangnummers in brontekst]");
  return out;
}

/** Kort alinea's netjes af op alineagrens voor de AI-prompt; markeert afgekapte genummerde lijsten expliciet (#2512). */
export function kortBronTekstAf(alineas: string[], maxLen = 1500): string {
  if (!alineas.length) return "";
  const marker = "[lijst ingekort: niet alle rangnummers in brontekst]";
  const heeftLijst = alineas.some((p) => LIJST_ITEM_RE.test(p));
  const grens = heeftLijst ? Math.max(0, maxLen - marker.length - 1) : maxLen;
  const uit: string[] = [];
  let n = 0;
  let afgekapt = false;
  for (let i = 0; i < alineas.length; i++) {
    const p = alineas[i];
    if (p === marker) { afgekapt = true; continue; }
    const sep = uit.length ? (LIJST_ITEM_RE.test(p) ? "\n" : " ") : "";
    if (n + sep.length + p.length > grens) {
      if (!uit.length && grens > 0) {
        uit.push(p.slice(0, grens).replace(/\s+\S*$/, "").trim() || p.slice(0, grens));
        if (heeftLijst && alineas.slice(i + 1).some((x) => LIJST_ITEM_RE.test(x))) afgekapt = true;
      } else if (heeftLijst && alineas.slice(i).some((x) => LIJST_ITEM_RE.test(x))) {
        afgekapt = true;
      }
      break;
    }
    uit.push(sep + p);
    n += sep.length + p.length;
  }
  const tekst = uit.join("");
  if (afgekapt) return `${tekst}\n${marker}`;
  return tekst.length <= maxLen ? tekst : tekst.slice(0, maxLen).replace(/\s+\S*$/, "");
}
