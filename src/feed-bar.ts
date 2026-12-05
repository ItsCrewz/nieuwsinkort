import { useCallback, useRef } from "react";
import { rustig } from "./beweging";
import type { Video } from "./types";

// ------------------------------------------------------------- voortgangsbalk
export type Bar = { set: (cur: number, dur: number, playing: boolean) => void; stop: () => void };
export function useBar(ref: React.RefObject<HTMLElement>): Bar {
  const anim = useRef<Animation | null>(null);
  const set = useCallback(
    (cur: number, dur: number, playing: boolean) => {
      const el = ref.current;
      if (!el || !(dur > 0) || !isFinite(dur)) return;
      const p = Math.min(1, Math.max(0, cur / dur));
      anim.current?.cancel();
      // Reduced motion: de balk is statisch (geen animatie of transitie); hij springt naar de stand bij elke melding van de speler.
      if (!playing || rustig() || !el.animate) {
        el.style.transform = `scaleX(${p})`;
        anim.current = null;
        return;
      }
      el.style.transform = "";
      anim.current = el.animate([{ transform: `scaleX(${p})` }, { transform: "scaleX(1)" }], {
        duration: Math.max(0, (dur - cur) * 1000),
        easing: "linear",
        fill: "forwards",
      });
    },
    [ref]
  );
  const stop = useCallback(() => {
    anim.current?.pause();
  }, []);
  return { set, stop };
}

// Doorspoelen: de speler meldt zich hier aan, de balk onderaan stuurt hem aan.
export type SeekApi = { dur: () => number; cur: () => number; seek: (t: number) => void };
export type SeekRef = React.MutableRefObject<SeekApi | null>;

export type PlayerProps = {
  v: Video;
  seek: SeekRef;
  active: boolean;
  preload: number; // 0 = niet, 1 = de volgende, 2 = +2 / -1
  paused: boolean;
  muted: boolean;
  bar: Bar;
  onFail: () => void;
  onAutoplayBlocked: () => void;
  /** Er is echt beeld (poster mag weg) of niet meer (poster terug). */
  onBeeld: (beeld: boolean) => void;
};
