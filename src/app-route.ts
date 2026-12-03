import { startTransition, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { parseHash, type Route } from "./route";
import { ruimOudeFocusKeuzeOp, browserStorage } from "./focuslezen";
import { DUUR, animeer, kanOvergang, metOvergang } from "./beweging";
import { laadDetail } from "./app-detail";

export type AppRoute = Route & { gedeeldeDag?: string };
export function huidigeRoute(): AppRoute {
  if (window.location.hash === "#/alles") {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#/`);
  }
  const route = parseHash(window.location.hash);
  const gedeeld = window.history.state?.gedeeld;
  return gedeeld?.id === route.selected && typeof gedeeld.dag === "string" ? { ...route, gedeeldeDag: gedeeld.dag } : route;
}

export function useHashRoute(route: AppRoute, setRoute: Dispatch<SetStateAction<AppRoute>>, setFocusKey: Dispatch<SetStateAction<string | null>>) {
  const routeRef = useRef(route);
  routeRef.current = route;

  const geveegd = useRef(false);
  useEffect(() => {
    ruimOudeFocusKeuzeOp(browserStorage());
    let volgnummer = 0;
    const onHash = async () => {
      const nummer = ++volgnummer;
      const next = huidigeRoute();
      const prev = routeRef.current;
      const back = prev.selected && !next.selected ? prev.selected : null;
      const veeg = geveegd.current;
      geveegd.current = false;
      const openen = !prev.selected && !!next.selected;
      const sluiten = !!back;
      const video = [prev.view, next.view].some((v) => v === "filmpjes" || v === "dumpert");
      if (openen && !video) {
        try { await laadDetail(); } catch { /* Suspense toont de bestaande foutafhandeling. */ }
        if (nummer !== volgnummer) return;
      }
      const update = () => { setFocusKey(back); setRoute(next); };
      if (kanOvergang(prev, next, veeg)) {
        void metOvergang(() => flushSync(update), openen ? "open" : "terug");
      }
      else {
        if (sluiten && (veeg || !video)) {
          flushSync(update);
          const overzicht = document.querySelector(".nf, main.wrap");
          if (overzicht) animeer(overzicht, [{ transform: "translateX(-24px)", opacity: 0.6 }, { transform: "translateX(0)", opacity: 1 }], { duration: DUUR[2] });
        }
        else startTransition(update);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => { volgnummer++; window.removeEventListener("hashchange", onHash); };
  }, []);

  return geveegd;
}
