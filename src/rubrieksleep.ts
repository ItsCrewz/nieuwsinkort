import { animeer, DUUR, rustig } from "./beweging";

type Posities = Map<HTMLElement, number>;
const SLEEPDREMPEL = 6;

export function meetRijen(lijst: HTMLUListElement): Posities | undefined {
  if (rustig()) return;
  const boven = lijst.getBoundingClientRect().top;
  return new Map(Array.from(lijst.children as HTMLCollectionOf<HTMLElement>, (rij) => [rij, rij.getBoundingClientRect().top - boven]));
}

export function animeerRijen(lijst: HTMLUListElement, posities?: Posities) {
  if (!posities) return;
  const boven = lijst.getBoundingClientRect().top;
  const easing = getComputedStyle(lijst).getPropertyValue("--ease-standaard").trim();
  const rijen = [...posities].filter(([rij]) => rij.parentElement === lijst);
  for (const [rij] of rijen) for (const animatie of rij.getAnimations()) animatie.cancel();
  const sprongen = rijen.map(([rij, oud]) => ({ rij, y: oud - (rij.getBoundingClientRect().top - boven) }));
  for (const { rij, y } of sprongen) {
    if (y) animeer(rij, [{ transform: `translateY(${y}px)` }, { transform: "none" }], { duration: DUUR[2], easing });
  }
}

export function sleepRubriek(
  greep: HTMLElement, lijst: HTMLUListElement, van: number, event: PointerEvent,
  klaar: (naar?: number, posities?: Posities) => void,
): () => void {
  const rijen = Array.from(lijst.children) as HTMLElement[];
  const rij = rijen[van];
  const { pointerId, clientY: startY } = event;
  const luister = new AbortController();
  const opties = { signal: luister.signal };
  greep.setPointerCapture(pointerId);
  for (const element of rijen) for (const animatie of element.getAnimations()) animatie.cancel();
  const greepOffset = startY - rij.getBoundingClientRect().top;
  let y = startY, naar = van, frame: number | undefined, laatsteTijd = 0;
  lijst.dataset.rubSleept = "";
  rij.dataset.rubVast = "";

  const werkBij = () => {
    // De vaste lay-outposities blijven ook tijdens de visuele verschuiving bruikbaar.
    const boven = rij.offsetTop;
    const hoogte = rij.offsetHeight;
    const doel = y - lijst.getBoundingClientRect().top - greepOffset;
    const verplaatsing = Math.max(0, Math.min(lijst.offsetHeight - hoogte, doel)) - boven;
    const midden = doel + hoogte / 2;
    naar = van;
    const verschuivingen = rijen.map((element, i) => {
      if (i === van) return verplaatsing;
      const grens = element.offsetTop + element.offsetHeight / 2;
      if (i < van && midden < grens) { naar--; return hoogte; }
      if (i > van && midden > grens) { naar++; return -hoogte; }
      return 0;
    });
    rijen.forEach((element, i) => element.style.setProperty("--rub-y", `${verschuivingen[i]}px`));
  };
  const volg = (tijd: number) => {
    const dt = laatsteTijd ? Math.min(tijd - laatsteTijd, 32) : 16;
    laatsteTijd = tijd;
    const rand = 72;
    const afstand = Math.max(0, y - window.innerHeight + rand) - Math.max(0, rand - y);
    if (afstand) window.scrollBy({ top: Math.max(-1, Math.min(1, afstand / rand)) * dt * 0.45, behavior: "instant" });
    werkBij();
    frame = requestAnimationFrame(volg);
  };
  const stop = (bewaar: boolean) => {
    if (luister.signal.aborted) return;
    const posities = bewaar && naar !== van ? meetRijen(lijst) : undefined;
    luister.abort();
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (greep.hasPointerCapture(pointerId)) greep.releasePointerCapture(pointerId);
    delete lijst.dataset.rubSleept;
    delete rij.dataset.rubVast;
    for (const element of rijen) element.style.removeProperty("--rub-y");
    klaar(bewaar ? naar : undefined, posities);
  };
  greep.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pointerId) return;
    y = e.clientY;
    if (frame === undefined && Math.abs(y - startY) >= SLEEPDREMPEL) frame = requestAnimationFrame(volg);
  }, opties);
  greep.addEventListener("pointerup", (e) => {
    if (e.pointerId !== pointerId) return;
    if (frame !== undefined) {
      y = e.clientY;
      werkBij();
    }
    stop(true);
  }, opties);
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    greep.addEventListener(type, (e) => { if (e.pointerId === pointerId) stop(false); }, opties);
  }
  window.addEventListener("blur", () => stop(false), opties);
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    stop(false);
  }, { ...opties, capture: true });
  return () => stop(false);
}
