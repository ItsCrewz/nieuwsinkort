import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { metOvergang } from "./beweging";

const THEME_KEY = "nieuwsinkort-thema";
export type Theme = "light" | "dark";
function savedTheme(): Theme | null {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "dark" || t === "light" ? t : null;
  } catch {
    return null;
  }
}
function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", t === "dark" ? "#0f0f0f" : "#ffffff"));
}
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || savedTheme() || "light");
  useLayoutEffect(() => applyTheme(theme), [theme]);
  // Standaard licht: de OS-voorkeur voor donker telt bewust niet mee. Een wissel in een ander tabblad volgen we wel.
  useEffect(() => {
    const op = (e: StorageEvent) => { if (e.key === THEME_KEY) setTheme(e.newValue === "dark" ? "dark" : "light"); };
    window.addEventListener("storage", op);
    return () => window.removeEventListener("storage", op);
  }, []);
  // Direct wisselen: geen kleurovergang op elk element (dat hapert), één repaint en klaar.
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* negeer */
    }
    // Zachte crossfade (alleen opacity) waar de browser het kent; anders direct. theme-color wisselt in dezelfde update.
    void metOvergang(() => flushSync(() => { applyTheme(next); setTheme(next); }), "thema");
  };
  return { theme, toggle };
}

