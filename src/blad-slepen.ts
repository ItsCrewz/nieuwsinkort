import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { animeer, DUUR, rustig } from "./beweging";

const mobiel = () => window.matchMedia("(max-width:640px)").matches;
const schuif = (y: number) => `translateY(${y}px)`;
const stand = (el: HTMLElement) => {
  const { transform } = getComputedStyle(el);
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
};
const dim = (y: number, hoogte: number) => Math.max(0, 1 - y / hoogte);

type Maat = {
  start: number;
  hoogte: number;
  halve: number | null;
};

type Trek = {
  id: number;
  begin: number;
  maat: Maat | null;
  y: number;
  tijd: number;
  snelheid: number;
  frame: number;
};

/** De beweging gebruikt transform; na het vastklikken krijgt ook de lijst de halve hoogte. */
export function useBladSlepen(panel: RefObject<HTMLDivElement>, scrim: RefObject<HTMLButtonElement>) {
  const trek = useRef<Trek | null>(null);
  const veer = useRef<Animation | null>(null);
  const dimVeer = useRef<Animation | null>(null);
  const half = useRef(false);
  const lijststand = useRef<{ lijst: HTMLElement; boven: number } | null>(null);

  const stop = useRef(() => {
    if (trek.current?.frame) cancelAnimationFrame(trek.current.frame);
    trek.current = null;
    veer.current?.cancel();
    veer.current = null;
    dimVeer.current?.cancel();
    dimVeer.current = null;
  }).current;
  useEffect(() => stop, [stop]);

  const sluitTrek = useRef(() => {
    const el = panel.current, doek = scrim.current;
    if (el && doek && mobiel()) {
      // De sluitanimatie begint op de huidige plek, ook tijdens openen of vastklikken.
      const y = stand(el), opacity = getComputedStyle(doek).opacity;
      stop();
      el.style.setProperty("--sh-trek", `${y}px`);
      doek.style.setProperty("--sh-dim", opacity);
    }
  }).current;

  const begin = (e: PointerEvent<HTMLDivElement>, sluitBezig: boolean) => {
    const el = panel.current, doek = scrim.current;
    if (!el || !doek || sluitBezig || trek.current || !mobiel() || !e.isPrimary || e.button !== 0 ||
      (e.target as Element).closest("button,a,input,select,textarea")) return;

    // WebKit kan anders tekst verslepen en de pointerup onderscheppen.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    trek.current = {
      id: e.pointerId, begin: e.clientY, maat: null,
      y: e.clientY, tijd: e.timeStamp, snelheid: 0, frame: 0,
    };
  };

  const pakBlad = (el: HTMLElement, doek: HTMLElement, kop: HTMLElement): Maat => {
    const boven = el.getBoundingClientRect().top, opacity = getComputedStyle(doek).opacity;
    const lijst = el.querySelector<HTMLElement>(".sh-body");
    if (lijst && el.classList.contains("half")) lijststand.current = { lijst, boven: lijst.scrollTop };
    veer.current = null;
    dimVeer.current = null;
    el.getAnimations().forEach((a) => a.cancel());
    doek.getAnimations().forEach((a) => a.cancel());
    el.style.removeProperty("--sh-trek");
    el.classList.remove("half");
    const { top, height } = el.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const minimum = kop.getBoundingClientRect().height + 7 * rem;
    const halveHoogte = Math.max(el.parentElement!.getBoundingClientRect().height / 2, minimum);
    el.style.setProperty("--sh-min-half", `${minimum}px`);
    const start = Math.max(0, boven - top);
    el.style.setProperty("--sh-trek", `${start}px`);
    doek.style.setProperty("--sh-dim", opacity);
    // Houd ruimte over voor de lijst en bied de tussenstand aan als de afstand merkbaar is.
    const verschil = height - halveHoogte;
    return { start, hoogte: height, halve: verschil >= 30 ? verschil : null };
  };

  const positie = (maat: Maat, dy: number) => Math.min(maat.hoogte, Math.max(0, maat.start + dy));
  const toon = (el: HTMLElement, doek: HTMLElement, maat: Maat, y: number) => {
    el.style.setProperty("--sh-trek", `${y}px`);
    doek.style.setProperty("--sh-dim", String(dim(y, maat.hoogte)));
  };
  const volg = (e: PointerEvent<HTMLDivElement>) => {
    const t = trek.current, el = panel.current, doek = scrim.current;
    if (!t || !el || !doek || t.id !== e.pointerId) return;
    // Een tik laat de openingsanimatie, stand en scrollpositie ongemoeid.
    if (!t.maat && Math.abs(e.clientY - t.begin) < 6) return;
    const maat = t.maat ??= pakBlad(el, doek, e.currentTarget);
    if (e.clientY !== t.y) {
      t.snelheid = (e.clientY - t.y) / Math.max(1, e.timeStamp - t.tijd);
      t.y = e.clientY;
      t.tijd = e.timeStamp;
    }
    if (!t.frame && !rustig()) t.frame = requestAnimationFrame(() => {
      t.frame = 0;
      toon(el, doek, maat, positie(maat, t.y - t.begin));
    });
  };

  const eind = (e: PointerEvent<HTMLDivElement>, close?: () => void) => {
    const t = trek.current, el = panel.current, doek = scrim.current;
    if (!t || !el || !doek || t.id !== e.pointerId) return;
    const maat = t.maat;
    if (!maat) {
      trek.current = null;
      return;
    }
    stop();
    const dy = e.clientY - t.begin;
    const y = positie(maat, close ? dy : t.y - t.begin);
    const snelOmlaag = dy >= 32 && e.timeStamp - t.tijd <= 100 && t.snelheid >= 0.65;
    const tussen = maat.halve ?? 0;
    const diepOmlaag = dy > Math.max(0, tussen - maat.start) + (maat.hoogte - tussen) * 0.35;
    if (close && (snelOmlaag || diepOmlaag)) {
      if (!rustig()) toon(el, doek, maat, y);
      close();
      return;
    }

    if (maat.halve === null) half.current = false;
    else if (close) half.current = y > tussen / 2;
    const doel = half.current ? tussen : 0;
    const nu = stand(el), opacity = getComputedStyle(doek).opacity;
    toon(el, doek, maat, doel);
    const klaar = () => {
      el.classList.toggle("half", half.current);
      el.style.removeProperty("--sh-trek");
      if (lijststand.current) {
        const { lijst, boven } = lijststand.current;
        if (half.current) lijst.scrollTop = boven;
        lijststand.current = null;
      }
    };
    if (nu === doel) { klaar(); return; }
    const opties = { duration: DUUR[2], easing: getComputedStyle(el).getPropertyValue("--ease-standaard").trim() };
    dimVeer.current = animeer(doek, [{ opacity }, { opacity: dim(doel, maat.hoogte) }], opties);
    const animatie = animeer(el, [{ transform: schuif(nu) }, { transform: schuif(doel) }], opties);
    veer.current = animatie;
    if (animatie) animatie.onfinish = () => {
      if (veer.current !== animatie) return;
      veer.current = null;
      klaar();
    };
    else klaar();
  };

  return {
    sluitTrek,
    sleepkop: (close: () => void, sluitBezig: () => boolean) => ({
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => begin(e, sluitBezig()),
      onPointerMove: volg,
      onPointerUp: (e: PointerEvent<HTMLDivElement>) => eind(e, close),
      onPointerCancel: (e: PointerEvent<HTMLDivElement>) => eind(e),
      onLostPointerCapture: (e: PointerEvent<HTMLDivElement>) => eind(e),
    }),
  };
}
