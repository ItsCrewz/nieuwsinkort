import { useState, type ReactNode } from "react";
import { rustig } from "./beweging";
import { IconSprite } from "./icons";
import { debug } from "./debug";
import { afgewezenBerichten } from "./app-data";

export const appStatus = { introDone: false };

export function Frame({ children, top, feed }: { children: ReactNode; top: ReactNode; feed?: boolean }) {
  return (
    <div className={`app ${feed ? "app-feed" : ""}`}>
      <IconSprite />
      {debug && <div style={{ position: "fixed", right: 4, top: 4, zIndex: 2147483647, background: "black", color: "white", padding: 4, fontSize: 10 }}>Afgewezen berichten: {afgewezenBerichten}</div>}
      <div className="shell">
        <a className="skip" href="#top" onClick={(e) => { e.preventDefault(); document.getElementById("top")?.focus(); }}>Naar de inhoud</a>
        {top}
        {children}
      </div>
    </div>
  );
}

/** Gedeelde rubriekenbalk voor Home, rubrieken, Filmpjes en kaart-voor-kaart. */
export function RubriekenBalk({ children }: { children: ReactNode }) {
  return (
    <div className="nf-tabs">
      <div className="wrap">{children}</div>
    </div>
  );
}

/** Gedeelde voettekst voor alle pagina's (Home, rubrieken, Filmpjes, kaart-voor-kaart, artikel, /over en /contact). */
export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-top">
        <div>
          <a className="brand" href="/#/">Nieuws in Kort<span className="brand-punt" aria-hidden="true">.</span></a>
          <p>Het nieuws van vandaag, samengevat met AI. AI kan fouten maken. Check bij twijfel de bron.</p>
        </div>
        <nav className="foot-links" aria-label="Informatie over de website">
          <a href="/over">Over deze site</a>
          <a href="/contact">Contact</a>
        </nav>
      </div>
      <div className="foot-bottom">
        <p>Elk kwartier bijgewerkt tussen 06:00 en 23:00</p>
      </div>
    </footer>
  );
}

// Bepaal de intro bij het monteren: een klasse die na de View Transition actief wordt geeft een tweede sprong.
// Zonder overgang (ook bij eerste laden/deeplinks) blijft de normale intro behouden.
export function PaginaIn({ children }: { children: ReactNode }) {
  const [animeer] = useState(() => !rustig() && (typeof document === "undefined" || !document.documentElement.dataset.overgang));
  return <main className={animeer ? "wrap page-in" : "wrap"} id="top" tabIndex={-1}>{children}</main>;
}
