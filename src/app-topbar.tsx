import { useEffect, useRef, type ReactNode } from "react";
import type { Theme } from "./app-thema";
import { Icon } from "./icons";

// Kopbalk weg bij omlaag scrollen, terug bij omhoog (alleen een attribuut op <html>: transform in CSS, dus geen layout-sprong).
function useKopVerberg() {
  useEffect(() => {
    const el = document.documentElement;
    const mobiel = window.matchMedia("(max-width: 1020px)");
    let y0 = window.scrollY, wacht = 0;
    const loop = () => {
      wacht = 0;
      const y = Math.max(0, window.scrollY), d = y - y0;
      if (y < 80 || d < -6) {
        if (el.dataset.balk) delete el.dataset.balk;
      } else if (d > 6 && !el.dataset.balk && !document.querySelector(".leesinstellingen[open],.wx[data-open]")) el.dataset.balk = "weg";
      if (Math.abs(d) > 6) y0 = y;
    };
    const scroll = () => { if (mobiel.matches) wacht ||= requestAnimationFrame(loop); };
    const toon = (e: Event) => { if ((e.target as Element).closest?.(".topbar,.nf-tabs")) delete el.dataset.balk; };
    const reset = () => {
      cancelAnimationFrame(wacht);
      wacht = 0;
      delete el.dataset.balk;
      y0 = window.scrollY;
    };
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("hashchange", reset);
    mobiel.addEventListener("change", reset);
    document.addEventListener("focusin", toon);
    // Een open leesmenu sluit bij een tik ernaast (anders blijft de kopbalk eeuwig staan).
    const buiten = (e: PointerEvent) => { const d = document.querySelector<HTMLDetailsElement>(".leesinstellingen[open]"); if (d && !d.contains(e.target as Node)) d.open = false; };
    document.addEventListener("pointerdown", buiten);
    return () => {
      document.removeEventListener("pointerdown", buiten);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("hashchange", reset);
      mobiel.removeEventListener("change", reset);
      document.removeEventListener("focusin", toon);
      reset();
    };
  }, []);
}

export function TopBar({
  theme,
  onTheme,
  bionic,
  onBionic,
  onHome,
  onSources,
  filtered,
  zoeken,
  weer,
  filters,
}: {
  filters?: boolean;
  zoeken?: ReactNode;
  weer?: ReactNode;
  theme: Theme;
  onTheme: (knop: HTMLButtonElement) => void;
  bionic: boolean;
  onBionic: (v: boolean) => void;
  onHome: () => void;
  onSources: () => void;
  filtered: number;
}) {
  const vorigFiltered = useRef(filtered);
  const pop = vorigFiltered.current !== filtered;
  useEffect(() => { vorigFiltered.current = filtered; });
  useKopVerberg();
  return (
    <header className="topbar">
      <div className="bar">
        <a
          className="brand"
          href="#/"
          aria-label="Nieuws in Kort, naar de voorpagina"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          Nieuws in Kort<span className="brand-punt" aria-hidden="true">.</span>
        </a>
        <div className="ctrls">
            {weer}
          {/* Directe knoppen (één klik, geen menu): thema en Bionic reader. Stabiel label + aria-pressed; de staat zit in het icoon en de achtergrond. */}
          <button type="button" className="iconbtn tema" data-actief={theme} aria-pressed={theme === "dark"} aria-label="Donkere modus" title={theme === "dark" ? "Donkere modus aan: klik voor licht" : "Schakel naar donkere modus"} onClick={(e) => onTheme(e.currentTarget)}>
            <span className="tm"><Icon name="sun" className="tm-zon" /><Icon name="moon" className="tm-maan" /></span>
          </button>
          <button type="button" className="iconbtn bionic-knop" aria-pressed={bionic} aria-label="Bionic reader (focuslezen)" title={bionic ? "Bionic reader aan: klik om uit te zetten" : "Bionic reader: het begin van elk woord vet, zodat je sneller leest"} onClick={() => onBionic(!bionic)}>
            <Icon name="bionic" />
          </button>
          <details className="leesinstellingen" onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label="Leesinstellingen" title="Leesinstellingen"><Icon name="sliders" /></summary><div className="leesmenu">
          <button
            type="button"
            className={`srcbtn ${filtered ? "has" : ""}`}
            onClick={onSources}
            aria-haspopup="dialog"
            aria-label={filtered ? `Bronnen: ${filtered} uit` : "Bronnen"}
            title="Bronnen kiezen"
          >
            <Icon name="sliders" />
            <span className="srcbtn-l">Bronnen</span>
            {filtered ? <span key={filtered} className={`badge tnum${pop ? " pop" : ""}`}>{filtered}</span> : null}
          </button>
          {filters && <button type="button" className="srcbtn" onClick={() => document.querySelector<HTMLButtonElement>(".fpill")?.click()}><Icon name="sliders" />Filters</button>}
          </div></details>
          {zoeken}
        </div>
      </div>
    </header>
  );
}

