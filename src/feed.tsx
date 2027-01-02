// TikTok-achtige verticale feed voor Filmpjes.
// - Eén video per scherm, CSS scroll-snap (y mandatory); swipen, scrollen, pijltjes of J/K.
// - Alleen huidige ±1 heeft een speler; de volgende wordt vooraf geladen, de rest is alleen een poster.
// - Actieve video via IntersectionObserver (60%); die speelt (standaard zonder geluid), de rest pauzeert.
// - Voortgangsbalk via de Web Animations API op transform: loopt op de compositor, geen JS per frame.
import type { SwipeMeting } from "./swipemeting";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Video } from "./types";
import { Icon } from "./icons";
import { meetZonderScrollslot, vergrendelScroll } from "./scrollslot";
import { rustig, scrollGedrag } from "./beweging";
import { maakSluiter, type SluitVideoBijTerug } from "./feedsluiten";
import { playerFor, viaProxy } from "./videosoort";
import { tabToets } from "./tabs";
import { negeerFeedToets } from "./scrub";
export { Scrub } from "./feed-scrub";


export { videoSlug } from "./slug";
import { videoSlug } from "./slug";
import { startIndex } from "./feedstatus";
import { bronIndexen } from "./videopool";
import { niveauVan } from "./buffer";
import { debug as DEBUG } from "./debug";
import { DebugOverlay } from "./debug-overlay";

import { soundOn, saveSound, geluidTik, onthoudGeluidTik, volgGeluid } from "./geluid";
import { geluidVoorSlide } from "./ytstart";
import { useSwipeStart, type GeluidStand, type SwipePoging } from "./feed-swipe";
import { useFeedGebaren } from "./feed-gebaren";
import { useFeedZicht } from "./feed-zicht";
import { useUnmuteNow } from "./feed-geluid-vrij";
import { Slide } from "./feed-slide";
import { maakPool } from "./feed-pool";
import { filmreis } from "./filmreis";
import { useFilmVeeg, type FilmVeeg } from "./filmveeg";
import { parseHash } from "./route";
export type { Bar, PlayerProps, SeekApi, SeekRef } from "./feed-bar";

// ------------------------------------------------------------- de feed
type FeedGroup = { id: string; label: string; list: Video[] };
export function Feed({
  list,
  cat,
  start,
  startGepauzeerd,
  vanafKaart,
  miniatuur,
  onClose,
  sluitVideoBijTerug,
  groups,
  onGroup,
}: {
  list: Video[];
  cat: "filmpjes";
  start: string | null;
  startGepauzeerd?: boolean; // hersteld bewust gepauzeerd filmpje (#1419)
  vanafKaart?: boolean;
  miniatuur?: (slug: string) => HTMLImageElement | null | undefined;
  onClose: () => void;
  sluitVideoBijTerug?: { current: SluitVideoBijTerug | undefined };
  groups?: FeedGroup[];
  onGroup?: (id: string) => void;
  // Melding over een actieve nieuwszoekopdracht (#1317): de feed bedekt het overzicht, dus hij hoort er zelf in.
}) {
  const gs = groups && groups.length > 1 ? groups : null;
  const [gi, setGi] = useState(() => {
    if (!gs) return 0;
    const k = gs.findIndex((g) => g.list.some((v) => videoSlug(v) === start));
    return k < 0 ? 0 : k;
  });
  const eersteGroep = useRef(gi);
  const bronItems = gs ? (gs[gi]?.list ?? gs[0].list) : list;
  const items = bronItems;
  const [first] = useState(() => startIndex(items, start));
  const [active, setActive] = useState(first);
  useEffect(() => { setActive((i) => Math.min(i, Math.max(0, items.length - 1))); }, [items.length]);
  // Wisselen tussen Shorts en Journaals: nieuwe lijst, vanaf de eerste video (de scroller wordt vers opgebouwd).
  const pickGroup = useCallback(
    (k: number) => {
      if (!gs || k === gi) return;
      setGi(k);
      setActive(0);
      setPaused(false);
      onGroup?.(gs[k].id);
    },
    [gs, gi, onGroup]
  );
  const [paused, setPaused] = useState(!!startGepauzeerd);
  const [verborgen, setVerborgen] = useState(() => document.hidden);
  const verborgenRef = useRef(document.hidden);
  const zichtGeneratie = useRef(0);
  // want = jouw keuze (onthouden); nativeBlocked = de browser weigerde geluid op een poolvideo (Instagram);
  // ytBlok = YouTube-slides die geluid weigerden (per slide, dempt nooit een native slide).
  const [want, setWant] = useState(soundOn);
  useEffect(() => volgGeluid(setWant), []);
  const [nativeBlocked, setBlocked] = useState(false);
  const [getikt, setGetikt] = useState(geluidTik);
  const [ytBlok, setYtBlok] = useState<ReadonlySet<number>>(() => new Set());
  const ytBlokAan = useCallback((i: number) => setYtBlok((s) => (s.has(i) ? s : new Set(s).add(i))), []);
  const ytBlokWis = useCallback(() => setYtBlok((s) => (s.size ? new Set() : s)), []);
  const activeKind = items[active] ? playerFor(items[active])?.kind ?? "" : "";
  const muted = !geluidVoorSlide(activeKind, want, getikt, nativeBlocked, ytBlok.has(active));
  const unmutedAt = useRef(0);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const scroller = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  // Spelers: de pool heeft 3 vaste <video>'s voor slide i-1, i en i+1; welke daarvan een bron krijgen bepaalt
  // videopool.ts (actief + volgende). YouTube-iframes blijven per
  // slide (actief + volgende) buiten de pool.
  const [pool] = useState(maakPool);
  const mounted = useMemo(() => {
    const bespaar = niveauVan((navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection) === "minimaal";
    const next = bronIndexen(active, items.length, bespaar);
    for (let i = active; i <= active + (bespaar ? 0 : 1); i++) if (i >= 0 && i < items.length && playerFor(items[i])?.kind === "youtube") next.add(i);
    return next;
  }, [active, items]);
  const swipeStart = useRef<SwipePoging | null>(null);
  useFeedZicht({ pool, root, verborgenRef, zichtGeneratie, swipeStart, setVerborgen });

  const reis = useRef<ReturnType<FilmVeeg["land"]>>();
  const veegRef = useRef<{ current: FilmVeeg | undefined }>();
  const spelerOp = useCallback((i: number) =>
    scroller.current?.querySelector<HTMLElement>(`[data-i="${i}"] :is(iframe.f-yt, .f-slot video)`), []);
  const sluitAnimatie = useRef<() => Promise<unknown> | undefined>();
  sluitAnimatie.current = () => {
    reis.current?.opruimen();
    const i = activeRef.current;
    const film = items[i];
    reis.current = veegRef.current?.current ? veegRef.current.current.land() : film && miniatuur ?
      meetZonderScrollslot(() => filmreis(root.current, spelerOp(i), miniatuur(videoSlug(film)), true)) : undefined;
    setClosing(true);
    return reis.current?.klaar;
  };
  // Sluiten gebeurt precies één keer (timer én animationend, dubbel tikken, herhaald Escape); timer opruimen bij verdwijnen.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [sluiter] = useState(() => maakSluiter({ rustig, start: () => sluitAnimatie.current?.(), onClose: () => onCloseRef.current() }));
  useLayoutEffect(() => sluiter.ontkoppel, [sluiter]);
  const rondAf = sluiter.rondAf;
  const close = useCallback(() => sluiter.sluit(), [sluiter]);
  veegRef.current = useFilmVeeg(root, () => {
    const film = items[activeRef.current];
    return { speler: spelerOp(activeRef.current), kaart: film && miniatuur?.(videoSlug(film)), thumb: viaProxy(film?.thumb) };
  }, close);
  // Het beeld voor terugvegen staat klaar voordat de vinger beweegt.
  const thumbNu = items[active]?.thumb;
  useEffect(() => { if (thumbNu && typeof Image === "function") Object.assign(new Image(), { referrerPolicy: "no-referrer", src: viaProxy(thumbNu) }); }, [thumbNu]);
  useLayoutEffect(() => {
    if (!sluitVideoBijTerug) return;
    sluitVideoBijTerug.current = (klaar) => {
      sluiter.sluit(klaar);
      return () => {
        sluiter.opruimen();
        reis.current?.opruimen();
        setClosing(false);
      };
    };
    return () => { sluitVideoBijTerug.current = undefined; };
  }, [sluiter, sluitVideoBijTerug]);

  const metingen = useRef<SwipeMeting[]>([]);
  const lopendeMeting = useRef<SwipeMeting | null>(null);
  const soundRef = useRef<GeluidStand>({ want, nativeBlocked, ytBlokAan: ytBlok.size > 0 });
  const { herstel, startDirect } = useSwipeStart({ pool, verborgenRef, closingRef, activeRef, pausedRef, swipeStart, lopendeMeting, zichtGeneratie, soundRef, root, setBlocked });

  const richting = useRef<-1 | 1>(1);
  const aanraking = useRef(false);
  const go = useCallback((i: number) => {
    const s = scroller.current;
    if (!s) return;
    const n = Math.max(0, Math.min(items.length - 1, i));
    if (n !== activeRef.current) richting.current = n < activeRef.current ? -1 : 1;
    startDirect(n);
    s.scrollTo({ top: n * s.clientHeight, behavior: scrollGedrag() });
  }, [items.length, startDirect]);

  const ytSpeelt = useCallback(() => {}, []);

  // Start op de gekozen video, vóór de eerste paint.
  useLayoutEffect(() => {
    const s = scroller.current;
    if (s) s.scrollTop = first * s.clientHeight;
  }, [first]);
  useLayoutEffect(() => {
    if (vanafKaart && start && activeRef.current === first && !closingRef.current) {
      reis.current = filmreis(root.current, spelerOp(first), miniatuur?.(start));
    }
    return () => reis.current?.opruimen();
  }, [first, miniatuur, spelerOp, start, vanafKaart]);
  useLayoutEffect(() => {
    if (gi === eersteGroep.current && active === first) return;
    if (root.current?.dataset.filmReis === "heen") reis.current?.opruimen();
  }, [active, first, gi]);

  // Welke video staat in beeld (≥60%)?
  useEffect(() => {
    const s = scroller.current;
    if (!s || !window.IntersectionObserver) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.target.isConnected && e.isIntersecting && e.intersectionRatio >= 0.6) {
            const i = Number((e.target as HTMLElement).dataset.i);
            if (i !== activeRef.current) {
              richting.current = i < activeRef.current ? -1 : 1;
              startDirect(i);
              activeRef.current = i;
              if (lopendeMeting.current?.slide === i) lopendeMeting.current.actief = performance.now();
              setActive(i);
              setPaused(false);
            }
          }
        }
      },
      { root: s, threshold: [0.6] }
    );
    s.querySelectorAll(".fslide").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [gi, items, startDirect]);

  // Deep link per video, zonder nieuwe history-stap en zonder hashchange.
  useEffect(() => {
    const v = items[active];
    // Tijdens browserterug kan de speler nog in beeld staan terwijl de URL al op het overzicht staat.
    if (!v || closing || !parseHash(window.location.hash).video) return;
    const h = `#/${cat}/${encodeURIComponent(videoSlug(v))}`;
    if (window.location.hash !== h) window.history.replaceState(window.history.state, "", h);
  }, [active, cat, items, closing]);

  // Toetsen, scroll-lock, focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      // Op een slider (ook een niet-beschikbare) wisselen deze toetsen nooit van video
      if (negeerFeedToets(k, e.target as HTMLElement | null)) { e.preventDefault(); return; }
      if (k === "Escape") close();
      else if (k === "ArrowDown" || k === "j" || k === "J" || k === "PageDown") go(activeRef.current + 1);
      else if (k === "ArrowUp" || k === "k" || k === "K" || k === "PageUp") go(activeRef.current - 1);
      else if (k === " " && !(e.target as HTMLElement)?.closest?.("a,button")) setPaused((p) => !p);
      else if (k === "m" || k === "M") toggleMute();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    const ontgrendel = vergrendelScroll();
    const prevFocus = document.activeElement as HTMLElement | null;
    scroller.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      ontgrendel();
      prevFocus?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [close, go]);

  // Binnen een tik/swipe (gebruikersgebaar): geluid aanzetten en de poolelementen één keer vrijgeven (zie feed-geluid-vrij.ts).
  const vrijgegeven = useRef(new WeakSet<HTMLVideoElement>());
  const unmuteNow = useUnmuteNow({ pool, root, verborgenRef, activeRef, pausedRef, vrijgegeven });
  const knopEersteOp = useRef(0);
  soundRef.current = { want, nativeBlocked, ytBlokAan: ytBlok.size > 0 };
  // Een YouTube-blokkade hoort bij de slide waarop ze viel; op een andere slide opnieuw proberen.
  useEffect(() => { ytBlokWis(); }, [active, ytBlokWis]);
  // Niet-actieve slides zijn inert; stond de focus in de vorige slide, dan gaat hij naar de scroller (focusbaar, zichtbaar).
  const focusSlide = useRef<number | null>(null);
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    const op = (e: FocusEvent) => {
      const s = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".fslide");
      focusSlide.current = s ? Number(s.dataset.i) : null;
    };
    r.addEventListener("focusin", op);
    return () => r.removeEventListener("focusin", op);
  }, []);
  useEffect(() => {
    const was = focusSlide.current;
    if (was === null || was === active) return;
    focusSlide.current = null;
    const el = document.activeElement;
    if (el && el !== document.body && !el.closest?.(".fslide[inert]")) return;
    scroller.current?.focus({ preventScroll: true });
  }, [active]);
  useFeedGebaren({ root, scroller, pool, activeRef, richting, aanraking, swipeStart, lopendeMeting, metingen, soundRef, knopEersteOp, vrijgegeven, unmutedAt, setGetikt, setBlocked, unmuteNow, startDirect, ytBlokWis, herstel });
  const toggleMute = useCallback(() => {
    const eerste = !geluidTik() || Date.now() - knopEersteOp.current < 1000;
    knopEersteOp.current = 0;
    onthoudGeluidTik();
    setGetikt(true);
    const { want: w, nativeBlocked: b, ytBlokAan: yb } = soundRef.current;
    // Een tik voor de eerste gebaar-tik of op een geblokkeerde bron zet geluid aan, nooit uit.
    if (!w || b || yb || eerste) {
      saveSound(true);
      setWant(true);
      setBlocked(false);
      ytBlokWis();
      vrijgegeven.current = new WeakSet();
      unmuteNow();
    } else {
      saveSound(false);
      setWant(false);
    }
  }, [unmuteNow, ytBlokWis]);
  // De tik die het geluid aanzette pauzeert het filmpje niet.
  const onTap = useCallback(() => {
    if (Date.now() - unmutedAt.current < 700) return;
    setPaused((p) => !p);
  }, []);
  const onBlocked = useCallback(() => setBlocked(true), []);

  const geluidHint = activeKind === "youtube" && ytBlok.has(active) ? "Tik in de video voor geluid" : "Tik voor geluid";
  const label = gs ? gs[gi].label : "Filmpjes";
  return createPortal(
    <div className="app modal-root">
      {DEBUG && <DebugOverlay />}
      <div
        ref={root}
        className={`feed ${closing ? "out" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${label}: video ${active + 1} van ${items.length}`}
        onAnimationEnd={(e) => {
          if (e.target === root.current && e.animationName === "fadeout" && closing && root.current.dataset.filmReis !== "terug") rondAf();
        }}
      >
        <div className={`feed-scroll ${gi ? "g1" : "g0"}`} id="feed-paneel" role={gs ? "tabpanel" : undefined} key={gi} ref={scroller} tabIndex={-1}>
          {items.map((v, i) => (
            <Slide
              pool={pool}
              key={videoSlug(v) + i}
              v={v}
              i={i}
              total={items.length}
              cat={cat}
              active={i === active}
              mount={mounted.has(i)}
              preload={i === active + 1 ? 1 : 0}
              paused={verborgen || (i === active && paused)}
              want={want}
              getikt={getikt}
              nativeBlocked={nativeBlocked}
              ytBlocked={ytBlok.has(i)}
              onTap={onTap}
              onClose={close}
              onAutoplayBlocked={onBlocked}
              onYtBlok={ytBlokAan}
              onYtSpeelt={ytSpeelt}
            />
          ))}
        </div>
        <div className="feed-top">
          <div className="feed-topcol">
            <button type="button" className="f-icon" aria-label="Sluit de filmpjes" onClick={close}>
              <Icon name="x" />
            </button>
            <span className="f-count tnum">
              {label} · {active + 1}/{items.length}
            </span>
            <button type="button" className={`f-icon f-sound ${muted ? "" : "on"}`} aria-pressed={!muted} aria-label={muted ? geluidHint : "Geluid uit"} onClick={toggleMute}>
              <Icon name={muted ? "mute" : "volume"} />
              {muted ? <span>{geluidHint}</span> : null}
            </button>
            {/* gs ligt vast zolang de feed open is, dus gi blijft geldig: tabstop en aria-selected volgen dezelfde waarde. */}
            {gs ? (
              <div className="f-tabs" role="tablist" aria-label="Soort filmpjes">
                {gs.map((g, k) => (
                  <button key={g.id} type="button" role="tab" className="f-tab" aria-controls="feed-paneel" aria-selected={k === gi} tabIndex={k === gi ? 0 : -1} onKeyDown={tabToets} onClick={() => pickGroup(k)}>
                    {g.label}
                    <span className="tnum">{g.list.length}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <div className="feed-nav" aria-hidden="false">
          <button type="button" className="f-icon" aria-label="Vorige video" disabled={active === 0} onClick={() => go(active - 1)}>
            <Icon name="chevup" />
          </button>
          <button type="button" className="f-icon" aria-label="Volgende video" disabled={active === items.length - 1} onClick={() => go(active + 1)}>
            <Icon name="chevdown" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
