import { useEffect, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import { bewaarMeting, swipeDoel, type SwipeMeting } from "./swipemeting";
import { geluidTik, onthoudGeluidTik } from "./geluid";
import { heeftSpeelbareBron, slotVan } from "./videopool";
import { debug as DEBUG } from "./debug";
import type { Pool, VideoMetFrames } from "./feed-pool";
import { veegtFilm } from "./filmveeg";
import type { GeluidStand, SwipePoging } from "./feed-swipe";

// Gebaren op de feed: een eerste tik geeft geluid vrij, en swipes starten de volgende speler direct.
export function useFeedGebaren({ root, scroller, pool, activeRef, richting, aanraking, swipeStart, lopendeMeting, metingen, soundRef, knopEersteOp, vrijgegeven, unmutedAt, setGetikt, setBlocked, unmuteNow, startDirect, ytBlokWis, herstel }: {
  root: RefObject<HTMLDivElement>;
  scroller: RefObject<HTMLDivElement>;
  pool: Pool;
  activeRef: MutableRefObject<number>;
  richting: MutableRefObject<-1 | 1>;
  aanraking: MutableRefObject<boolean>;
  swipeStart: MutableRefObject<SwipePoging | null>;
  lopendeMeting: MutableRefObject<SwipeMeting | null>;
  metingen: MutableRefObject<SwipeMeting[]>;
  soundRef: MutableRefObject<GeluidStand>;
  knopEersteOp: MutableRefObject<number>;
  vrijgegeven: MutableRefObject<WeakSet<HTMLVideoElement>>;
  unmutedAt: MutableRefObject<number>;
  setGetikt: Dispatch<SetStateAction<boolean>>;
  setBlocked: Dispatch<SetStateAction<boolean>>;
  unmuteNow: () => void;
  startDirect: (i: number) => void;
  ytBlokWis: () => void;
  herstel: () => void;
}) {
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
      if (meervoud || veegtFilm(r)) return;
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
      const doel = meervoud || veegtFilm(r) ? null : swipeDoel(startX, startY, t?.clientX ?? startX, t?.clientY ?? startY, swipeStart.current?.van ?? activeRef.current);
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
}
