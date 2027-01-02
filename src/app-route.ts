import { startTransition, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { parseHash, type Route } from "./route";
import { rubriekOpPad } from "./rubrieken-config";
import { parsePad } from "./artikelid";
import { stuurOudeBerichtlinkDoor } from "./berichtnavigatie";
import { ruimOudeFocusKeuzeOp, browserStorage } from "./focuslezen";
import { DUUR, animeer, kanOvergang, metOvergang } from "./beweging";
import { wisselRichting } from "./tabs";
import { kaartReis, laadDetail } from "./app-detail";
import type { SluitVideoBijTerug } from "./feedsluiten";

export type AppRoute = Route & { gedeeldeDag?: string };
export function huidigeRoute(): AppRoute {
  // #1611: een bericht op zijn nette pad /bericht/<dag>/<id>-<slug>.
  const pad = parsePad(window.location.pathname);
  if (pad) {
    const gedeeld = window.history.state?.gedeeld;
    const dag = gedeeld?.id === pad.id && typeof gedeeld.dag === "string" ? gedeeld.dag : pad.dag;
    return { view: "alles", selected: pad.id, video: null, gedeeldeDag: dag };
  }
  if (window.location.hash === "#/alles" || /^#\/dumpert(?:\/.*)?$/i.test(window.location.hash)) {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#/`);
  }
  const rubriek = !window.location.hash && rubriekOpPad(window.location.pathname);
  const route = parseHash(rubriek ? `#/${rubriek.slug}` : window.location.hash);
  const gedeeld = window.history.state?.gedeeld;
  return gedeeld?.id === route.selected && typeof gedeeld.dag === "string" ? { ...route, gedeeldeDag: gedeeld.dag } : route;
}

// "Lees kaart voor kaart" (modus feed in Redactie): bij Terug uit een artikel dat in de feed werd geopend komt de feed terug op dezelfde kaart.
// Het merkteken staat in de history.state van de lijstregel zelf: alleen echt terug (knop, browser, swipe) landt daarop; tabs, Home of een nieuwe link maken een nieuwe regel zonder merkteken.
export const feedModus = { aan: false, terug: null as string | null };
export function markeerFeed(id: string) {
  const st = window.history.state;
  if (feedModus.aan) window.history.replaceState({ ...st, feed: id }, "");
  else if (st && "feed" in st) { const { feed: _weg, ...rest } = st; window.history.replaceState(rest, ""); }
}

export function useHashRoute(route: AppRoute, setRoute: Dispatch<SetStateAction<AppRoute>>, setFocusKey: Dispatch<SetStateAction<string | null>>, volgZoekroute: (vorigeHash: string, vorigeBerichtpad?: boolean) => void, bewaarLijstPlek: () => void, meetVoorScroll: { current: ((dy: number, doelkaart?: HTMLElement) => void) | undefined }) {
  const routeRef = useRef(route);
  routeRef.current = route;

  const geveegd = useRef(false);
  const sluitVideoBijTerug = useRef<SluitVideoBijTerug>();
  useEffect(() => {
    ruimOudeFocusKeuzeOp(browserStorage());
    stuurOudeBerichtlinkDoor();
    let volgnummer = 0;
    let vorigeHash = window.location.hash;
    let vorigeUrl = window.location.pathname + window.location.search + window.location.hash;
    let actief = true;
    let annuleerVideoSluiten: (() => void) | undefined;
    const volgRoute = async (handmatig = false, alGeanimeerd = false, browserNavigatie = false) => {
      const urlNu = window.location.pathname + window.location.search + window.location.hash;
      if (!actief || (!handmatig && vorigeUrl === urlNu)) return;
      const vorigeBerichtpad = vorigeUrl.startsWith("/bericht/");
      vorigeUrl = urlNu;
      const nummer = ++volgnummer;
      annuleerVideoSluiten?.();
      annuleerVideoSluiten = undefined;
      if (stuurOudeBerichtlinkDoor()) vorigeUrl = window.location.pathname + window.location.search + window.location.hash;
      volgZoekroute(vorigeHash, vorigeBerichtpad);
      const next = huidigeRoute();
      vorigeHash = window.location.hash;
      const prev = routeRef.current;
      const back = prev.selected && !next.selected ? prev.selected : null;
      feedModus.terug = back && window.history.state?.feed === back ? back : null;
      const veeg = geveegd.current;
      geveegd.current = false;
      const openen = !prev.selected && !!next.selected;
      if (openen) bewaarLijstPlek();
      const sluiten = !!back;
      const video = [prev.view, next.view].some((v) => v === "filmpjes");
      if (openen && !video) {
        try { await laadDetail(); } catch { /* Suspense toont de bestaande foutafhandeling. */ }
        if (nummer !== volgnummer) return;
      }
      const update = () => {
        if (nummer !== volgnummer) return;
        setFocusKey(back);
        setRoute(next);
      };
      if (browserNavigatie && !alGeanimeerd && prev.video && next.view === "filmpjes" && !next.video && sluitVideoBijTerug.current) {
        let afgerond = false;
        const annuleer = sluitVideoBijTerug.current(() => {
          afgerond = true;
          if (nummer !== volgnummer) return;
          annuleerVideoSluiten = undefined;
          flushSync(update);
        });
        if (!afgerond) annuleerVideoSluiten = annuleer;
        return;
      }
      if (alGeanimeerd && (openen || sluiten)) flushSync(update);
      else if (kanOvergang(prev, next, veeg)) {
        const reis = kaartReis(next.selected ?? back, openen);
        void metOvergang(() => {
          meetVoorScroll.current = reis?.na;
          try { flushSync(update); }
          finally { meetVoorScroll.current = undefined; }
        }, openen ? "open" : "terug").finally(reis?.klaar);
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
    const onHash = (e: Event) => { void volgRoute(!e.isTrusted); };
    // Terug naar een URL met een andere querystring geeft in Chromium alleen popstate.
    // Veegt het toestel zelf al terug (iOS, Android), dan animeren we niet nog een keer.
    const onPop = (e: PopStateEvent) => queueMicrotask(() => { void volgRoute(false, !!e.hasUAVisualTransition, true); });
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onHash);
    return () => {
      actief = false;
      volgnummer++;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onHash);
    };
  }, [setFocusKey, setRoute, volgZoekroute, bewaarLijstPlek, meetVoorScroll]);

  return { geveegd, sluitVideoBijTerug };
}

export function useRubriekAnimatie(route: AppRoute) {
  // Rubriekwissel (#538): alleen het paneel schuift 12px in, richting volgt de tabvolgorde; geen uitgaande animatie, een nieuwe wissel annuleert de lopende (animeer).
  const vorigeView = useRef(route.view);
  useLayoutEffect(() => {
    const van = vorigeView.current;
    vorigeView.current = route.view;
    const r = wisselRichting(van, route.view);
    const paneel = r && !route.selected ? document.getElementById("rubriek-paneel") : null;
    if (paneel) animeer(paneel, [{ opacity: 0, transform: `translateX(${r * 12}px)` }, { opacity: 1, transform: "none" }], { duration: DUUR[3], easing: "cubic-bezier(.05,.7,.1,1)" });
  }, [route.view, route.selected]);
}
