// Compacte bevestiging (toast) onderaan; één element voor het hele document, zonder React-state. Beweging staat in uitgesteld.css.
let el: HTMLElement | null = null;
let timer = 0;
export function toonMelding(tekst: string, ms = 2400) {
  if (typeof document === "undefined") return;
  if (!el || !el.isConnected) {
    el = document.createElement("div");
    el.className = "melding";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = tekst;
  window.clearTimeout(timer);
  void el.offsetWidth; // herstart de overgang bij snel achter elkaar bewaren
  el.classList.add("zichtbaar");
  timer = window.setTimeout(() => el?.classList.remove("zichtbaar"), ms);
}
