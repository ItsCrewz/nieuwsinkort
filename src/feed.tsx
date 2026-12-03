// TikTok-achtige verticale feed voor Filmpjes en Dumpert.
// - Eén video per scherm, CSS scroll-snap (y mandatory); swipen, scrollen, pijltjes of J/K.
// - Alleen huidige ±1 heeft een speler; de volgende wordt vooraf geladen, de rest is alleen een poster.
// - Actieve video via IntersectionObserver (60%); die speelt (standaard zonder geluid), de rest pauzeert.
// - Voortgangsbalk via de Web Animations API op transform: loopt op de compositor, geen JS per frame.
import { bewaarMeting, herstelSwipe, swipeDoel, type SwipeMeting } from "./swipemeting";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Video } from "./types";
import { Icon } from "./icons";
import { vergrendelScroll } from "./scrollslot";
import { rustig, scrollGedrag } from "./beweging";
import { maakSluiter } from "./feedsluiten";
import { playerFor } from "./videosoort";
import { tabToets } from "./tabs";
import { negeerFeedToets } from "./scrub";
export { Scrub } from "./feed-scrub";


export { videoSlug } from "./slug";
import { videoSlug } from "./slug";
import { startIndex } from "./feedstatus";
import { bronIndexen, heeftSpeelbareBron, maakBronvrij, slotVan } from "./videopool";
import { niveauVan } from "./buffer";
import { debug as DEBUG } from "./debug";
import { DebugOverlay } from "./debug-overlay";

import { soundOn, saveSound, geluidTik, onthoudGeluidTik, volgGeluid } from "./geluid";
import { ytVerwijderBesluit, geluidMag, geluidVoorSlide } from "./ytstart";
import { YT_ORIGIN } from "./feed-youtube";
import { Slide } from "./feed-slide";
import { maakPool, type VideoMetFrames } from "./feed-pool";
export type { Bar, PlayerProps, SeekApi, SeekRef } from "./feed-bar";

// ------------------------------------------------------------- de feed
type FeedGroup = { id: string; label: string; list: Video[] };
export function Feed({
  list,
  cat,
  start,
  startGepauzeerd,
  onClose,
  groups,
  onGroup,
  zoek,
}: {
  list: Video[];
  cat: "filmpjes" | "dumpert";
  start: string | null;
  startGepauzeerd?: boolean; // hersteld bewust gepauzeerd filmpje (#1419)
  onClose: () => void;
  groups?: FeedGroup[];
  onGroup?: (id: string) => void;
  // Melding over een actieve nieuwszoekopdracht (#1317): de feed bedekt het overzicht, dus hij hoort er zelf in.
  zoek?: ReactNode;
}) {
  const gs = groups && groups.length > 1 ? groups : null;
  const [gi, setGi] = useState(() => {
    if (!gs) return 0;
    const k = gs.findIndex((g) => g.list.some((v) => videoSlug(v) === start));
    return k < 0 ? 0 : k;
  });
  const [verwijderd, setVerwijderd] = useState<ReadonlySet<string>>(() => new Set());
  const bronItems = gs ? (gs[gi]?.list ?? gs[0].list) : list;
  const items = useMemo(() => bronItems.filter((v) => !verwijderd.has(videoSlug(v))), [bronItems, verwijderd]);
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
  // want = jouw keuze (onthouden); nativeBlocked = de browser weigerde geluid op een poolvideo (Dumpert, Instagram);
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
  useEffect(() => {
    const verberg = () => {
      verborgenRef.current = true;
      zichtGeneratie.current++;
      swipeStart.current = null;
      pool.els.forEach((el) => el.pause());
      root.current?.querySelectorAll<HTMLIFrameElement>("iframe.f-yt").forEach((frame) =>
        frame.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), YT_ORIGIN)
      );
      flushSync(() => setVerborgen(true));
    };
    const toon = () => {
      if (document.hidden) return;
      verborgenRef.current = false;
      setVerborgen(false);
    };
    const zicht = () => document.hidden ? verberg() : toon();
    document.addEventListener("visibilitychange", zicht);
    window.addEventListener("pagehide", verberg);
    window.addEventListener("pageshow", toon);
    return () => {
      document.removeEventListener("visibilitychange", zicht);
      window.removeEventListener("pagehide", verberg);
      window.removeEventListener("pageshow", toon);
    };
  }, [pool]);
  // Geparkeerde pool-elementen blijven in het document (overlay, iOS-gebruiksstatus); weg als de feed sluit.
  useLayoutEffect(() => {
    const r = root.current;
    r?.appendChild(pool.park);
    return () => {
      pool.park.remove();
      pool.els.forEach((el) => maakBronvrij(el));
    };
  }, [pool]);

  // Sluiten gebeurt precies één keer (timer én animationend, dubbel tikken, herhaald Escape); timer opruimen bij verdwijnen.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [sluiter] = useState(() => maakSluiter({ rustig, start: () => setClosing(true), onClose: () => onCloseRef.current() }));
  useEffect(() => sluiter.opruimen, [sluiter]);
  const rondAf = sluiter.rondAf;
  const close = sluiter.sluit;

  const metingen = useRef<SwipeMeting[]>([]);
  const lopendeMeting = useRef<SwipeMeting | null>(null);
  const swipeStart = useRef<{ van: number; naar: number; speelde: boolean } | null>(null);
  const herstel = useCallback(() => {
    const poging = swipeStart.current;
    if (!poging) return;
    swipeStart.current = null;
    if (verborgenRef.current || closingRef.current || !herstelSwipe(poging.van, poging.naar, activeRef.current)) return;
    const volgend = pool.els[slotVan(poging.naar)];
    if (Number(volgend.closest<HTMLElement>(".fslide")?.dataset.i) === poging.naar) {
      volgend.pause();
      try { volgend.currentTime = 0; } catch {}
    }
    const huidig = pool.els[slotVan(poging.van)];
    if (poging.speelde && !pausedRef.current && Number(huidig.closest<HTMLElement>(".fslide")?.dataset.i) === poging.van) huidig.play().catch(() => {});
  }, [pool]);
  const startDirect = useCallback((i: number) => {
    if (verborgenRef.current || closingRef.current) return;
    const generatie = zichtGeneratie.current;
    const video = pool.els[slotVan(i)];
    const slide = video.closest<HTMLElement>(".fslide");
    if (!slide || Number(slide.dataset.i) !== i || !heeftSpeelbareBron(video)) return;
    // Eerst de uitgaande speler stil, dan pas de inkomende starten: nooit twee decoders tegelijk aan het spelen.
    const vorige = activeRef.current;
    const uitIframe = i !== vorige ? root.current?.querySelector<HTMLIFrameElement>(`.fslide[data-i="${vorige}"] iframe.f-yt`) : null;
    uitIframe?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), YT_ORIGIN);
    const uit = i !== vorige ? pool.els[slotVan(vorige)] : null;
    const uitSlide = uit?.closest<HTMLElement>(".fslide") ?? null;
    const uitSpeelde = !!uit && !uit.paused && Number(uitSlide?.dataset.i) === vorige;
    if (uitSpeelde) uit!.pause();
    video.muted = !geluidMag(soundRef.current.want, geluidTik(), soundRef.current.nativeBlocked);
    if (lopendeMeting.current?.slide === i && lopendeMeting.current.play === undefined) lopendeMeting.current.play = performance.now();
    video.play().catch((err: DOMException) => {
      if (err?.name === "NotAllowedError") {
        video.dataset.autoplayBlokkade = "NotAllowedError";
        if (!video.muted && !verborgenRef.current && !closingRef.current && generatie === zichtGeneratie.current) { setBlocked(true); video.muted = true; video.play().catch(() => {}); }
      }
    });
    if (i !== vorige && swipeStart.current?.naar !== i) window.setTimeout(() => {
      if (verborgenRef.current || closingRef.current || generatie !== zichtGeneratie.current || i === activeRef.current) return;
      if (video.closest<HTMLElement>(".fslide") === slide) video.pause();
      // Swipe ging niet door: de vorige speelt verder.
      if (uitIframe && activeRef.current === vorige && !pausedRef.current) uitIframe.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), YT_ORIGIN);
      if (uitSpeelde && activeRef.current === vorige && !pausedRef.current && uit!.closest<HTMLElement>(".fslide") === uitSlide) uit!.play().catch(() => {});
    }, 1500);
  }, [pool]);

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

  const ytFout = useCallback((i: number, code: unknown) => {
    const besluit = ytVerwijderBesluit(code, i, activeRef.current, items.length, richting.current);
    if (!besluit.verwijder) return;
    const s = scroller.current;
    const oudActief = activeRef.current;
    const top = s?.scrollTop ?? 0;
    const hoogte = s?.clientHeight ?? 0;
    // Bewaar ook een gedeeltelijke swipe wanneer een vooraf geladen video verdwijnt.
    const nieuwTop = i === oudActief && !aanraking.current
      ? besluit.actief * hoogte
      : top - (i * hoogte < top ? Math.min(hoogte, top - i * hoogte) : 0);
    swipeStart.current = null;
    activeRef.current = besluit.actief;
    flushSync(() => {
      setVerwijderd((oud) => new Set([...oud, videoSlug(items[i])]));
      setActive(besluit.actief);
    });
    if (s) s.scrollTop = nieuwTop;
  }, [items]);
  const ytSpeelt = useCallback(() => {}, []);

  // Start op de gekozen video, vóór de eerste paint.
  useLayoutEffect(() => {
    const s = scroller.current;
    if (s) s.scrollTop = first * s.clientHeight;
  }, [first]);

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
    if (!v || closing) return;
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

  // Binnen een tik/swipe (gebruikersgebaar): geluid aanzetten op de huidige video en de andere poolelementen
  // één keer "vrijgeven" (play+pause met geluid), zodat iOS die straks ook met geluid laat starten. iOS
  // onthoudt dat per element; niet bij elk gebaar opnieuw, dat geeft alleen play/pause-churn.
  const vrijgegeven = useRef(new WeakSet<HTMLVideoElement>());
  const unmuteNow = useCallback(() => {
    const r = root.current;
    if (!r || verborgenRef.current) return;
    const cur = r.querySelector<HTMLElement>(`.fslide[data-i="${activeRef.current}"]`);
    let huidig: HTMLVideoElement | null = null;
    pool.els.forEach((el) => {
      el.muted = false;
      if (cur?.contains(el)) {
        huidig = el;
      } else if (el.paused && el.dataset.mse !== "1" && !vrijgegeven.current.has(el)) {
        // (niet bij hls.js/MSE: daar is vrijgeven niet nodig en kan play+pause de MediaSource breken)
        vrijgegeven.current.add(el);
        const p = el.play();
        el.pause();
        p?.catch(() => {});
      }
    });
    // De huidige pas na het (gepauzeerde) vrijgeven van de andere starten.
    const h = huidig as HTMLVideoElement | null;
    if (h) {
      vrijgegeven.current.add(h);
      if (h.paused && !pausedRef.current) h.play().catch(() => {});
    }
    r.querySelectorAll<HTMLIFrameElement>('.fslide[aria-current="true"] iframe.f-yt').forEach((f) =>
      f.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "unMute", args: [] }), "https://www.youtube-nocookie.com")
    );
  }, [pool]);
  const knopEersteOp = useRef(0);
  const soundRef = useRef({ want, nativeBlocked, ytBlokAan: ytBlok.size > 0 });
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
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    const onGesture = (e: Event) => {
      if (!e.isTrusted) return;
      if (e.type === "keydown" && (e.target as HTMLElement)?.closest?.(".sv-wrap")) return;
      const eerste = !geluidTik();
      onthoudGeluidTik();
      setGetikt(true);
      const { want: w, nativeBlocked: b } = soundRef.current;
      if ((e.target as HTMLElement)?.closest?.(".f-sound")) { // die knop regelt het zelf
        // touchend/pointerup zetten de tikvlag vóór de click; onthoud dat dit de eerste tik was (niet overschrijven met false).
        if (eerste) knopEersteOp.current = Date.now();
        return;
      }
      if (e.type === "keydown" && /^m$/i.test((e as KeyboardEvent).key)) return; // M = geluid aan/uit
      if (w) {
        if (b || eerste) {
          // Geluid werd geweigerd of staat door deze tik pas aan: alle elementen (opnieuw) vrijgeven, tik pauzeert niet.
          if (b) vrijgegeven.current = new WeakSet();
          unmuteNow();
          unmutedAt.current = Date.now();
          setBlocked(false);
        } else unmuteNow(); // volgende video's blijven vrijgegeven
        ytBlokWis();
      }
    };
    let startX = 0;
    let startY = 0;
    let gestart = false;
    let meervoud = false; // een tweede vinger maakt er geen veeg naar de volgende slide van
    const touchStart = (e: TouchEvent) => {
      aanraking.current = true;
      if (e.touches.length > 1) { meervoud = true; gestart = false; herstel(); return; }
      meervoud = false;
      startX = e.touches[0]?.clientX ?? 0;
      startY = e.touches[0]?.clientY ?? 0;
      gestart = false;
    };
    const touchMove = (e: TouchEvent) => {
      if (meervoud) return;
      const t = e.touches[0] ?? e.changedTouches[0];
      const i = swipeDoel(startX, startY, t?.clientX ?? startX, t?.clientY ?? startY, swipeStart.current?.van ?? activeRef.current);
      if (gestart) { if (i === null) { gestart = false; herstel(); } return; } // werd alsnog horizontaal of keerde om
      if (i === null) return;
      richting.current = i < activeRef.current ? -1 : 1;
      if (root.current?.querySelector(`.fslide[data-i="${activeRef.current}"] iframe.f-yt`)) return;
      const video = pool.els[slotVan(i)];
      if (Number(video.closest<HTMLElement>(".fslide")?.dataset.i) !== i || !heeftSpeelbareBron(video)) return;
      gestart = true;
      const huidig = pool.els[slotVan(activeRef.current)];
      swipeStart.current = { van: activeRef.current, naar: i, speelde: !huidig.paused && Number(huidig.closest<HTMLElement>(".fslide")?.dataset.i) === activeRef.current };
      if (DEBUG) {
        const m: SwipeMeting = { slide: i, gesture: performance.now() };
        lopendeMeting.current = m;
        bewaarMeting(metingen.current, m);
        (window as unknown as { __swipeMetingen: SwipeMeting[] }).__swipeMetingen = metingen.current;
        video.addEventListener("playing", () => { m.playing ??= performance.now(); }, { once: true });
        (video as VideoMetFrames).requestVideoFrameCallback?.(() => { m.frame ??= performance.now(); });
        const poster = video.closest(".fcol")?.querySelector(".f-poster");
        if (poster?.classList.contains("weg")) m.poster = performance.now();
        else if (poster) {
          const observer = new MutationObserver(() => { if (poster.classList.contains("weg")) { m.poster = performance.now(); observer.disconnect(); } });
          observer.observe(poster, { attributes: true, attributeFilter: ["class"] });
          window.setTimeout(() => observer.disconnect(), 5000);
        }
      }
      startDirect(i);
    };
    let herstelTimer: number | undefined;
    const touchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return; // nog een vinger op het scherm
      aanraking.current = false;
      const t = e.changedTouches[0];
      const doel = meervoud ? null : swipeDoel(startX, startY, t?.clientX ?? startX, t?.clientY ?? startY, swipeStart.current?.van ?? activeRef.current);
      meervoud = false;
      if (doel === null || (swipeStart.current && doel !== swipeStart.current.naar)) herstel();
      if (doel !== null) startDirect(doel);
      window.clearTimeout(herstelTimer);
      herstelTimer = window.setTimeout(herstel, 1500);
    };
    const touchCancel = () => { aanraking.current = false; meervoud = false; gestart = false; herstel(); };
    const scrollEnd = () => herstel();
    r.addEventListener("touchstart", touchStart, { passive: true });
    r.addEventListener("touchmove", touchMove, { passive: true });
    r.addEventListener("touchend", touchEnd, { passive: true });
    r.addEventListener("touchcancel", touchCancel, { passive: true });
    scroller.current?.addEventListener("scrollend", scrollEnd);
    const types = ["touchend", "pointerup", "click"];
    types.forEach((t) => r.addEventListener(t, onGesture, { capture: true, passive: true }));
    window.addEventListener("keydown", onGesture, { capture: true, passive: true });
    return () => {
      r.removeEventListener("touchstart", touchStart);
      r.removeEventListener("touchmove", touchMove);
      r.removeEventListener("touchend", touchEnd);
      r.removeEventListener("touchcancel", touchCancel);
      scroller.current?.removeEventListener("scrollend", scrollEnd);
      window.clearTimeout(herstelTimer);
      types.forEach((t) => r.removeEventListener(t, onGesture, { capture: true }));
      window.removeEventListener("keydown", onGesture, { capture: true });
    };
  }, [unmuteNow, startDirect, ytBlokWis, herstel]);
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
  const label = cat === "dumpert" ? "Dumpert" : gs ? gs[gi].label : "Filmpjes";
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
          if (e.target === root.current && closing) rondAf();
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
              onYtFout={ytFout}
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
            {zoek}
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
