import { useCallback, type MutableRefObject, type RefObject } from "react";
import type { Pool } from "./feed-pool";

// Binnen een tik/swipe (gebruikersgebaar): geluid aanzetten op de huidige video en de andere poolelementen
// één keer "vrijgeven" (play+pause met geluid), zodat iOS die straks ook met geluid laat starten. iOS
// onthoudt dat per element; niet bij elk gebaar opnieuw, dat geeft alleen play/pause-churn.
export function useUnmuteNow({ pool, root, verborgenRef, activeRef, pausedRef, vrijgegeven }: {
  pool: Pool;
  root: RefObject<HTMLDivElement>;
  verborgenRef: MutableRefObject<boolean>;
  activeRef: MutableRefObject<number>;
  pausedRef: MutableRefObject<boolean>;
  vrijgegeven: MutableRefObject<WeakSet<HTMLVideoElement>>;
}) {
  return useCallback(() => {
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
}
