// Foto('s) bij een bericht. Eén foto: gewoon tonen. Meer: horizontaal swipen/tikken met puntjes.
// Native scroll-snap (soepel op 120 Hz, Safari kiest zelf horizontaal óf verticaal, dus geen ruzie met
// het verticale swipen door berichten). Alleen de huidige en de volgende foto worden geladen.
// Kapotte, piepkleine of banner-achtige plaatjes vallen stil weg; blijft er niets over, dan geen fotoblok.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { bruikbareAfmeting } from "./beeld";
import { THUMB_BREEDTE, beeldVarianten, beeldViaProxy } from "./beeldhost";
import { scrollGedrag } from "./beweging";

// ---------------------------------------------------------------- vooruit laden
// Tijdens scrollen laden we de eerste foto van de volgende 3 berichten (in de scrollrichting) al helemaal in,
// inclusief decoderen, zodat hij er meteen staat. Van het bericht in beeld ook al de 2e carrouselfoto.
// Begrensd: nooit meer dan een handvol tegelijk, dus niet alle 200 foto's in één keer (die bevriezing blijft weg).
const AHEAD = 3;
export const MAX_BEELD_ADMIN = 500; // begrensde administratie (#1091): lange sessies laten haar niet eindeloos groeien
// Beide administraties blijven begrensd, ook tijdens lange sessies.
const klaar = new Map<string, string>();
const rechtstreeks = new Map<string, number>();
const TERUGVAL_MS = 60_000;
function bewaar<T>(m: Map<string, T>, sleutel: string, waarde: T) {
  m.delete(sleutel); m.set(sleutel, waarde);
  while (m.size > MAX_BEELD_ADMIN) m.delete(m.keys().next().value as string);
}
export const aantalBeeldAdmin = () => ({ klaar: klaar.size, rechtstreeks: rechtstreeks.size, bezig: bezig.size });
export const bronUrl = (u: string, breedte?: number): string => {
  const tot = rechtstreeks.get(u);
  if (tot !== undefined && Date.now() < tot) return u;
  if (tot !== undefined) rechtstreeks.delete(u);
  return beeldViaProxy(u, breedte);
};
/** <source>-URL's voor <picture> (avif, webp); null bij rechtstreeks, niet-proxy of zonder document. */
export const bronVarianten = (u: string, breedte?: number) => {
  const tot = rechtstreeks.get(u);
  return tot !== undefined && Date.now() < tot ? null : beeldVarianten(u, breedte);
};
export function naarRechtstreeks(u: string, huidig?: string | null): boolean {
  if (beeldViaProxy(u) === u || huidig === u) return false;
  if (huidig == null && bronUrl(u) === u) return false;
  bewaar(rechtstreeks, u, Date.now() + TERUGVAL_MS);
  return true;
}
const bezig = new Map<string, Promise<void>>();
export function preloadBeeld(u: string | undefined): Promise<void> {
  if (!u || klaar.get(u) === bronUrl(u)) return Promise.resolve();
  const p0 = bezig.get(u);
  if (p0) return p0;
  let afgerond = false;
  let im: HTMLImageElement | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const p = new Promise<void>((resolve) => {
    const stop = (gelukt: boolean, src?: string) => {
      if (afgerond) return;
      afgerond = true;
      clearTimeout(timer);
      if (im) {
        if (!gelukt) im.src = ""; // timeout of fout: breek het laden af (vóór het loskoppelen van de handlers)
        im.onload = null;
        im.onerror = null;
        im = undefined; // referentie loslaten
      }
      if (gelukt && src) bewaar(klaar, u, src);
      resolve();
    };
    const laad = (src: string, v: ReturnType<typeof bronVarianten> = null) => {
      im = new Image();
      im.referrerPolicy = "no-referrer";
      im.decoding = "async";
      const fout = () => {
        if (afgerond) return;
        if (naarRechtstreeks(u, src)) {
          if (im) { im.src = ""; im.onload = null; im.onerror = null; } // mislukte proxy-poging loslaten
          laad(u);
        } else stop(false);
      };
      // Dezelfde keuze als de <img> in <picture>: de browser kiest avif/webp/basis zelf, dus precies één download en een cachehit voor de echte <img>.
      if (v) {
        try {
          const pic = document.createElement("picture");
          for (const [type, url] of [["image/avif", v.avif], ["image/webp", v.webp]] as const) {
            const so = document.createElement("source");
            so.type = type; so.srcset = url; pic.append(so);
          }
          pic.append(im);
        } catch { /* geen DOM beschikbaar: dan de basis-URL zonder keuze */ }
      }
      // Negeerde de browser de <source>'s (losse <picture>), dan is de basis-URL geladen: niet als voorgeladen melden, de echte <picture> kiest zelf.
      const gelukt = () => { const cs = im?.currentSrc ?? ""; stop(!v || !cs.includes("nik_f=basis"), src); };
      if (im.decode) { im.src = src; im.decode().then(gelukt, fout); return; }
      // Zonder decode(): handlers vóór src (een snelle cachehit mag de gebeurtenis niet missen), en een al
      // voltooide afbeelding direct afhandelen.
      im.onload = gelukt;
      im.onerror = fout;
      im.src = src;
      if (im.complete) { if (im.naturalWidth > 0) gelukt(); else fout(); }
    };
    timer = setTimeout(() => stop(false), 10000);
    laad(bronUrl(u), bronVarianten(u)); // zelfde URL als de <img src>, anders dubbele downloads
  }).finally(() => { if (bezig.get(u) === p) bezig.delete(u); });
  bezig.set(u, p);
  return p;
}
function BeeldImg({ url, bijFout, breedte, ...props }: ComponentProps<"img"> & { url: string; bijFout: () => void; breedte?: number; fetchpriority?: "high" }) {
  const [src, setSrc] = useState(() => bronUrl(url, breedte));
  const [voorgeladen] = useState(() => klaar.get(url) === src);
  const v = src === url ? null : bronVarianten(url, breedte); // picture: display:contents houdt de img-layout (.row-img img, .bl-slide img) ongewijzigd
  const img = <img {...props} src={src} className={voorgeladen ? "in" : undefined}
    onError={() => { if (naarRechtstreeks(url, src)) setSrc(url); else bijFout(); }} />;
  return v ? <picture style={{ display: "contents" }}><source type="image/avif" srcSet={v.avif} /><source type="image/webp" srcSet={v.webp} />{img}</picture> : img;
}
type Reg = { el: HTMLElement; wake: () => void; first: () => string | undefined; second: () => string | undefined };
const regs = new Set<Reg>();
const zichtbaar = new Set<Reg>();
let richting = 1; // 1 = omlaag/verder, -1 = terug
let ordered: Reg[] | null = null;
let visIO: IntersectionObserver | null = null;
let plan = 0;
type Verbinding = EventTarget & { saveData?: boolean };
const verbinding = () => (typeof navigator === "undefined" ? undefined : (navigator as Navigator & { connection?: Verbinding }).connection);
const bespaarData = () => verbinding()?.saveData === true;
export const magVooruitladen = (bespaar: boolean) => !bespaar;
export const toonBeeld = (bespaar: boolean, inBeeld: boolean, near: boolean, actief: boolean, vooruit: boolean) =>
  bespaar ? inBeeld && actief : near && vooruit;
/** Valt een bericht binnen 200% schermhoogte boven/onder het scherm (zelfde marge als de IntersectionObserver-route)? */
export const dichtBij = (top: number, bottom: number, vh: number) => bottom >= -2 * vh && top <= 3 * vh;
/** Raakt het element het scherm zelf (zonder marge)? */
export const inZicht = (top: number, bottom: number, vh: number) => bottom > 0 && top < vh;
/** Zonder IntersectionObserver: houd bij scroll/resize bij of het element in beeld is (databesparing). Geeft opruimfunctie terug. */
const volgInBeeld = (el: Element, zet: (b: boolean) => void) => {
  let raf = 0;
  const meet = () => {
    raf = 0;
    const r = el.getBoundingClientRect();
    zet(inZicht(r.top, r.bottom, window.innerHeight));
  };
  const plan = () => { if (!raf) raf = requestAnimationFrame(meet); };
  window.addEventListener("scroll", plan, { capture: true, passive: true });
  window.addEventListener("resize", plan);
  meet();
  return () => {
    window.removeEventListener("scroll", plan, true);
    window.removeEventListener("resize", plan);
    if (raf) cancelAnimationFrame(raf);
    zet(false);
  };
};
function vooruit() {
  cancelAnimationFrame(plan);
  plan = requestAnimationFrame(() => {
    if (!magVooruitladen(bespaarData()) || !zichtbaar.size) return;
    if (!ordered) ordered = [...regs].filter((r) => r.el.isConnected).sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const idx = ordered.map((r, k) => (zichtbaar.has(r) ? k : -1)).filter((k) => k >= 0);
    if (!idx.length) return;
    for (const k of idx) preloadBeeld(ordered[k].second()); // 2e foto van wat nu in beeld is
    const from = richting > 0 ? Math.max(...idx) : Math.min(...idx);
    for (let n = 1; n <= AHEAD; n++) {
      const r = ordered[from + n * richting];
      if (!r) break;
      preloadBeeld(r.first()).then(() => r.wake()); // decoderen, daarna de <img> al plaatsen (buiten beeld)
    }
  });
}
const lastTop = new WeakMap<EventTarget, number>();
function onAnyScroll(e: Event) {
  const t = e.target;
  if (!(t instanceof HTMLElement) || !t.classList.contains("nf")) return;
  const top = t.scrollTop;
  const prev = lastTop.get(t);
  lastTop.set(t, top);
  if (prev === undefined || Math.abs(top - prev) < 2) return;
  const d = top > prev ? 1 : -1;
  if (d !== richting) { richting = d; vooruit(); }
}
function register(r: Reg) {
  if (!visIO && typeof window !== "undefined" && window.IntersectionObserver) {
    visIO = new IntersectionObserver((es) => {
      for (const e of es) {
        const r = [...regs].find((x) => x.el === e.target);
        if (!r) continue;
        if (e.isIntersecting) zichtbaar.add(r); else zichtbaar.delete(r);
      }
      vooruit();
    }, { threshold: 0.01 });
    window.addEventListener("scroll", onAnyScroll, { capture: true, passive: true });
  }
  const lijst = r.el.closest?.<HTMLElement>(".nf");
  if (lijst && !lastTop.has(lijst)) lastTop.set(lijst, lijst.scrollTop);
  regs.add(r);
  ordered = null;
  visIO?.observe(r.el);
  return () => { regs.delete(r); zichtbaar.delete(r); ordered = null; visIO?.unobserve(r.el); };
}

// Gedeelde observer voor Thumb (per scrollcontainer één): buiten het scherm blijft de <img> weg tot de miniatuur binnen 300px komt.
// Root = .nf zodra aanwezig, want rootMargin werkt bij een impliciete root niet door een scrollende voorouder heen.
const nabijIO = new WeakMap<object, IntersectionObserver>();
const nabijCb = new WeakMap<Element, () => void>();
const GEEN_ROOT = {};
function volgNabij(el: HTMLElement, wek: () => void): () => void {
  const root = el.closest?.<HTMLElement>(".nf") ?? null;
  const sleutel = root ?? GEEN_ROOT;
  let io = nabijIO.get(sleutel);
  if (!io) {
    io = new window.IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { const cb = nabijCb.get(e.target); if (cb) { nabijCb.delete(e.target); io!.unobserve(e.target); cb(); } }
    }, { root, rootMargin: "300px 0px" });
    nabijIO.set(sleutel, io);
  }
  nabijCb.set(el, wek);
  io.observe(el);
  return () => { nabijCb.delete(el); io!.unobserve(el); };
}

/** Actieve index na verwijderen van de foto op `weg`: eerdere foto weg schuift mee, actieve/laatste weg klemt binnen de lijst. */
export function indexNaVerwijderen(i: number, weg: number, nieuweLengte: number): number {
  const n = weg < i ? i - 1 : i;
  return Math.max(0, Math.min(nieuweLengte - 1, n));
}

export const Beelden = memo(function Beelden({ urls, eager = false, voorrang = eager, className = "", onChange, onLeeg }: { urls: string[]; eager?: boolean; voorrang?: boolean; className?: string; onChange?: () => void; onLeeg?: () => void }) {
  const [bespaar, setBespaar] = useState(bespaarData);
  useEffect(() => {
    const v = verbinding();
    const wijzig = () => { setBespaar(bespaarData()); vooruit(); };
    v?.addEventListener("change", wijzig);
    return () => v?.removeEventListener("change", wijzig);
  }, []);
  const [list, setList] = useState(urls);
  const [i, setI] = useState(0);
  useEffect(() => { if (!list.length) onLeeg?.(); }, [list.length, onLeeg]);
  const zichtbare = list.slice(0, 6);
  const multi = zichtbare.length > 1; // bij één foto is er niets om te scrollen: geen observer en geen scrollLeft-writes (forced layout)
  const instructieId = useId();
  const track = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Pas foto's plaatsen als het bericht (bijna) in beeld is, of als de vooruitlader hem al heeft binnengehaald
  // (volgende 3 berichten in de scrollrichting). Niet alle 200 tegelijk.
  const [near, setNear] = useState(eager);
  const [inBeeld, setInBeeld] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!bespaar || !el) return;
    if (!window.IntersectionObserver) return volgInBeeld(el, setInBeeld);
    const io = new IntersectionObserver((es) => setInBeeld(es.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => { io.disconnect(); setInBeeld(false); };
  }, [bespaar]);
  useEffect(() => {
    const el = box.current;
    if (near || !el) return;
    if (!window.IntersectionObserver) {
      // Zonder observer: zelfde marge handmatig bewaken, zodat niet alle kaarten tegelijk laden.
      let raf = 0;
      const meet = () => {
        raf = 0;
        const r = el.getBoundingClientRect();
        if (dichtBij(r.top, r.bottom, window.innerHeight)) { setNear(true); stop(); }
      };
      const plan = () => { if (!raf) raf = requestAnimationFrame(meet); };
      const stop = () => {
        window.removeEventListener("scroll", plan, true);
        window.removeEventListener("resize", plan);
        if (raf) cancelAnimationFrame(raf);
      };
      window.addEventListener("scroll", plan, { capture: true, passive: true });
      window.addEventListener("resize", plan);
      meet();
      return stop;
    }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "200% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  const listRef = useRef(urls);
  const iRef = useRef(0);
  const doel = useRef<number | null>(null); // gekozen foto zolang een eigen scrollanimatie loopt (snelle opeenvolgende acties, #1182)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    return register({ el, wake: () => setNear(true), first: () => listRef.current[0], second: () => listRef.current[iRef.current + 1] });
  }, []);
  const raf = useRef(0);
  const trackBreedte = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = track.current;
    if (!multi || !el || typeof ResizeObserver === "undefined") return;
    // Breedte uit de observer-entry (geen synchrone clientWidth-read); de eerste melding legt alleen de beginbreedte vast,
    // want bij mount staat de scrollpositie al goed. Afgerond zoals clientWidth, zodat onScroll dezelfde waarde vergelijkt.
    const observer = new ResizeObserver((entries) => {
      const breedte = Math.round(entries[entries.length - 1].contentRect.width);
      if (breedte === trackBreedte.current) return;
      const eerste = trackBreedte.current === null;
      trackBreedte.current = breedte;
      if (eerste) return;
      cancelAnimationFrame(raf.current);
      if (breedte) el.scrollLeft = iRef.current * breedte;
    });
    observer.observe(el);
    return () => { observer.disconnect(); trackBreedte.current = null; };
  }, [multi]);
  const vorigeUrls = useRef(urls);
  useLayoutEffect(() => {
    if (vorigeUrls.current.length === urls.length && vorigeUrls.current.every((url, k) => url === urls[k])) return;
    vorigeUrls.current = urls;
    cancelAnimationFrame(raf.current);
    doel.current = null;
    // Track direct op de juiste foto zetten (breekt ook een lopende smooth-scroll af), niet pas na de volgende render.
    const el = track.current;
    if (el && multi) el.scrollLeft = 0; // één foto staat al op 0
    setList(urls);
    setI(0);
  }, [urls]);
  const lijstGemount = useRef(false);
  useLayoutEffect(() => {
    const eerste = !lijstGemount.current;
    lijstGemount.current = true;
    const el = track.current;
    if (el && multi && !(eerste && i === 0)) el.scrollLeft = i * el.clientWidth; // bij mount staat de track al op 0
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  listRef.current = list;
  iRef.current = i;
  useEffect(() => { if (i > 0 && magVooruitladen(bespaarData())) preloadBeeld(list[i + 1]); }, [i, list, bespaar]); // door de carrousel bladeren: volgende foto alvast
  useEffect(() => { onChange?.(); }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const drop = useCallback((u: string) => {
    const weg = listRef.current.indexOf(u);
    if (weg < 0) return;
    if (listRef.current.length === 2 && document.activeElement?.tagName === "BUTTON" && box.current?.contains(document.activeElement)) track.current?.focus(); // bediening verdwijnt: focus naar de strook
    const rest = listRef.current.filter((x) => x !== u);
    doel.current = null;
    listRef.current = rest; // direct bijwerken: meerdere drops in één batch rekenen op de actuele lijst
    setList(rest);
    setI((v) => indexNaVerwijderen(v, weg, rest.length));
  }, []);
  // Na verwijderen de track weer op de actieve foto zetten (scroll-snap schuift anders mee naar een buurfoto).
  useEffect(() => {
    const el = track.current;
    if (el && list.length > 1 && el.clientWidth && Math.round(el.scrollLeft / el.clientWidth) !== i) el.scrollLeft = i * el.clientWidth;
  }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = useCallback(() => {
    const t = track.current;
    if (doel.current !== null && t && t.clientWidth && Math.abs(t.scrollLeft - doel.current * t.clientWidth) < 1) doel.current = null; // doel bereikt
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = track.current;
      if (el && el.clientWidth && (trackBreedte.current === null || el.clientWidth === trackBreedte.current)) setI(Math.max(0, Math.min(zichtbare.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
    });
  }, [zichtbare.length]);
  const handmatig = () => { doel.current = null; }; // aanraken of wiel: de echte positie bepaalt weer de basis
  const ga = (stap: number) => {
    const el = track.current;
    if (!el) return;
    const basis = Math.max(0, Math.min(zichtbare.length - 1, doel.current ?? (el.clientWidth ? Math.round(el.scrollLeft / el.clientWidth) : iRef.current)));
    const n = (basis + stap + zichtbare.length) % zichtbare.length;
    doel.current = n;
    el.scrollTo({ left: n * el.clientWidth, behavior: scrollGedrag() });
  };
  if (!list.length) return null;
  return (
    <div ref={box} className={`bl ${multi ? "multi" : ""} ${className}`} aria-roledescription={multi ? "fotocarrousel" : undefined}>
      <div
        className="bl-track"
        ref={track}
        tabIndex={multi ? 0 : -1}
        role={multi ? "group" : undefined}
        aria-label={multi ? "Foto's" : undefined}
        aria-describedby={multi ? instructieId : undefined}
        onKeyDown={multi ? (e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            ga(e.key === "ArrowRight" ? 1 : -1);
          }
        } : undefined}
        onScroll={multi ? onScroll : undefined}
        onTouchStart={multi ? handmatig : undefined}
        onWheel={multi ? handmatig : undefined}
        onClick={multi ? (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          e.preventDefault();
          e.stopPropagation();
          ga(e.clientX - r.left > r.width * 0.35 ? 1 : -1);
        } : undefined}
      >
        {zichtbare.map((u, k) => (
          <div className="bl-slide" key={u} aria-hidden={k !== i || undefined}>
            {toonBeeld(bespaar, inBeeld, near, k === i, k <= i + 1 || k === zichtbare.length - 1 && i === 0) ? (
              <BeeldImg
                url={u}
                bijFout={() => drop(u)}
                alt=""
                aria-hidden="true"
                draggable={false}
                loading={k === 0 ? "eager" : "lazy"}
                fetchpriority={voorrang && k === 0 ? "high" : undefined}
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const im = e.currentTarget;
                  const w = im.naturalWidth, h = im.naturalHeight;
                  if (!bruikbareAfmeting(w, h)) drop(u); // logo/icoon/banner
                  else im.classList.add("in");
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
      {multi ? (
        <>
          <span id={instructieId} className="sr-only">Gebruik de pijltjestoetsen links en rechts om van foto te wisselen.</span>
          <div className="bl-dots" aria-hidden="true">
            {zichtbare.map((u, k) => <span key={u} className={k === i ? "on" : ""} />)}
          </div>
          <button type="button" className="bl-nav prev" aria-label="Vorige foto" onClick={(e) => { e.stopPropagation(); e.preventDefault(); ga(-1); }}>‹</button>
          <button type="button" className="bl-nav next" aria-label="Volgende foto" onClick={(e) => { e.stopPropagation(); e.preventDefault(); ga(1); }}>›</button>
          <span className="sr-only" aria-live="polite">Foto {i + 1} van {zichtbare.length}</span>
        </>
      ) : null}
    </div>
  );
});

/** Kleine vierkante foto voor de lijst (alleen de eerste); valt weg als hij niet laadt. */
/** Index van de foto die Thumb probeert. Verandert de inhoud van de lijst (ververst bericht), dan terug naar de eerste;
 *  een rerender met dezelfde lijst (nieuwe array, zelfde urls) laat de index staan. */
export function useThumbIndex(urls: string[]): [number, (k: number) => void] {
  const sleutel = JSON.stringify(urls);
  const [st, setSt] = useState({ sleutel, k: 0 });
  if (st.sleutel !== sleutel) setSt({ sleutel, k: 0 });
  return [st.sleutel === sleutel ? st.k : 0, (k) => setSt((huidig) => huidig.sleutel === sleutel ? { sleutel, k } : huidig)];
}

export const Thumb = memo(function Thumb({ urls }: { urls: string[] }) {
  const [k, setK] = useThumbIndex(urls);
  const [bespaar, setBespaar] = useState(bespaarData);
  const [inBeeld, setInBeeld] = useState(false);
  const [near, setNear] = useState(false); // eenmaal near blijft near: geladen miniaturen verdwijnen niet bij terugscrollen
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    if (near || bespaar || !el) return; // databesparing heeft hierboven een eigen observer (alleen in beeld)
    if (typeof window === "undefined" || !window.IntersectionObserver) { setNear(true); return; } // zonder observer: zoals voorheen alles laden
    return volgNabij(el, () => setNear(true));
  }, [near, bespaar, Boolean(urls[k])]);
  useEffect(() => {
    const v = verbinding();
    const wijzig = () => setBespaar(bespaarData());
    v?.addEventListener("change", wijzig);
    return () => v?.removeEventListener("change", wijzig);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!bespaar || !el) return;
    if (!window.IntersectionObserver) return volgInBeeld(el, setInBeeld);
    const io = new IntersectionObserver((es) => setInBeeld(es.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => { io.disconnect(); setInBeeld(false); };
  }, [bespaar, Boolean(urls[k])]);
  const u = urls[k];
  if (!u) return null;
  return (
    <span ref={box} className={`row-img ${urls.length - k > 1 ? "multi" : ""}`} aria-hidden="true">
      {toonBeeld(bespaar, inBeeld, near, true, true) && <BeeldImg key={u} url={u} breedte={THUMB_BREEDTE} bijFout={() => setK(k + 1)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth < 160 || im.naturalHeight < 100 || im.naturalWidth / im.naturalHeight > 4) setK(k + 1); else im.classList.add("in"); }} />}
    </span>
  );
});
