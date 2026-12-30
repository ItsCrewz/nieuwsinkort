import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { animeer, rustig } from "./beweging";

// Het onderblad volgt de greep via één transform per frame.
export function useBladSlepen(panel: RefObject<HTMLDivElement>) {
  const trek = useRef<{ id: number; begin: number; start: number; afstand: number; getoond: number; frame: number } | null>(null);
  const terugveer = useRef<Animation | null>(null);
  const pakAnimatie = (el: HTMLElement, animatie = terugveer.current) => {
    if (!animatie) return 0;
    const transform = getComputedStyle(el).transform;
    animatie.cancel();
    terugveer.current = null;
    return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
  };
  const sluitTrek = useRef(() => {
    const t = trek.current, el = panel.current;
    if (el && (t || terugveer.current)) {
      const getoond = t?.getoond ?? pakAnimatie(el);
      trek.current = null;
      if (t?.frame) cancelAnimationFrame(t.frame);
      el.style.removeProperty("transform");
      el.style.setProperty("--sh-trek", `${getoond}px`);
    }
  }).current;
  const beginTrek = (e: PointerEvent<HTMLSpanElement>, sluitBezig: boolean) => {
    const el = panel.current;
    if (!el || trek.current || !e.isPrimary || e.button !== 0 || sluitBezig) return;
    const start = pakAnimatie(el, terugveer.current ?? el.getAnimations?.()[0]);
    if (start) el.style.transform = `translateY(${start}px)`;
    e.currentTarget.setPointerCapture(e.pointerId);
    trek.current = { id: e.pointerId, begin: e.clientY, start, afstand: start, getoond: start, frame: 0 };
  };
  const volgTrek = (e: PointerEvent<HTMLSpanElement>) => {
    const t = trek.current;
    if (!t || t.id !== e.pointerId) return;
    t.afstand = Math.max(0, t.start + e.clientY - t.begin);
    if (!t.frame && !rustig()) t.frame = requestAnimationFrame(() => {
      t.frame = 0;
      t.getoond = t.afstand;
      panel.current?.style.setProperty("transform", `translateY(${t.getoond}px)`);
    });
  };
  const eindTrek = (e: PointerEvent<HTMLSpanElement>, close?: () => void) => {
    const t = trek.current, el = panel.current;
    if (!t || t.id !== e.pointerId) return;
    if (close && e.type === "pointerup" && e.clientY - t.begin >= 80) { close(); return; }
    trek.current = null;
    if (t.frame) cancelAnimationFrame(t.frame);
    if (!el) return;
    el.style.removeProperty("transform");
    if (t.getoond) terugveer.current = animeer(el, [{ transform: `translateY(${t.getoond}px)` }, { transform: "none" }]);
  };
  useEffect(() => () => {
    if (trek.current?.frame) cancelAnimationFrame(trek.current.frame);
    trek.current = null;
    terugveer.current?.cancel();
    terugveer.current = null;
  }, []);
  return {
    sluitTrek,
    sleepgreep: (close: () => void, sluitBezig: () => boolean) => ({
      onPointerDown: (e: PointerEvent<HTMLSpanElement>) => beginTrek(e, sluitBezig()),
      onPointerMove: volgTrek,
      onPointerUp: (e: PointerEvent<HTMLSpanElement>) => eindTrek(e, close),
      onPointerCancel: (e: PointerEvent<HTMLSpanElement>) => eindTrek(e),
      onLostPointerCapture: (e: PointerEvent<HTMLSpanElement>) => eindTrek(e),
    }),
  };
}
