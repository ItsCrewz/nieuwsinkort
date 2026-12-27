// Compacte bevestiging (toast) onderaan; één element voor het hele document, zonder React-state. Beweging staat in uitgesteld.css.
let el: HTMLElement | null = null;
let timer = 0;
// De live-regio moet al in de DOM staan (leeg) voordat de tekst verandert, anders kondigen schermlezers de eerste melding niet aan.
function regio(): HTMLElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (!el || !el.isConnected) {
    el = document.createElement("div");
    el.className = "melding";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  return el;
}
// Aanroepen bij het opstarten van de app (App.tsx), niet bij het importeren van de module.
export function bereidMeldingVoor() { regio(); }
export function toonMelding(tekst: string, ms = 2400) {
  const e = regio();
  if (!e) return;
  e.textContent = tekst;
  window.clearTimeout(timer);
  void e.offsetWidth; // herstart de overgang bij snel achter elkaar bewaren
  e.classList.add("zichtbaar");
  timer = window.setTimeout(() => { e.classList.remove("zichtbaar"); timer = window.setTimeout(() => { e.textContent = ""; }, 400); }, ms); // regio blijft in de toegankelijkheidsboom (geen visibility:hidden), de tekst wordt na het uitfaden gewist
}
