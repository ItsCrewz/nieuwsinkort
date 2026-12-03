import { useCallback, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import { herstelSwipe, type SwipeMeting } from "./swipemeting";
import { geluidMag } from "./ytstart";
import { geluidTik } from "./geluid";
import { heeftSpeelbareBron, slotVan } from "./videopool";
import { YT_ORIGIN } from "./feed-youtube";
import type { Pool } from "./feed-pool";

export type SwipePoging = { van: number; naar: number; speelde: boolean };
export type GeluidStand = { want: boolean; nativeBlocked: boolean; ytBlokAan: boolean };

// Swipe herstellen en een speler direct starten (binnen het gebaar, zodat iOS het toestaat).
export function useSwipeStart({ pool, verborgenRef, closingRef, activeRef, pausedRef, swipeStart, lopendeMeting, zichtGeneratie, soundRef, root, setBlocked }: {
  pool: Pool;
  verborgenRef: MutableRefObject<boolean>;
  closingRef: MutableRefObject<boolean>;
  activeRef: MutableRefObject<number>;
  pausedRef: MutableRefObject<boolean>;
  swipeStart: MutableRefObject<SwipePoging | null>;
  lopendeMeting: MutableRefObject<SwipeMeting | null>;
  zichtGeneratie: MutableRefObject<number>;
  soundRef: MutableRefObject<GeluidStand>;
  root: RefObject<HTMLDivElement>;
  setBlocked: Dispatch<SetStateAction<boolean>>;
}) {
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
  return { herstel, startDirect };
}
