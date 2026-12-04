import { useEffect, useLayoutEffect, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { maakBronvrij } from "./videopool";
import { YT_ORIGIN } from "./feed-youtube";
import type { Pool } from "./feed-pool";
import type { SwipePoging } from "./feed-swipe";

// Zichtbaarheid van de pagina: bij verbergen alles pauzeren; de geparkeerde pool-elementen hangen in de feed.
export function useFeedZicht({ pool, root, verborgenRef, zichtGeneratie, swipeStart, setVerborgen }: {
  pool: Pool;
  root: RefObject<HTMLDivElement>;
  verborgenRef: MutableRefObject<boolean>;
  zichtGeneratie: MutableRefObject<number>;
  swipeStart: MutableRefObject<SwipePoging | null>;
  setVerborgen: Dispatch<SetStateAction<boolean>>;
}) {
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
}
