// Filters voor het nieuws (en tijd voor de filmpjes). Eén klein onderblad, alles onthouden in localStorage.
// Tijd staat standaard op "Automatisch": "Sinds je laatste bezoek" als er sindsdien genoeg nieuw is, anders "Vandaag".
import { useCallback, useEffect, useState } from "react";
import type { Cat, Item, Video } from "./types";
import { ams, amsTijdstip, midnight } from "./tijd";
import { publicatieTijd } from "./vandaag";
import { BUITEN_WOORD, heeftNlAnker } from "./regio-woorden";
import { Icon } from "./icons";
import { bronSleutel } from "./uitgever";

export type Tijd = "auto" | "sinds" | "vandaag" | "1u" | "3u" | "alles";
export type Regio = "haarlem" | "nl" | "wereld";
export type Filters = { tijd: Tijd; cats: Cat[]; video: boolean; samen: boolean; regio: Regio[]; sort: "nieuw" | "oud" | "bronnen"; sortGekozen: boolean }; // sortGekozen: expliciete keuze (ook "Nieuwste eerst"); anders sorteert Home op belang
const KEY = "nieuwsinkort-filters";
const BEZOEK = "nieuwsinkort-laatste-bezoek";
const BEZOEK_SESSIE = "nieuwsinkort-bezoek-ref";
const BEZOEK_INTERVAL = 60_000; // hartslag voor een lang zichtbaar tabblad
const GENOEG = 5; // zoveel nieuwe berichten sinds je laatste bezoek = automatisch "Sinds je laatste bezoek"
export const STANDAARD: Filters = { tijd: "auto", cats: [], video: false, samen: false, regio: [], sort: "nieuw", sortGekozen: false };

export const TIJD_LABEL: Record<Exclude<Tijd, "auto">, string> = { sinds: "Sinds je laatste bezoek", vandaag: "Vandaag", "1u": "Laatste uur", "3u": "Laatste 3 uur", alles: "Alles" };
export const REGIO_LABEL: Record<Regio, string> = { haarlem: "Haarlem", nl: "Nederland", wereld: "Wereld" };
export const CAT_OPT: { id: Cat; label: string }[] = [
  { id: "nl", label: "Nederland" },
  { id: "buitenland", label: "Buitenland" },
  { id: "politiek", label: "Politiek" },
  { id: "voetbal", label: "Voetbal" },
  { id: "f1", label: "Formule 1" },
  { id: "auto", label: "Auto" },
  { id: "sport", label: "Sport" },
  { id: "tech", label: "Tech & AI" },
  { id: "haarlem", label: "Haarlem" },
  { id: "showbizz", label: "Showbizz" },
];

const TIJD_OPT: Tijd[] = ["auto", "sinds", "vandaag", "1u", "3u", "alles"];
const SORTEN: Filters["sort"][] = ["nieuw", "oud", "bronnen"];
const REGIOS: Regio[] = ["haarlem", "nl", "wereld"];
const lijst = <T extends string>(v: unknown, ok: readonly T[]): T[] => (Array.isArray(v) ? ok.filter((x) => v.includes(x)) : []);

/** Opgeslagen JSON → geldige Filters: onbekende waarden vallen terug op de standaard, geldige keuzes blijven. */
export function schoonFilters(j: unknown): Filters {
  if (!j || typeof j !== "object" || Array.isArray(j)) return STANDAARD;
  const o = j as Record<string, unknown>;
  return {
    tijd: TIJD_OPT.find((x) => x === o.tijd) ?? STANDAARD.tijd,
    cats: lijst(o.cats, CAT_OPT.map((c) => c.id)),
    video: o.video === true,
    samen: o.samen === true,
    regio: lijst(o.regio, REGIOS),
    sort: SORTEN.find((x) => x === o.sort) ?? STANDAARD.sort,
    sortGekozen: o.sortGekozen === true,
  };
}

function lees(): Filters {
  try {
    return schoonFilters(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return STANDAARD; // privémodus of kapotte JSON
  }
}

/** Neem filterwijzigingen uit andere tabbladen over (storage-event; `key === null` = opslag leeggemaakt). Schrijft nooit terug. */
export function volgOpslag(zet: (f: Filters) => void): () => void {
  const onStorage = (e: Event) => {
    const key = (e as StorageEvent).key;
    if (key !== null && key !== KEY) return;
    zet(lees());
  };
  try {
    window.addEventListener("storage", onStorage);
  } catch {
    return () => {};
  }
  return () => {
    try { window.removeEventListener("storage", onStorage); } catch { /* negeer */ }
  };
}

/** Houd de referentie ook zonder sessieopslag vast zolang het document open is. */
export function maakVorigBezoek() {
  let vast: number | undefined;
  return () => {
    if (vast !== undefined) return vast;
    try {
      const ref = sessionStorage.getItem(BEZOEK_SESSIE);
      if (ref !== null && Number.isFinite(Number(ref)) && Number(ref) >= 0 && ref.trim() !== "") return vast = Number(ref) <= Date.now() ? Number(ref) : 0;
    } catch { /* sessieopslag niet beschikbaar */ }
    let prev = 0;
    try {
      const waarde = Number(localStorage.getItem(BEZOEK));
      if (Number.isFinite(waarde) && waarde > 0 && waarde <= Date.now()) prev = waarde;
    } catch { /* lokale opslag niet beschikbaar */ }
    vast = prev;
    try { sessionStorage.setItem(BEZOEK_SESSIE, String(prev)); } catch { /* geheugenfallback */ }
    return vast;
  };
}
const vorigBezoek = maakVorigBezoek();
function bewaarBezoek() {
  try {
    localStorage.setItem(BEZOEK, String(Date.now()));
  } catch {
    /* negeer */
  }
}

export function useFilters() {
  const [f, setF] = useState<Filters>(lees);
  const [vorig] = useState(vorigBezoek);
  useEffect(() => {
    bewaarBezoek();
    // Alleen echt weggaan telt als afgerond bezoek; even naar een ander tabblad (visibilitychange) mag de referentie van een gelijktijdige tab niet verschuiven (#1246). Sluit je een tab die verborgen stond, dan is het sluitmoment geen moment waarop nieuws bekeken werd: dan niets schrijven.
    const onWeg = () => document.visibilityState === "visible" && bewaarBezoek();
    try { window.addEventListener("pagehide", onWeg); } catch { /* geen window */ }
    // Lang open tabblad: houd de bezoektijd vers (alleen opslag; `vorig` is een vaste sessiereferentie en verschuift niet).
    const timer = setInterval(() => document.visibilityState === "visible" && bewaarBezoek(), BEZOEK_INTERVAL);
    const stopOpslag = volgOpslag(setF);
    // Een wijziging tussen de eerste render en deze registratie levert geen event op: lees opnieuw (zelfde referentie bij gelijke inhoud, nooit terugschrijven).
    setF((o) => {
      const n = lees();
      return JSON.stringify(o) === JSON.stringify(n) ? o : n;
    });
    return () => {
      stopOpslag();
      try { window.removeEventListener("pagehide", onWeg); } catch { /* geen window */ }
      clearInterval(timer);
    };
  }, []);
  const set = useCallback((p: Partial<Filters>) => {
    setF((o) => {
      const n = { ...o, ...p };
      try {
        localStorage.setItem(KEY, JSON.stringify(n));
      } catch {
        /* negeer */
      }
      return n;
    });
  }, []);
  const reset = useCallback(() => set(STANDAARD), [set]);
  return { f, set, reset, vorig };
}

// ------------------------------------------------------------- tijd
// Terugval voor data met alleen "HH:MM" (Amsterdam); gegenereerd bepaalt de referentiedag.
// Tot 20 minuten vooruit blijft op die dag, zodat de toekomstmarge van de Worker past.
let laatsteGen: number;
const kloktijden = new Map<number, number | null>();
export function tijdstip(hhmm: string | undefined, gen: number): number | null {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(hhmm || "");
  if (!m || +m[1] > 23 || +m[2] > 59) return null; // onmogelijke kloktijd = onbekend
  const t = +m[1] * 60 + +m[2];
  // Tabs en artikelterugkeer gebruiken dezelfde kloktijden. De exacte generatietijd telt op wisseldagen.
  if (laatsteGen !== gen) { kloktijden.clear(); laatsteGen = gen; }
  const bekend = kloktijden.get(t);
  if (bekend !== undefined) return bekend;
  const g = ams(gen);
  // Kies bij een dubbele kloktijd de dichtstbijzijnde binnen de toekomstmarge.
  let vandaag = amsTijdstip(gen, +m[1], +m[2], gen);
  if (t > g.h * 60 + g.min + 20 && vandaag === null) {
    vandaag = amsTijdstip(midnight(gen) - 1, +m[1], +m[2], gen);
  }
  kloktijden.set(t, vandaag);
  return vandaag;
}
function vanafVoor(t: Exclude<Tijd, "auto">, vorig: number): number {
  const now = Date.now();
  if (t === "1u") return now - 3600e3;
  if (t === "3u") return now - 3 * 3600e3;
  if (t === "sinds") return vorig || 0;
  if (t === "vandaag") return midnight(now);
  return -Infinity;
}
const genVan = (gen?: string) => Date.parse(gen || "") || Date.now();

// ------------------------------------------------------------- regio / video / samengevoegd
const BUITEN_SITE = /techcrunch|the verge|ars technica|wired|mit technology|hacker news|engadget|bleeping|reuters|bbc|guardian/i;
const BUITEN_URL = /\/(buitenland|world|wereld|internationaal|international)\//i;
// Plaatsnaam moet aan het begin van een woord staan; "Haarlemmerolie" is geen Haarlem (Haarlemmermeer wel, zoals eerder).
const HAARLEM = /(?<!\p{L})(?:haarlem(?!mer(?!meer|s?(?!\p{L})))|bloemendaal|heemstede|zandvoort|velsen|ijmuiden|kennemerland|spaarndam|schalkwijk)/iu;
export function regioVan(it: Item): Regio {
  const tekst = `${it.kop} ${it.ai || ""} ${it.samenvatting || ""}`;
  if (it.cat === "haarlem" || HAARLEM.test(tekst)) return "haarlem";
  if (it.cat === "buitenland") return "wereld";
  const b = it.bronnen || [];
  if (b.some((x) => BUITEN_SITE.test(x.site) || BUITEN_URL.test(x.href))) return "wereld";
  // Een landnaam alleen telt niet als kop of ai een Nederlands anker heeft (zelfde afweging als isBuitenland).
  const kopAi = `${it.kop} ${it.ai || ""}`;
  if (!heeftNlAnker(kopAi) && BUITEN_WOORD.test(kopAi)) return "wereld";
  return "nl";
}
const VIDEO_PAD = /\/videos?\/|\/video-|\.mp4\b|\/kijk\/|\/tv\//i;
export const heeftVideo = (it: Item) => (it.bronnen || []).some((b) => {
  try {
    const url = new URL(b.href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return /(^|\.)(youtube\.com|youtu\.be)$/i.test(url.hostname) || VIDEO_PAD.test(url.pathname);
  } catch {
    return false;
  }
});
export const sites = (it: Item) => new Set((it.bronnen || []).map((b) => bronSleutel(b.site || "")).filter(Boolean)).size;
export const samengevoegd = (it: Item) => sites(it) > 1;

/** Alles behalve tijd (tijd wordt apart bepaald, want "Automatisch" hangt af van wat er overblijft). */
function zonderTijd(items: Item[], f: Filters, alles: boolean) {
  return items.filter(
    (it) =>
      (!alles || !f.cats.length || f.cats.includes(it.cat)) &&
      (!f.video || heeftVideo(it)) &&
      (!f.samen || samengevoegd(it)) &&
      (!f.regio.length || f.regio.includes(regioVan(it)))
  );
}
export type Uitkomst = { items: Item[]; tijd: Exclude<Tijd, "auto">; auto: boolean; per: Record<Exclude<Tijd, "auto">, number>; nieuwSinds: number };
export const TIJDEN: Exclude<Tijd, "auto">[] = ["sinds", "vandaag", "3u", "1u", "alles"];
export function filterNieuws(items: Item[], f: Filters, vorig: number, gen: string | undefined, alles: boolean): Uitkomst {
  if (!Number.isFinite(vorig) || vorig < 0 || vorig > Date.now()) vorig = 0;
  const g = genVan(gen);
  const basis = zonderTijd(items, f, alles);
  const nu = Date.now();
  // Onwaarschijnlijk toekomstige publicatietijden (buiten de marge) vallen terug op de HH:MM-tijd, zoals bij video's.
  const ts = basis.map((it) => (typeof it.t === "number" && it.t > 0 ? publicatieTijd(it.t, nu) : null) ?? tijdstip(it.tijd, g));
  const tel = (t: Exclude<Tijd, "auto">) => {
    if (t === "alles") return basis.length;
    if (t === "sinds" && !vorig) return basis.length;
    const v = vanafVoor(t, vorig);
    return ts.filter((x) => x == null || x >= v).length; // zonder tijd: altijd tonen
  };
  const per = Object.fromEntries(TIJDEN.map((t) => [t, tel(t)])) as Uitkomst["per"];
  let tijd: Exclude<Tijd, "auto">;
  const auto = f.tijd === "auto";
  if (auto) {
    // Sinds je laatste bezoek alleen als dat bezoek <24 u geleden was, er genoeg nieuw is en het echt minder is dan alles.
    const vandaagVanaf = vanafVoor("vandaag", vorig);
    // Net na middernacht is er nog bijna niets van "vandaag": dan Alles (het nieuws van gisteren).
    const vandaagMetTijd = ts.filter((x) => x != null && x >= vandaagVanaf).length;
    const sindsMetTijd = vorig ? ts.filter((x) => x != null && x >= vorig).length : 0;
    const metTijd = ts.filter((x) => x != null).length;
    tijd = vorig && Date.now() - vorig < 24 * 3600e3 && sindsMetTijd >= GENOEG && sindsMetTijd < metTijd ? "sinds" : vandaagMetTijd >= GENOEG ? "vandaag" : "alles";
  } else tijd = f.tijd as Exclude<Tijd, "auto">;
  const vanaf = tijd === "sinds" && !vorig ? -Infinity : vanafVoor(tijd, vorig);
  const out = basis
    .map((item, i) => ({ item, ts: ts[i] }))
    .filter(({ ts }) => ts == null || ts >= vanaf)
    .sort((a, b) => {
      if (f.sort === "bronnen") {
        const verschil = sites(b.item) - sites(a.item);
        if (verschil) return verschil;
      }
      // Zonder tijd onderaan; gelijke tijden behouden hun oorspronkelijke volgorde.
      if (a.ts == null) return b.ts == null ? 0 : 1;
      if (b.ts == null) return -1;
      return f.sort === "oud" ? a.ts - b.ts : b.ts - a.ts;
    })
    .map(({ item }) => item);
  return { items: out, tijd, auto, per, nieuwSinds: vorig ? per.sinds : 0 };
}
// Vernieuw relatieve videovensters ook als de server dezelfde data terugstuurt.
export function useVideoKlok(tijd: Tijd): number {
  const [tik, setTik] = useState(0);
  useEffect(() => {
    if (tijd !== "1u" && tijd !== "3u") return;
    const ververs = () => setTik((n) => n + 1);
    ververs(); // Ook bij terugkeer naar een video-overzicht opnieuw filteren.
    const timer = window.setInterval(ververs, 60_000);
    const zichtbaar = () => { if (document.visibilityState === "visible") ververs(); };
    document.addEventListener("visibilitychange", zichtbaar);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", zichtbaar); };
  }, [tijd]);
  return tik;
}
/** Filmpjes: alleen het tijdfilter (de rest gaat over berichten). Automatisch = Vandaag, of Alles als er vandaag nog bijna niets is. */
export function filterVideos(list: Video[], f: Filters, vorig: number, gen: string | undefined): Video[] {
  if (f.tijd === "alles") return list;
  const g = genVan(gen);
  const now = Date.now();
  const ts = list.map((v) => publicatieTijd(v.t, now) ?? (v.gisteren ? -Infinity : tijdstip(v.tijd, g)));
  let t: Exclude<Tijd, "auto">;
  if (f.tijd === "auto") {
    const vandaag = vanafVoor("vandaag", vorig);
    t = ts.filter((x) => x != null && x >= vandaag).length >= GENOEG ? "vandaag" : "alles"; // net na middernacht: alles
  } else t = f.tijd;
  if (t === "alles") return list;
  const vanaf = t === "sinds" && !vorig ? -Infinity : vanafVoor(t, vorig);
  return list.filter((_, i) => ts[i] == null || ts[i]! >= vanaf);
}
/** Houdt de volgorde van de lijst aan (geen belangsortering): expliciete sorteervoorkeur of zoekopdracht. */
export const houdVolgorde = (f: Filters, zoekterm: string) => f.sort !== "nieuw" || f.sortGekozen || !!zoekterm.trim();
export const aantalExtra = (f: Filters, alles: boolean) => (alles && f.cats.length ? 1 : 0) + (f.video ? 1 : 0) + (f.samen ? 1 : 0) + (f.regio.length ? 1 : 0) + (f.sort !== "nieuw" || f.sortGekozen ? 1 : 0);

// ------------------------------------------------------------- knop + onderblad
export function FilterBalk({ u, f, alles, onOpen, video }: { u: Uitkomst | null; f: Filters; alles: boolean; onOpen: () => void; video?: boolean }) {
  const extra = video ? 0 : aantalExtra(f, alles);
  const tijd = u ? u.tijd : f.tijd === "auto" ? "vandaag" : f.tijd;
  return (
    <div className="fbar">
      <button type="button" className={`fpill ${extra || f.tijd !== "auto" ? "has" : ""}`} onClick={onOpen} aria-haspopup="dialog" title="Filters">
        <Icon name="clock" />
        <span className="fpill-t">{!u && f.tijd === "auto" ? "Tijd: automatisch" : TIJD_LABEL[tijd]}</span>
        {u ? <span className="fpill-n tnum">{u.items.length}</span> : null}
        {extra ? <span className="fpill-x tnum">+{extra} {extra === 1 ? "filter" : "filters"}</span> : null}
      </button>
    </div>
  );
}
