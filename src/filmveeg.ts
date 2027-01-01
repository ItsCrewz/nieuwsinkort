// Terugvegen uit de mobiele filmpjesfeed: de miniatuur volgt de vinger en landt op haar kaart in het overzicht erachter.
// De speler zelf beweegt niet (een verschoven iframe of video kan op iOS bevriezen); hij vervaagt zolang de veeg duurt.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { animeer, DUUR, rustig } from "./beweging";
import { filmPositie, kaartZichtbaar } from "./filmreis";
import { meetZonderScrollslot } from "./scrollslot";
import { besluit, magStarten, recenteSnelheid, sluit, type Punt } from "./terugvegen";

const KRIMP = 0.45; // zoveel kleiner is het beeld als de vinger de hele breedte heeft afgelegd
const MEE = 0.7; // verticaal volgt het beeld de vinger gedempt
const EIGEN = "a[href], input, dialog, .f-btn, .f-icon, .f-tab, .f-scrub, .sv-wrap, [role=slider]";

export type FilmVeeg = { land: () => { klaar: Promise<unknown>; opruimen: () => void } | undefined };
type Bron = { speler: HTMLElement | null | undefined; kaart: HTMLImageElement | null | undefined; thumb: string | undefined };

/** Loopt er een veeg (of landt hij), dan laten de verticale feedgebaren die aanraking met rust. */
export const veegtFilm = (laag: HTMLElement | null) => /^(veeg|terug)$/.test(laag?.dataset.filmReis ?? "");

export function useFilmVeeg(laag: RefObject<HTMLElement>, bron: () => Bron, onClose: () => void) {
  const veeg = useRef<FilmVeeg>();
  const nu = useRef({ bron, onClose });
  nu.current = { bron, onClose };
  useLayoutEffect(() => luisterFilmVeeg(laag, nu, veeg), [laag]);
  return veeg;
}

function luisterFilmVeeg(laag: RefObject<HTMLElement>, nu: { current: { bron: () => Bron; onClose: () => void } }, veeg: { current: FilmVeeg | undefined }) {
  let stand: "uit" | "wacht" | "veeg" | "sluit" = "uit";
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, dy = 0, frame = 0, hoogte = 0, punten: Punt[] = [];
  let beeld: HTMLImageElement | undefined, doel = {} as DOMRect, b: Bron | undefined, terugveer: Animation | null = null, doek: Animation | null = null, slot: string | null = null;
  let scrollVoor: number | undefined;
  const delen = () => [...(laag.current?.querySelectorAll<HTMLElement>(":scope > .feed-scroll, :scope > .feed-top") ?? [])];
  const stopFrame = () => { cancelAnimationFrame(frame); frame = 0; };
  const deel = () => Math.min(1, Math.max(0, dx) / (window.innerWidth || 1));
  const vlak = () => {
    const s = 1 - KRIMP * deel();
    return new DOMRect(x0 + Math.max(0, dx) + (doel.x - x0) * s, y0 + dy * MEE + (doel.y - y0) * s, doel.width * s, doel.height * s);
  };
  const positie = (r: DOMRect, hoek: number) => filmPositie(doel.width, hoogte, r, hoek);
  const teken = () => {
    if (!beeld || !laag.current) return;
    Object.assign(beeld.style, positie(vlak(), 24 * Math.min(1, deel() * 6)));
    laag.current.style.background = `rgb(0 0 0 / ${1 - 0.55 * Math.min(1, deel() * 1.6)})`;
  };
  const ruimOp = () => {
    stopFrame();
    terugveer?.cancel();
    terugveer = null;
    doek?.cancel();
    doek = null;
    stand = "uit";
    beeld?.remove();
    beeld = undefined;
    if (b?.kaart) b.kaart.style.visibility = "";
    if (scrollVoor !== undefined) window.scrollTo({ top: scrollVoor, behavior: "instant" });
    scrollVoor = undefined;
    if (slot !== null && document.body.style.overflow === "clip") document.body.style.overflow = slot;
    slot = null;
    veeg.current = undefined;
    for (const e of delen()) { e.style.opacity = ""; e.style.transition = ""; }
    if (laag.current && veegtFilm(laag.current)) { laag.current.dataset.filmReis = "geopend"; laag.current.style.background = ""; }
  };
  const pak = () => {
    const e = laag.current;
    b = nu.current.bron();
    const r = b.speler?.getBoundingClientRect();
    if (!e || !r?.width || !r.height) return false;
    const src = b.kaart?.currentSrc || b.kaart?.src || b.thumb;
    if (!src) return true;
    doel = r;
    // De kaart van het bekeken filmpje komt achter de nog dekkende laag in beeld, zodat het beeld altijd thuis kan landen.
    const { kaart } = b;
    // Het scrollslot maakt van body een scrolcontainer, waardoor de plakkende balken wegvallen; met clip blijven ze zichtbaar achter het beeld.
    slot = document.body.style.overflow;
    document.body.style.overflow = "clip";
    if (kaart) meetZonderScrollslot(() => {
      if (kaartZichtbaar(kaart)) return;
      scrollVoor = window.scrollY;
      kaart.scrollIntoView({ block: "center", behavior: "instant" });
    });
    hoogte = r.width * (kaart?.naturalWidth ? kaart.naturalHeight / kaart.naturalWidth : 3 / 4);
    beeld = new Image();
    beeld.className = "film-reis";
    beeld.alt = "";
    beeld.setAttribute("aria-hidden", "true");
    beeld.referrerPolicy = "no-referrer";
    beeld.src = src;
    Object.assign(beeld.style, { background: "#111", objectFit: "cover", width: `${r.width}px`, height: `${hoogte}px` });
    e.append(beeld);
    if (kaart) kaart.style.visibility = "hidden"; // niet dubbel in beeld: het plaatje is nu onder de vinger
    animeer(beeld, [{ opacity: 0 }, { opacity: 1 }], { duration: DUUR[1] });
    for (const d of delen()) { d.style.transition = "opacity var(--dur-2)"; d.style.opacity = "0"; }
    veeg.current = { land };
    return true;
  };
  const land = () => {
    const e = laag.current;
    if (!beeld || !e) return undefined;
    stopFrame();
    terugveer?.cancel();
    terugveer = null;
    scrollVoor = undefined;
    stand = "sluit";
    e.dataset.filmReis = "terug";
    const duim = b?.kaart;
    const kaart = duim && meetZonderScrollslot(() => kaartZichtbaar(duim)) ? duim.parentElement : null;
    const van = vlak();
    const naar = (kaart && meetZonderScrollslot(() => kaart.getBoundingClientRect())) ?? new DOMRect(van.x + window.innerWidth * 0.4, van.y, van.width * 0.9, van.height * 0.9);
    const hoek = kaart ? parseFloat(getComputedStyle(kaart).borderTopLeftRadius) || 0 : 24;
    const opties: KeyframeAnimationOptions = { duration: DUUR[4], easing: "cubic-bezier(.2,0,0,1)", fill: "both" };
    doek = animeer(e, [{ background: e.style.background }, { background: "rgb(0 0 0 / 0)" }], opties);
    const a = animeer(beeld, [{ ...positie(van, 24), opacity: 1 }, { ...positie(naar, hoek), opacity: kaart ? 1 : 0 }], opties);
    return a ? { klaar: a.finished, opruimen: () => { a.cancel(); ruimOp(); } } : undefined;
  };
  // Te kort geveegd: het beeld veert terug op de speler, die daarna weer verschijnt.
  const veer = () => {
    stopFrame();
    stand = "uit";
    if (!beeld || !laag.current) return ruimOp();
    const opties: KeyframeAnimationOptions = { duration: DUUR[3], easing: "cubic-bezier(.05,.7,.1,1)", fill: "both" };
    const a = terugveer = animeer(beeld, [positie(vlak(), 24), positie(doel, 0)], opties);
    laag.current.style.background = "";
    for (const d of delen()) d.style.opacity = "";
    if (!a) return ruimOp();
    void a.finished.then(() => { if (terugveer === a) ruimOp(); }, () => {});
  };
  const start = (ev: TouchEvent) => {
    if (stand === "sluit") return;
    if (stand === "veeg") { veer(); return; } // tweede vinger
    if (terugveer) ruimOp();
    stand = "uit";
    const t = ev.touches[0];
    const op = ev.target instanceof Element ? ev.target : null;
    if (ev.touches.length !== 1 || !t || (window.visualViewport?.scale ?? 1) > 1 || !magStarten(t.clientX)) return;
    if (!op || !laag.current?.contains(op) || op.closest(EIGEN) || laag.current.classList.contains("out") || laag.current.dataset.filmReis === "heen") return;
    x0 = t.clientX; y0 = t.clientY; t0 = ev.timeStamp; dx = dy = 0; punten = [{ dx: 0, t: t0 }]; stand = "wacht";
  };
  const beweeg = (ev: TouchEvent) => {
    if (stand !== "wacht" && stand !== "veeg") return;
    const t = ev.touches[0];
    if (!t || ev.touches.length !== 1) { if (stand === "veeg") veer(); stand = "uit"; return; }
    dx = t.clientX - x0;
    dy = t.clientY - y0;
    punten.push({ dx, t: ev.timeStamp });
    if (punten.length > 12) punten.shift();
    if (stand === "wacht") {
      const keuze = besluit(dx, dy);
      if (keuze === "wacht") return;
      stand = keuze === "veeg" && (rustig() || pak()) ? "veeg" : "uit";
      if (stand === "uit") return;
      if (laag.current) laag.current.dataset.filmReis = "veeg";
    }
    if (ev.cancelable) ev.preventDefault();
    if (beeld && !frame) frame = requestAnimationFrame(() => { frame = 0; teken(); });
  };
  const eind = (ev: TouchEvent) => {
    if (stand === "wacht") stand = "uit";
    if (stand !== "veeg") return;
    const dicht = ev.type !== "touchcancel" && sluit(dx, window.innerWidth, ev.timeStamp - t0, recenteSnelheid(punten, ev.timeStamp));
    if (!dicht) { veer(); return; }
    stopFrame();
    stand = "sluit";
    nu.current.onClose(); // de sluiter vraagt zelf om land() en rondt daarna één keer af
  };
  document.addEventListener("touchstart", start, { passive: true, capture: true });
  document.addEventListener("touchmove", beweeg, { passive: false, capture: true });
  document.addEventListener("touchend", eind, { passive: true, capture: true });
  document.addEventListener("touchcancel", eind, { passive: true, capture: true });
  return () => {
    document.removeEventListener("touchstart", start, { capture: true });
    document.removeEventListener("touchmove", beweeg, { capture: true });
    document.removeEventListener("touchend", eind, { capture: true });
    document.removeEventListener("touchcancel", eind, { capture: true });
    ruimOp();
  };
}
