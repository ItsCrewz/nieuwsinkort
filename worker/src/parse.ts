// Deze parser draait ook direct in Node (scripts/add-beelden.mts); daarom geen imports zonder extensie.
// Zelfde domeinen als src/primaire-bronnen.ts.
const PRIMAIR_DOMEIN = /^https?:\/\/(?:[^/?#]*\.)?(?:haarlem\.nl|rijksoverheid\.nl|cbs\.nl|knmi\.nl|om\.nl|nvwa\.nl|igj\.nl|ilent\.nl|tweedekamer\.nl|afm\.nl|autoriteitpersoonsgegevens\.nl|rechtspraak\.nl)(?::\d+)?(?:[/?#]|$)/i;
const primairVan = (u: string): boolean => PRIMAIR_DOMEIN.test(u || "");
const alleenTekst = (u: string): boolean => primairVan(u);
export const oudeInstagramFeed = (url: string) => /kg\.meowing\.de|kittygram/i.test(url);

// Kleine, regex-gebaseerde feed-parser (geen DOMParser in Workers). RSS 2.0, Atom, SRU, Google-news-sitemaps, een paar JSON-API's.
export type Entry = { t: string; l: string; d: number | null; s: string; img?: string; volledig?: string[]; feedTekst?: string; feedId?: string; ingetrokken?: true };

// #1615: per fractie hooguit zoveel stukken, voor elke partij gelijk.
const TK_PER_PARTIJ = 4;
// De open data schrijft sommige fracties op twee manieren; één naam, dus één maximum en één label.
const TK_FRACTIE: Record<string, string> = { Keijzer: "Groep Keijzer", Markuszower: "Groep Markuszower" };
/** Kamerstukken (moties, vragen, initiatieven): de eerste ondertekenaar of indiener bepaalt de partij. */
function parseKamerstukken(docs: any[]): Entry[] {
  const out: Entry[] = [], aantal = new Map<string, number>();
  for (const d of docs) {
    if (!d || typeof d !== "object" || d.Verwijderd || !/^(?:Motie|Schriftelijke vragen|Initiatiefnota|Voorstel van wet \(initiatiefvoorstel\))$/.test(d.Soort)) continue;
    const a = (Array.isArray(d.DocumentActor) ? d.DocumentActor : []).find((x: any) => x && /^(?:Eerste ondertekenaar|Eerste indiener|Indiener)$/.test(x.Relatie) && x.ActorFractie);
    const onderwerp = typeof d.Onderwerp === "string" ? d.Onderwerp.replace(/\s+/g, " ").trim() : "";
    if (!a || !onderwerp || !/^\w+$/.test(d.DocumentNummer) || !/^[0-9a-f-]{36}$/i.test(d.Id)) continue;
    const ruw = String(a.ActorFractie).trim(), fractie = TK_FRACTIE[ruw] || ruw;
    const n = aantal.get(fractie) || 0;
    if (n >= TK_PER_PARTIJ) continue;
    aantal.set(fractie, n + 1);
    // Datum is middernacht; een wijziging op dezelfde dag geeft een bruikbaarder tijdstip.
    const zelfdeDag = typeof d.GewijzigdOp === "string" && typeof d.Datum === "string" && d.GewijzigdOp.slice(0, 10) === d.Datum.slice(0, 10);
    const s = `${d.Soort} van ${a.ActorNaam} (${fractie}), eerste ondertekenaar: ${onderwerp}.` + (d.Titel ? ` Debat: ${d.Titel}.` : "");
    const document = `&doc=${d.Id}` + (/wordprocessingml/.test(d.ContentType || "") ? "" : "&xml=1");
    const l = `https://www.tweedekamer.nl/kamerstukken/detail?id=${d.DocumentNummer}&did=${d.DocumentNummer}&partij=${encodeURIComponent(fractie)}${document}`;
    out.push({ t: onderwerp.slice(0, 200), l, d: date(zelfdeDag ? d.GewijzigdOp : d.Datum), s: s.slice(0, 600), volledig: [s] });
  }
  return out;
}

const RECHT_WEL = /gevangenisstraf|celstraf|\btbs\b|veroordeel|vrijgesproken|vrijspraak|kort geding|de Staat\b|doodslag|\bmoord|fraude|oplichting|milieu|stikstof|staking|privacy|discriminatie/i;
const RECHT_NIET = /\bBNT\b|\bPKV\b|inreisverbod|terugkeerbesluit|vreemdelingenbewaring|asiel|huisverbod|echtscheiding|alimentatie|ondertoezicht|uithuisplaats|curatele|minderjarig|gezag over|omgangsregeling|WSNP|schuldsanering|faillissement|belasting|\bWOZ\b|arbeidsovereenkomst/i;
/** Alleen recente uitspraken met een inhoudsindicatie en nieuwswaarde; hooguit vijf. */
function kiesUitspraken(entries: Entry[], uitgesloten?: string[]): Entry[] {
  return entries.flatMap((e) => {
    const m = /^ECLI:[^,]+,\s*([^,]+),\s*(\d{2})-(\d{2})-(\d{4})/.exec(e.t);
    if (!m || !e.d || e.s.length < 120 || !RECHT_WEL.test(e.s) || RECHT_NIET.test(e.s)
      || e.d - Date.parse(`${m[4]}-${m[3]}-${m[2]}`) > 45 * 864e5) {
      if (e.l) uitgesloten?.push(e.l);
      return [];
    }
    const zin = e.s.match(/^.{30,160}?[.!?](?=\s|$)/)?.[0] || e.s.slice(0, 160).replace(/\s+\S*$/, "");
    return [{ ...e, t: `${m[1]}: ${zin}` }];
  }).slice(0, 5);
}
// Bij de nieuwe bronnen geen Woo-besluiten, columns, blogs of toespraken.
const geenBericht = (feed: string, t: string, l: string) => /afm\.nl|autoriteitpersoonsgegevens\.nl|tweedekamer\.nl/.test(feed) &&
  (/\/woo-besluiten\/|\/art-(?:column|blog|speech)|\/blog-/i.test(l) || /^(?:FD-column|Column|Blog|Speech|Toespraak)\b/i.test(t));

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", euro: "€", eacute: "é", euml: "ë", iuml: "ï", ouml: "ö", uuml: "ü", aacute: "á", egrave: "è" };
export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const cdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
export const stripHtml = (s: string): string =>
  /&lt;\/?[a-z]/i.test(s) ? stripHtml(decode(cdata(s))) : decode(cdata(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
// Alleen http(s), relatieve links worden absoluut: een feed mag geen javascript:-href aanleveren
export const absUrl = (l: string, base: string): string => { try { if (!l.trim()) return ""; const u = new URL(l.trim(), base); return /^https?:$/.test(u.protocol) ? u.toString() : ""; } catch { return ""; /* ongeldige link: leeg */ } };
function tag(block: string, names: string[]): string {
  for (const n of names) {
    const re = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i");
    const m = re.exec(block);
    if (m) return cdata(m[1]).trim();
  }
  return "";
}
function date(v: unknown): number | null {
  if (typeof v !== "string" || !v) return null; // JSON-veld van verkeerd type: alleen dit record zonder datum
  let s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T12:00:00+01:00"; // alleen een datum: midden op de dag
  const t = Date.parse(s.replace(/\s(CET|CEST)$/, (_m, z) => (z === "CEST" ? " +0200" : " +0100")));
  return Number.isFinite(t) ? t : null;
}
// Instagram-shortcode -> echte posttijd (Kittygram's <updated> is de ophaaltijd)
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function igTime(link: string): number | null {
  const m = /\/p\/([A-Za-z0-9_-]{6,14})(?:[/?#]|$)/.exec(link);
  if (!m) return null;
  let n = 0n;
  for (const c of m[1]) n = n * 64n + BigInt(B64.indexOf(c));
  const t = Number(n >> 23n) + 1314220021721;
  return t > 1.3e12 && t < Date.now() + 864e5 ? t : null;
}

// Google-news-sitemap (<urlset>): titel en tijd uit <news:...>, anders <lastmod>, beeld uit <image:loc>; `pad` houdt alleen links met dat padstuk over (ook voor RSS/Atom in parseFeed)
function parseSitemap(body: string, url: string, pad?: string): Entry[] {
  const out: Entry[] = [];
  for (const b of body.match(/<url(?:\s[^>]*)?>[\s\S]*?<\/url>/gi) || []) {
    const l = absUrl(decode(tag(b, ["loc"])), url);
    const t = stripHtml(tag(b, ["news:title"]));
    if (!l || !t || (pad && !new URL(l).pathname.includes(pad))) continue;
    // <image:image><image:loc>: eerste afbeelding van de URL (o.a. Alarmeringen Kennemerland); goedBeeld keurt later af wat niet deugt
    const im = absUrl(decode(tag(b, ["image:loc"])), url);
    out.push({ t, l, d: date(tag(b, ["news:publication_date", "lastmod"])), s: stripHtml(tag(b, ["news:keywords"])).slice(0, 600), ...(im ? { img: im } : {}) });
  }
  return out;
}

// Met `pad` gezet: alleen een geldige link waarvan het pathname `pad` bevat
function padOk(l: string, pad: string): boolean {
  try { return new URL(l).pathname.includes(pad); } catch { return false; /* geen geldige link: telt niet mee */ }
}

// Atom: eerste HTML-artikellink (rel ontbreekt of bevat alternate), ongeacht attribuutvolgorde; self/hub/enclosure/related/via nooit.
// `ps`: Atom-prefixen die binnen de entry gelden (<atom:link>).
function atomLink(b: string, base: string, ps: string[] = []): string {
  for (const m of b.matchAll(new RegExp(`<${ps.length ? `(?:${ps.join("|")}:)?` : ""}link\\b[^>]*>`, "gi"))) {
    // attributen één voor één lezen: een geciteerde waarde wordt in één keer verwerkt en telt nooit als naam
    const at: Record<string, string> = {};
    for (const x of m[0].matchAll(/([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const n = x[1].toLowerCase();
      if (!(n in at)) at[n] = x[2] ?? x[3];
    }
    const h = (at.href || "").trim();
    if (!h) continue;
    if (at.rel !== undefined && !/(?:^|\s)alternate(?:\s|$)/i.test(at.rel)) continue;
    if (at.type && !/html/i.test(at.type)) continue;
    const u = decode(h);
    if (absUrl(u, base)) return u; // ongeldige kandidaat (bijv. javascript:) slaat over, een geldige volgende wint
  }
  return "";
}

// RSS-terugval: tekst van <link>, maar niet van een link met rel zonder alternate (self/hub/enclosure)
// Alleen voor nieuwe AI-samenvattingen; de bestaande s blijft ongewijzigd (#1604).
export function schoneFeedTekst(ruw: string): string {
  let s = cdata(ruw);
  // Voorkom veel werk aan uitzonderlijk lange feeditems.
  let afgekapt = false;
  if (s.length > 20000) { s = s.slice(0, 20000); afgekapt = true; }
  for (let i = 0; i < 2 && /&(?:lt|#0*60|#x0*3c);\/?(?:[a-z]|!)/i.test(s); i++) s = decode(s);
  s = s
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(?:[\w-]+:)?(script|style|figure|figcaption|aside|nav|iframe|noscript|svg|button|form)\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?\1\s*>/gi, " ")
    .replace(/<\/?(?:a|abbr|b|strong|em|i|span|u|small|sup|sub|mark|code|q|cite)(?:\s[^>]*)?>/gi, "")
    .replace(/<\/?(?:[\w-]+:)?(?:p|div|li|ul|ol|h[1-6]|br|blockquote|section|article|tr|table)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, " ");
  s = decode(s);
  if (/&(?:amp|lt|gt|quot|apos|nbsp|hellip|ndash|mdash|rsquo|lsquo|rdquo|ldquo|euro|#\d+|#x[0-9a-f]+);/i.test(s)) s = decode(s);
  const regels = s.split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)
    .filter((x) => !/^(?:Het bericht\b.*\bverscheen eerst op\b.*|The post\b.*\bappeared first on\b.*)$/i.test(x))
    .filter((x) => !/^(?:Lees ook|Lees meer|Read more|Read also|Bekijk ook|Zie ook)\s*:/i.test(x))
    .filter((x) => !/^(?:Read the full story (?:at|on)|Continue reading(?: at| on)?|Lees (?:dit|het hele) (?:artikel|verhaal) (?:op|verder))\b.{0,80}$/i.test(x));
  if (afgekapt) regels.pop();
  return regels.join("\n");
}

function extraFeedTekst(b: string, pn: (n: string[]) => string[], s: string): string {
  let best = "";
  for (const names of [pn(["description"]), pn(["summary"]), ["content:encoded"], pn(["content"])]) {
    const raw = tag(b, names);
    if (!raw) continue;
    const t = schoneFeedTekst(raw);
    if (t.length > best.length) best = t;
  }
  // Bewaar iets meer dan de AI-invoer, zodat inkorten nog een volgende voorwaarde kan zien.
  if (best.length <= s.length + 20) return "";
  if (best.length <= 3000) return best;
  return best.slice(0, 3000).replace(/\s+\S*$/, "");
}

function linkTekst(b: string, names: string[]): string {
  for (const n of names) {
    const m = new RegExp(`<${n}(\\s[^>]*)?>`, "i").exec(b);
    if (!m) continue;
    const rel = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1] || "");
    if (rel && !/(?:^|\s)alternate(?:\s|$)/i.test(rel[1] ?? rel[2])) continue;
    const t = tag(b, [n]);
    if (t) return t;
  }
  return "";
}

const ATOM_NS = "http://www.w3.org/2005/Atom";
// Loopt de tags langs met een scope per element (xmlns:p geldt voor het element en zijn nakomelingen, een herdefinitie wint)
// en geeft elk <p:entry> waarvan p op dat punt naar Atom wijst, met alle Atom-prefixen die binnen die entry gelden (punten ge-escaped).
function atomPrefixBlokken(body: string): { i: number; b: string; ps: string[] }[] {
  const out: { i: number; b: string; ps: string[] }[] = [];
  const stack: { n: string; ns: Map<string, string> }[] = [];
  let cur: { i: number; diepte: number; n: string; ps: Set<string> } | null = null;
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  for (const m of body.matchAll(re)) {
    if (!m[2]) continue;
    const naam = m[2];
    if (m[1]) { // sluittag
      let k = stack.length - 1;
      while (k >= 0 && stack[k].n !== naam) k--;
      if (k < 0) continue;
      stack.length = k;
      if (cur && cur.n === naam && stack.length === cur.diepte) {
        out.push({ i: cur.i, b: body.slice(cur.i, (m.index ?? 0) + m[0].length), ps: [...cur.ps].map((x) => x.replace(/\./g, "\\.")) });
        cur = null;
      }
      continue;
    }
    const ns = new Map(stack.length ? stack[stack.length - 1].ns : []);
    for (const x of m[3].matchAll(/\sxmlns:([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) ns.set(x[1], x[2] ?? x[3]);
    const zelf = m[3].endsWith("/");
    const c = naam.indexOf(":");
    const p = c > 0 ? naam.slice(0, c) : "";
    if (cur) for (const [k, v] of ns) if (v === ATOM_NS) cur.ps.add(k);
    if (!cur && p && naam.slice(c + 1) === "entry" && ns.get(p) === ATOM_NS) {
      const ps = new Set<string>([...ns].filter(([, v]) => v === ATOM_NS).map(([k]) => k));
      if (zelf) out.push({ i: m.index ?? 0, b: m[0], ps: [...ps].map((x) => x.replace(/\./g, "\\.")) });
      else cur = { i: m.index ?? 0, diepte: stack.length, n: naam, ps };
    }
    if (!zelf) stack.push({ n: naam, ns });
  }
  return out;
}

// Attributen van één tag, ongeacht volgorde en aanhalingstekens.
function attrs(tagTxt: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const m of tagTxt.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
  return o;
}

// Beeld uit media:thumbnail/media:content (niet video/audio) of enclosure (MIME-type, of extensie zonder type).
// Elke kandidaat wordt eerst via absUrl gecontroleerd: een onveilige eerste mag een geldige volgende niet blokkeren.
function beeldUrl(b: string, base: string): string | undefined {
  const mt = /<media:(?:thumbnail|content)\b[^>]*>/gi;
  for (const m of b.matchAll(mt)) {
    const a = attrs(m[0]);
    const ty = (a.type || "").toLowerCase();
    if (!a.url || /^(?:video|audio)\//.test(ty) || /^(?:video|audio)$/i.test(a.medium || "")) continue;
    const u = absUrl(decode(a.url), base);
    if (u) return u;
  }
  for (const m of b.matchAll(/<enclosure\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (!a.url) continue;
    const ty = (a.type || "").split(";")[0].trim().toLowerCase();
    if (ty ? /^image\/(?:jpe?g|png|webp)$/.test(ty) : /\.(?:jpe?g|png|webp)/i.test(a.url)) {
      const u = absUrl(decode(a.url), base);
      if (u) return u;
    }
  }
}

export function parseFeed(body: string, url: string, pad?: string, uitgesloten?: string[]): Entry[] {
  const head = body.slice(0, 400).trim();
  if (head[0] === "{" || head[0] === "[") { const r = parseJson(body, url, pad); return pad ? r.filter((e) => padOk(e.l, pad)) : r; }
  const out: Entry[] = [];
  if (/searchRetrieveResponse/.test(head + body.slice(0, 2000))) {
    // openingstag met of zonder attributen; <sru:recordData>/<sru:recordPosition> horen er niet bij
    // CDATA en commentaar overslaan: een recordtag in tekst begint nooit een record
    const ops = [...body.matchAll(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<sru:record(?=[\s>/])(?:"[^"]*"|'[^']*'|[^>"'])*>/g)].filter((m) => m[0].startsWith("<sru:"));
    for (const [n, m] of ops.entries()) {
      const r = body.slice((m.index ?? 0) + m[0].length, ops[n + 1]?.index ?? body.length);
      const t = stripHtml(tag(r, ["dcterms:title"]));
      const l = absUrl(decode(/resourceIdentifier="([^"]+)"/.exec(r)?.[1] || ""), url);
      const d = date(tag(r, ["dcterms:available", "dcterms:modified", "dcterms:date"]));
      const typ = tag(r, ["dcterms:type"]);
      if (t) out.push({ t, l, d, s: `${typ}: ${stripHtml(tag(r, ["dcterms:abstract"]))}`.slice(0, 400) });
    }
    return out;
  }
  if (/<urlset[\s>]/i.test(body.slice(0, 2000))) return parseSitemap(body, url, pad);
  const kg = oudeInstagramFeed(url);
  // Platte <item>/<entry> via regex; Atom met prefix (<atom:entry>) via atomPrefixBlokken (namespace per element)
  const blokken: { i: number; b: string; ps: string[] }[] = atomPrefixBlokken(body);
  for (const bm of body.matchAll(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi)) blokken.push({ i: bm.index ?? 0, b: bm[0], ps: [] });
  // Atom Tombstones (RFC 6721) verwijzen naar het Atom-ID, soms tevens de artikel-URL.
  const tombstoneNs = "http://purl.org/atompub/tombstones/1.0";
  if (body.includes(tombstoneNs)) {
    const xml = body.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, "");
    const feedAttrs = attrs(/<(?:[\w.-]+:)?feed\b[^>]*>/.exec(xml)?.[0] || "");
    for (const m of xml.matchAll(/<(?:([\w.-]+):)?deleted-entry\b[^>]*>/g)) {
      const ns = m[1] ? `xmlns:${m[1].toLowerCase()}` : "xmlns";
      const a = attrs(m[0]);
      if ((a[ns] || feedAttrs[ns]) !== tombstoneNs || !a.ref) continue;
      const ref = decode(a.ref);
      const l = /^https?:\/\//i.test(ref) ? absUrl(ref, url) : "";
      if (!pad || !l || padOk(l, pad)) out.push({ t: "", l, d: null, s: "", feedId: ref, ingetrokken: true });
    }
  }
  blokken.sort((x, y) => x.i - y.i);
  for (const { b, ps } of blokken) {
    const pn = (n: string[]) => (ps.length ? n.flatMap((x) => [...ps.map((p) => `${p}:${x}`), x]) : n); // prefixed eerst, daarna ongeprefixt
    const t = stripHtml(tag(b, pn(["title"])));
    let l = "";
    l = atomLink(b, url, ps);
    if (!l) l = decode(linkTekst(b, pn(["link"])));
    // GUID alleen als bestemming bij permalink (standaard of isPermaLink="true"); "false" is slechts een identificatie
    if (!l) { const g = tag(b, ["guid"]), ga = /<guid\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(b)?.[1] ?? ""; let np = ""; for (const x of ga.matchAll(/([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (x[1].toLowerCase() === "ispermalink") { np = (x[2] ?? x[3]).trim().toLowerCase(); break; } if (/^https?:/.test(g) && np !== "false") l = decode(g); }
    l = absUrl(l, url);
    if (pad && l && !padOk(l, pad)) continue;
    let d = date(tag(b, [...pn(["pubDate", "published"]), "dc:date", ...pn(["updated"]), "a10:updated"]));
    if (kg) d = igTime(l); // Kittygram: geen echte datum in de feed
    const raw = tag(b, [...pn(["description"]), "media:description", ...pn(["summary"]), "content:encoded", ...pn(["content"])]);
    const feedId = decode(tag(b, pn(["id", "guid"])));
    if (/^(?:ingetrokken|verwijderd|withdrawn|retracted|deleted)$/i.test(tag(b, pn(["status"])))
      || /^(?:\[(?:ingetrokken|verwijderd)\]|dit (?:bericht|artikel) is (?:ingetrokken|verwijderd)\b)/i.test(t)) {
      if (l || feedId) out.push({ t, l, d, s: "", ...(feedId ? { feedId } : {}), ingetrokken: true });
      continue;
    }
    if (pad && !l) continue;
    const tekstbron = alleenTekst(url) || alleenTekst(l);
    const im = tekstbron ? undefined : beeldUrl(b, url);
    if (primairVan(url)) {
      const encoded = tag(b, ["content:encoded"]);
      const desc = stripHtml(raw);
      const volledig = encoded ? cdata(encoded).split(/<\/(?:p|li|h[1-6]|div)>|<br\s*\/?>/i).map((x) => stripHtml(x)).filter(Boolean) : [];
      if (geenBericht(url, t, l)) { if (l) uitgesloten?.push(l); continue; }
      if (t || l) out.push({ t, l, d, s: desc.slice(0, 600), ...(feedId ? { feedId } : {}), ...(volledig.length ? { volledig } : {}) });
      continue;
    }
    if (t || l) {
      const s = stripHtml(raw).slice(0, 600);
      const feedTekst = tekstbron || kg ? "" : extraFeedTekst(b, pn, s);
      out.push({ t, l, d, s, ...(feedId ? { feedId } : {}), ...(im ? { img: im } : {}), ...(feedTekst ? { feedTekst } : {}) });
    }
  }
  return /^https:\/\/data\.rechtspraak\.nl\//.test(url) ? [...kiesUitspraken(out.filter((e) => !e.ingetrokken), uitgesloten), ...out.filter((e) => e.ingetrokken)] : out;
}

function parseJson(body: string, url: string, pad?: string): Entry[] {
  let j: any;
  try { j = JSON.parse(body); } catch { throw new Error("geen geldige JSON"); }
  if (/^https:\/\/gegevensmagazijn\.tweedekamer\.nl\//.test(url) && Array.isArray(j?.value)) return parseKamerstukken(j.value);
  // Onbruikbare records (null, getal, tekst, array) overslaan zodat geldige berichten blijven
  const rec = (a: any[]): any[] => a.filter((x) => x && typeof x === "object" && !Array.isArray(x));
  if (Array.isArray(j?.vulnerabilities)) // CISA KEV
    return rec(j.vulnerabilities).filter((v: any) => !pad || (typeof v.cveID === "string" && v.cveID.trim())).map((v: any) => ({ t: `${v.cveID}: ${v.vulnerabilityName}`, l: `https://nvd.nist.gov/vuln/detail/${v.cveID}`, d: date(v.dateAdded), s: v.shortDescription || "" }));
  if (Array.isArray(j?.hits?.hits)) { // Open Raadsinformatie
    const out: Entry[] = [];
    for (const h of j.hits.hits) {
      if (!h || typeof h !== "object" || typeof h._id !== "string" || !h._id.trim() || !h._source || typeof h._source !== "object" || Array.isArray(h._source)) continue;
      const s = h._source;
      const datum = [s.start_date, s.last_discussed_at, s.date_modified].find((d) => typeof d === "string" && d);
      out.push({ t: typeof s.name === "string" ? s.name : "", l: `https://id.openraadsinformatie.nl/${h._id}`, d: date(datum || ""), s: "" });
    }
    return out;
  }
  if (Array.isArray(j)) return rec(j).map((a: any) => ({ t: a.title || a.Title || "", l: absUrl(String(a.url || a.link || ""), url), d: date(a.date || a.published || a.created || ""), s: a.description || "" }));
  return [];
}
