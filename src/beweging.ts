// Beweging: duren (gelijk aan de CSS-tokens in index.css) en de enige prefers-reduced-motion-check in JS.
export const DUUR = { 1: 120, 2: 180, 3: 240, 4: 320 } as const; // ms, = --dur-1..4
export type Overgang = "open" | "terug" | "wissel" | "thema";

/** Reduced motion aan? Zonder matchMedia: gewoon animeren. */
export const rustig = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Gedrag voor scrollTo/scrollIntoView. */
export const scrollGedrag = (): ScrollBehavior => (rustig() ? "auto" : "smooth");

const lopend = new WeakMap<Element, Animation>();

/** WAAPI-animatie (alleen transform/opacity meegeven). No-op (null) bij reduced motion, zonder el.animate, bij een weigerende animate of in een verborgen tab; gooit nooit; annuleert een lopende animatie op hetzelfde element. */
export function animeer(el: Element, frames: Keyframe[] | PropertyIndexedKeyframes, opt: KeyframeAnimationOptions = {}): Animation | null {
  if (rustig() || typeof el.animate !== "function" || (typeof document !== "undefined" && document.hidden)) return null;
  try { lopend.get(el)?.cancel(); } catch { /* een weigerende cancel mag de bediening niet blokkeren */ }
  lopend.delete(el);
  let a: Animation | undefined;
  try {
    a = el.animate(frames, { duration: DUUR[3], easing: "cubic-bezier(.05,.7,.1,1)", ...opt });
    lopend.set(el, a);
    const eigen = a;
    const klaar = () => { if (lopend.get(el) === eigen) lopend.delete(el); };
    a.addEventListener("finish", klaar);
    a.addEventListener("cancel", klaar);
    return a;
  } catch {
    // Optionele animatie: bij een weigering (extensie, browser) gewoon zonder animatie doorgaan; de inhoud blijft zichtbaar.
    if (a) { lopend.delete(el); try { a.cancel(); } catch { /* niets te doen */ } }
    return null;
  }
}

import type { Route } from "./route";

type VT = { startViewTransition?: (cb: () => void | Promise<void>) => { ready?: Promise<unknown>; finished: Promise<unknown> } };
const overgangen = new WeakMap<Element, object>();

/** Routes waarop de router geen kaartovergang doet (#1809: ook het terugveegblad hoort daar niet). */
export const routeMetKaartovergang = (view: string) => view !== "filmpjes";

export function kanOvergang(van?: Route | null, naar?: Route, veeg = false): boolean {
  if (arguments.length && (!van || !naar || veeg || ![van.view, naar.view].every(routeMetKaartovergang) || !!van.selected === !!naar.selected)) return false;
  const d = typeof document !== "undefined" ? (document as unknown as VT & Document) : null;
  return !!d && !d.hidden && !rustig() && typeof d.startViewTransition === "function" && !d.querySelector?.(".sheet-root,.menu,[role=dialog]");
}

/** Voert update uit, met een View Transition als de browser die kent en reduced motion uit staat (anders direct). `soort` komt als data-overgang op <html> voor de ::view-transition-regels. */
export async function metOvergang(update: () => void | Promise<void>, soort: Overgang = "wissel", themaknop?: HTMLButtonElement): Promise<void> {
  const d = typeof document !== "undefined" ? (document as unknown as VT & Document) : null;
  if (!d) { await update(); return; }
  const root = d.documentElement;
  const wisThema = () => {
    if (root.dataset.overgang !== "thema") return;
    root.style.removeProperty("--thema-midden");
    root.style.removeProperty("--thema-straal");
  };
  if (!kanOvergang() || !d.startViewTransition ||
    (soort === "thema" && (!themaknop || !getComputedStyle(root).getPropertyValue("--thema-duur")))) {
    wisThema();
    overgangen.delete(root);
    delete root.dataset.overgang;
    await update();
    return;
  }
  const eigenaar = {};
  overgangen.set(root, eigenaar);
  if (soort !== "thema") wisThema();
  root.dataset.overgang = soort;
  if (themaknop) {
    const { left, top, width, height } = themaknop.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const straal = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty("--thema-midden", `${x}px ${y}px`);
    root.style.setProperty("--thema-straal", `${straal}px`);
  }
  let uitgevoerd = false;
  const voerUit = () => {
    if (uitgevoerd) return;
    uitgevoerd = true;
    return update();
  };
  try {
    let overgang: ReturnType<NonNullable<VT["startViewTransition"]>>;
    try { overgang = d.startViewTransition(voerUit); }
    catch { await voerUit(); return; }
    // Een ingehaalde overgang weigert ready, ook als finished gewoon slaagt.
    void overgang.ready?.catch((fout: unknown) => {
      if (!(fout instanceof DOMException && fout.name === "AbortError")) console.error("ViewTransition ready mislukt", fout);
    });
    await overgang.finished;
  }
  catch { /* Een afgebroken overgang kan de update nog uitvoeren. */ }
  finally {
    if (overgangen.get(root) === eigenaar) {
      overgangen.delete(root);
      wisThema();
      delete root.dataset.overgang;
    }
  }
}
