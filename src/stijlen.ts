// Laadt de uitgestelde CSS voor een lazy view (#/rubrieken, artikelpagina) en wacht erop, zodat een deeplink zonder flits opent.
// Mislukt de CSS (netwerk, blokkade), dan blijft de view bruikbaar: een compacte noodstijl geeft de indeling.
const NOOD = ".rub-pagina{display:flex;flex-direction:column;gap:16px;max-width:720px}.rub-seg{display:flex;gap:2px}.rub-seg button{flex:1;min-height:44px}.rub-lijst{display:flex;flex-direction:column}.rub-rij{display:flex;align-items:center;border-bottom:1px solid var(--line)}.rub-link{flex:1;min-width:0;display:flex;align-items:center;gap:12px;min-height:64px}.rub-pict{width:44px;height:44px;display:grid;place-items:center}.rub-pict svg{fill:none;stroke:currentColor;stroke-width:1.75}.rub-tekst{flex:1;min-width:0;display:flex;flex-direction:column}.rub-ster,.rub-volgorde button{width:44px;height:44px}.rub-volgorde{display:flex}.rub-greep{display:none}.rub-raster{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr))}.rub-kaart{position:relative;border:1px solid var(--line);border-radius:12px}.d-top{display:flex;align-items:center;justify-content:space-between}.d-acties .deel-knop{position:relative;right:auto;bottom:auto;width:44px;height:44px;box-shadow:none;background:transparent;border:0}"

export function noodStijl(doc: Document = document): void {
  if (doc.querySelector("style[data-noodstijl]")) return;
  const s = doc.createElement("style");
  s.setAttribute("data-noodstijl", "");
  s.textContent = NOOD;
  doc.head.appendChild(s);
}

// try/await (geen .then op de import): Vite bundelt de CSS-preload in de import zelf; een laadfout moet buiten die aanroep worden afgevangen.
export async function laadStijlen(): Promise<void> {
  try { await import("./uitgesteld.css"); } catch { noodStijl(); return; }
  // Vites preload-cache resolvet ook na een eerdere laadfout (bijv. het idle-pad in main.tsx) zonder CSS: controleer of de link echt een sheet heeft.
  for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) if (/uitgesteld/.test(l.href) && !l.sheet) { noodStijl(); break; }
}
