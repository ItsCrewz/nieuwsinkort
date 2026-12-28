import { useState, type ReactNode } from "react";
import { rustig } from "./beweging";
import { IconSprite } from "./icons";
import { debug } from "./debug";
import { afgewezenBerichten } from "./app-data";

export const appStatus = { introDone: false };

export function Front({ children }: { children: ReactNode }) {
  const [enter] = useState(() => !appStatus.introDone && !rustig());
  return <div className={`front ${enter ? "enter" : ""}`}>{children}</div>;
}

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

// Bepaal de intro bij het monteren: een klasse die na de View Transition actief wordt geeft een tweede sprong.
// Zonder overgang (ook bij eerste laden/deeplinks) blijft de normale intro behouden.
export function PaginaIn({ children }: { children: ReactNode }) {
  const [animeer] = useState(() => !rustig() && (typeof document === "undefined" || !document.documentElement.dataset.overgang));
  return <main className={animeer ? "wrap page-in" : "wrap"} id="top" tabIndex={-1}>{children}</main>;
}
