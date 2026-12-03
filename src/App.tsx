import { afgewezenBerichten, useData } from "./app-data";
export { useData } from "./app-data";
import { useTheme } from "./app-thema";
import { TopBar } from "./app-topbar";
import { flushSync } from "react-dom";
export { useTheme } from "./app-thema";
import type { ZoekTijd } from "./zoek-tijdvenster";
import { gedeeldeDagBeschikbaar } from "./gedeeldelink";
import { Foutgrens, lazyHerstel } from "./foutgrens";
import { DUUR, animeer, kanOvergang, metOvergang, rustig, scrollGedrag } from "./beweging";
import { artikelId } from "./artikelid";
import { ams } from "./tijd";
import { Suspense, memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bron, Item, View } from "./types";
import { BionicText } from "./ui";
import { bewaarFocusKeuze, browserSessieStorage, browserStorage, leesFocusKeuze, ruimOudeFocusKeuzeOp, volgFocusKeuze } from "./focuslezen";
import { actieveBronnen, buildSources, itemBronSleutel, migreerBronKeuzes, useCatalog, useFiltered, useSourceFilter } from "./sources";
import { Icon, IconSprite } from "./icons";
import { soortVan, startSoort } from "./videosoort";
import { useVoorladen } from "./usevoorladen";
import { videoSlug } from "./slug";
import { debug } from "./debug";
import { Beelden, Thumb } from "./beelden";
import { FilterBalk, TIJD_LABEL, filterNieuws, filterVideos, useFilters, useVideoKlok } from "./filters";
import { bronnenTekst, fotos } from "./leesverder";
import { touchNu } from "./invoer";
import { volgGeluid } from "./geluid";
import { CAT_LABEL, rubriekTabId, wisselRichting } from "./tabs";
import { TabBriefing, kopKompact } from "./tabbriefing";
import { parseHash, viewHash, viewTitel, type Route } from "./route";
import { LeegMelding } from "./leegmelding";
import { zetMeerVersie } from "./meer";
import { heeftZoekinvoer, bronOpties, filterOpBron, zoeksuggesties, zoekItems, zoekBereik, rangschikKoptreffers, normaliseer, scopeTekst, leesZoekterm, schrijfZoekterm, zelfdeZoekselectie, type Zoekselectie, type Zoekmodus } from "./zoek";
import { Zoekbalk, ZoekActief, ZoekLeeg, type ZoekScope } from "./zoekbalk";
import { useKlok } from "./useklok";
import { maakFeedNavigatie } from "./feedsluiten";
import { amsterdamTime, bronLabel, cap, itemKey, pickLead, sortItems } from "./nieuws-hulp";
import { WeatherBox } from "./app-weer";
import { Briefing, Tabs } from "./app-tabs";

// Niet-kritiek: pas laden als het blad opengaat (docs/architectuur.md#chunk-indeling)
const SourcesSheet = lazyHerstel(() => import("./sheet").then((m) => ({ default: m.SourcesSheet })));
const VideoGrid = lazyHerstel(() => import("./video").then((m) => ({ default: m.VideoGrid })));
import { ArtikelDetail, DetailView, laadDetail } from "./app-detail";
const FilterBlad = lazyHerstel(() => import("./filters-blad").then((m) => ({ default: m.FilterBlad })));


const ALLES_FIRST = 24; // op "Home" eerst zoveel kaarten, daarna "Toon alle"
let openedInside = false;
// feed geopend vanuit het overzicht (dan is sluiten = history.back())
const feedNav = maakFeedNavigatie({ get location() { return window.location; }, get history() { return window.history; } });
// Intro-animatie alleen bij de eerste keer laden; daarna (tabwissel, herladen) niet opnieuw.
let introDone = false;

// De oude Alles-route vervangen zonder een extra geschiedenisitem.
type AppRoute = Route & { gedeeldeDag?: string };
function huidigeRoute(): AppRoute {
  if (window.location.hash === "#/alles") {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#/`);
  }
  const route = parseHash(window.location.hash);
  const gedeeld = window.history.state?.gedeeld;
  return gedeeld?.id === route.selected && typeof gedeeld.dag === "string" ? { ...route, gedeeldeDag: gedeeld.dag } : route;
}

// ---------------------------------------------------------------- nieuws
const LeadStory = memo(function LeadStory({ item, bionic, enter, onOpen }: { item: Item; bionic: boolean; enter: boolean; onOpen: OpenFn }) {
  const key = itemKey(item);
  const click = useOpen(key, onOpen);
  const n = item.bronnen?.length ?? 0;
  return (
    <a onPointerDown={laadDetail} onMouseEnter={laadDetail} className={`lead cat-${item.cat} ${enter ? "enter" : ""}`} data-id={key} href={`#/bericht/${key}`} onClick={click}>
      {fotos(item).length ? <Beelden urls={fotos(item)} eager className="lead-img" /> : null}
      <div className="meta">
        {CAT_LABEL[item.cat] ?? item.cat}
        {item.tijd ? <time className="tnum">{item.tijd}</time> : null}
        {item.ruw ? <span>nog niet samengevat</span> : null}
      </div>
      <h2 className="lead-title">{item.kop}</h2>
      {item.ai ? (
        <p className="lead-sum bn">
          <BionicText text={item.ai} on={bionic} />
        </p>
      ) : null}
      <div className="row-foot">
        <span className="src">{n > 0 ? `${bronLabel(item.bronnen)} · ${bronnenTekst(n)}` : "Geen bron"}</span>
      </div>
    </a>
  );
});

const NewsRow = memo(function NewsRow({ item, i, bionic, enter, onOpen }: { item: Item; i: number; bionic: boolean; enter: boolean; onOpen: OpenFn }) {
  const key = itemKey(item);
  const click = useOpen(key, onOpen);
  const n = item.bronnen?.length ?? 0;
  const anim = enter && i < 12;
  return (
    <a
      className={`row cat-${item.cat} ${anim ? "enter" : ""} ${fotos(item).length ? "has-img" : ""}`}
      data-id={key}
      href={`#/bericht/${key}`}
      style={anim ? ({ "--i": i + 1 } as React.CSSProperties) : undefined}
      onClick={click}
      onPointerDown={laadDetail} onMouseEnter={laadDetail}
    >
      {fotos(item).length ? <Thumb urls={fotos(item)} /> : null}
      <div className="row-main">
        <div className="meta">
          {CAT_LABEL[item.cat] ?? item.cat}
          {item.tijd ? <time className="tnum">{item.tijd}</time> : null}
          {item.ruw ? <span>nog niet samengevat</span> : null}
        </div>
        <h2 className="row-title">{item.kop}</h2>
        {item.ai ? (
          <p className="row-sum bn">
            <BionicText text={item.ai} on={bionic} />
          </p>
        ) : null}
        <div className="row-foot">
          <span className="src" title={(item.bronnen ?? []).map((b) => b.site).join(", ")}>
            {n > 0 ? bronLabel(item.bronnen) : "Geen bron"}
          </span>
        </div>
      </div>
    </a>
  );
});

function NewsList({ items, view, bionic, focusKey, onOpen, keepOrder, empty }: { items: Item[]; view: View; bionic: boolean; focusKey: string | null; onOpen: OpenFn; keepOrder?: boolean; empty?: ReactNode }) {
  const [enter] = useState(() => !introDone && !rustig());
  const [showAll, setShowAll] = useState(false);
  const sorted = useMemo(() => (keepOrder ? items : sortItems(items)), [items, keepOrder]);
  const leadIdx = useMemo(() => (keepOrder ? 0 : pickLead(sorted)), [sorted, keepOrder]);
  if (sorted.length === 0)
    return (
      empty ?? <div className="empty">
        <Icon name="clock" />
        Nog geen berichten van vandaag in deze rubriek. Het eerste nieuws van vandaag komt rond 05:00–06:00.
      </div>
    );
  const lead = sorted[leadIdx];
  const rest = sorted.filter((_, i) => i !== leadIdx);
  const limit = view === "alles" && !showAll && rest.length > ALLES_FIRST + 6;
  const focusIdx = focusKey ? rest.findIndex((x) => itemKey(x) === focusKey) : -1;
  const shown = limit && focusIdx < ALLES_FIRST ? rest.slice(0, ALLES_FIRST) : rest;
  return (
    <div className={enter ? "" : "swap"}>
      <LeadStory item={lead} bionic={bionic} enter={enter} onOpen={onOpen} />
      {shown.length ? (
        <div className="rows">
          {shown.map((it, i) => (
            <NewsRow key={itemKey(it)} item={it} i={i} bionic={bionic} enter={enter} onOpen={onOpen} />
          ))}
        </div>
      ) : null}
      {shown.length < rest.length ? (
        <div className="morewrap">
          <button type="button" className="btn" onClick={() => setShowAll(true)}>
            Toon alle {sorted.length} berichten
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- nieuwsfeed (TikTok-achtig)
// Eén bericht per kaart op schermhoogte, met scroll-snap. De bovenbalk en de rubrieken staan vast
// (de pagina zelf scrolt niet); alleen deze lijst scrolt. Beweging: alleen transform/opacity.
// Laat een kaart altijd passen zonder tekst half af te snijden: eerst het grote nummer weg, dan de
// punten, dan de samenvatting inkorten op HELE regels (met …; volledige tekst via "Lees verder"),
// en pas als het dan nog niet past mag de kaart zelf scrollen. De kop wordt nooit ingekort.

import { useOpen, type OpenFn } from "./app-kaart";
export { NewsCard, KaartInhoud } from "./app-kaart";
import { NewsFeed } from "./app-nieuwsfeed";

// ---------------------------------------------------------------- app
// true zodra data.json van de uur-Worker komt (functions/data.json.ts zet "uur")
let UUR_ACTIEF = false;
function Footer() {
  return (
    <footer className="foot">
      <div className="foot-brand">
        <span className="mark" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        Nieuws in het kort
      </div>
      <p>Samenvattingen op nieuwsinkort worden gemaakt met AI en kunnen fouten bevatten. Lees bij twijfel altijd de bron.</p>
      <p>Samengevat uit de bronnen die bij elk bericht staan. {UUR_ACTIEF ? "Elk kwartier bijgewerkt (06:00–23:00)" : "Elke dag om 08:00 en 12:00 bijgewerkt"}, met nieuws vanaf middernacht. nieuwsinkort.nl</p>
      <p><a href="/over">Over deze site</a></p>
    </footer>
  );
}

function Front({ children }: { children: ReactNode }) {
  const [enter] = useState(() => !introDone && !rustig());
  return <div className={`front ${enter ? "enter" : ""}`}>{children}</div>;
}

function Frame({ children, top, feed }: { children: ReactNode; top: ReactNode; feed?: boolean }) {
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

export default function App() {
  const { data: raw, error, reload } = useData();
  zetMeerVersie(raw); // useData behoudt dezelfde referentie zolang de inhoud gelijk is (#1252)
  const laatstVerversd = useRef(0);
  // Rustige melding i.p.v. stil falen: bijwerken mislukt, of de AI-dagruimte is (bijna) op.
  const briefNote = [
    error && raw ? "Bijwerken lukt even niet; je ziet het nieuws van de laatste keer." : "",
    raw?.uur?.ai === "op" ? "Samenvatten lukt even niet meer vandaag (dagruimte op). Nieuwe berichten staan er wel, met de tekst van de bron." : "",
  ].filter(Boolean).join(" ");
  UUR_ACTIEF = Date.now() - Date.parse((raw as any)?.uur?.gegenereerd || "") < 2.5 * 3600e3; // alleen als de uur-run recent draaide
  const { theme, toggle } = useTheme();
  const { cat: catalog, status: catalogStatus, opnieuw: catalogOpnieuw } = useCatalog();
  const { off, setMany, reset } = useSourceFilter();
  const { groups, index } = useMemo(() => buildSources(catalog, raw), [catalog, raw]);
  const filtered = useFiltered(raw, index, off);
  // Na herstel van de bronnenlijst: keuzes uit de storing (naamsleutels) naar de catalogussleutels vertalen, één keer per catalogus.
  const gemigreerd = useRef<unknown>(null);
  useEffect(() => {
    if (catalogStatus !== "klaar" || !catalog || !raw || gemigreerd.current === catalog) return;
    gemigreerd.current = catalog;
    const { uit, weg } = migreerBronKeuzes(off, raw, catalog);
    if (weg.length) { setMany(weg, true); if (uit.length) setMany(uit, false); }
  }, [catalogStatus, catalog, raw, off, setMany]);
  const data = filtered?.data ?? null;
  const [route, setRoute] = useState<AppRoute>(() => huidigeRoute());
  // Ook een direct gedeeld bericht kan buiten de gefilterde lijst staan.
  const selectedItem = route.selected && gedeeldeDagBeschikbaar(route.gedeeldeDag, raw?.gegenereerd)
    ? data?.items.find((i) => (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? raw?.items.find((i) => (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? null
    : null;
  useLayoutEffect(() => { document.title = selectedItem ? `${selectedItem.kop} – Nieuws in het kort` : viewTitel(route.view); }, [route.view, selectedItem]);
  // Rubriekwissel (#538): alleen het paneel schuift 12px in, richting volgt de tabvolgorde; geen uitgaande animatie, een nieuwe wissel annuleert de lopende (animeer).
  const vorigeView = useRef(route.view);
  useLayoutEffect(() => {
    const van = vorigeView.current;
    vorigeView.current = route.view;
    const r = wisselRichting(van, route.view);
    const paneel = r && !route.selected ? document.getElementById("rubriek-paneel") : null;
    if (paneel) animeer(paneel, [{ opacity: 0, transform: `translateX(${r * 12}px)` }, { opacity: 1, transform: "none" }], { duration: DUUR[3], easing: "cubic-bezier(.05,.7,.1,1)" });
  }, [route.view, route.selected]);
  const [bionic, setBionic] = useState(() => leesFocusKeuze(browserStorage(), browserSessieStorage())); // lazy: geen flits van aan naar uit
  const [sheet, setSheet] = useState(false);
  const [fsheet, setFsheet] = useState(false);
  const sluitFilters = useCallback(() => setFsheet(false), []); // stabiel: FilterBlad herstelt anders focus bij elke filterwijziging (#623)
  const [zoekTijd, setZoekTijd] = useState<ZoekTijd>({});
  const [zoekBron, setZoekBron] = useState("");
  const zoekBronNaam = useRef("");
  const [zoekBronGewist, setZoekBronGewist] = useState("");
  const [zoekmodus, setZoekmodus] = useState<Zoekmodus>("alle");
  const [zoekterm, setZoekterm] = useState(() => leesZoekterm(window.location.search));
  const [alleenKoppen, setAlleenKoppen] = useState(false);
  const [heleWoorden, setHeleWoorden] = useState(false);
  const [zoekAllesSelectie, setZoekAllesSelectie] = useState<Zoekselectie | null>(null);
  const zoekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schrijfZoekUrl = useCallback((term: string) => {
    clearTimeout(zoekTimer.current);
    history.replaceState(history.state, "", schrijfZoekterm(window.location.href, term));
  }, []);
  const wijzigZoekterm = useCallback((term: string) => {
    setZoekterm(term);
    setZoekAllesSelectie(null);
    clearTimeout(zoekTimer.current);
    if (!term) schrijfZoekUrl(term);
    else zoekTimer.current = setTimeout(() => schrijfZoekUrl(term), 300);
  }, [schrijfZoekUrl]);
  useEffect(() => {
    const herstel = () => { clearTimeout(zoekTimer.current); setZoekterm(leesZoekterm(window.location.search)); };
    window.addEventListener("popstate", herstel);
    return () => { clearTimeout(zoekTimer.current); window.removeEventListener("popstate", herstel); };
  }, []);
  const zoekInvoer = useRef<HTMLInputElement>(null);
  const flt = useFilters();
  const zoekselectie = { term: zoekterm, rubriek: route.view, filters: flt.f, bronnen: off };
  const zoekAlles = zelfdeZoekselectie(zoekAllesSelectie, zoekselectie);
  useEffect(() => {
    if (!zoekAlles) setZoekAllesSelectie(null);
  }, [zoekAlles]);
  const klok = useKlok(data, flt.f.tijd, flt.vorig);
  const videoKlok = useVideoKlok(route.video ? flt.f.tijd : "alles");
  const vids = useMemo(
    () => (data ? { filmpjes: filterVideos(data.filmpjes, flt.f, flt.vorig, data.gegenereerd), dumpert: filterVideos(data.dumpert, flt.f, flt.vorig, data.gegenereerd) } : null),
    [data, flt.f, flt.vorig, klok, videoKlok]
  );
  useEffect(() => volgGeluid(), []); // ook zonder open speler de voorkeur uit andere tabbladen volgen (#1039)
  useVoorladen(vids, data?.gegenereerd, !!route.video); // thumbs vooraf in idle-tijd; video pas bij intentie (tab aanraken/focus)
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => volgFocusKeuze(setBionic), []); // Focus-lezen uit een ander tabblad direct overnemen (#1029)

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

  // Scroll na het wisselen van pagina: naar boven bij detail, terug naar het bericht bij "terug".
  const prevSel = useRef(route.selected);
  useLayoutEffect(() => {
    const was = prevSel.current;
    prevSel.current = route.selected;
    if (was === route.selected) return;
    if (route.selected) window.scrollTo(0, 0);
    else if (was) {
      const n = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(was)}"]`);
      if (n) {
        if (!n.closest(".nf")) n.scrollIntoView({ block: "center" });
        // Focus terug op de link/kaart waarmee het artikel opende (toetsenbord en schermlezer)
        const f = n instanceof HTMLAnchorElement ? n : n.querySelector<HTMLElement>("a[href]") ?? n;
        if (f === n && !n.hasAttribute("tabindex")) n.tabIndex = -1;
        f.focus({ preventScroll: true });
      } else {
        window.scrollTo(0, 0);
        // Zoekknop alleen als er echt gezocht wordt, anders de hoofdinhoud
        (document.querySelector<HTMLElement>('.zoek-knop[aria-expanded="true"]') ?? document.querySelector<HTMLElement>("main#top"))?.focus({ preventScroll: true });
      }
    }
  }, [route.selected]);

  useEffect(() => {
    if (data) introDone = true;
  }, [data]);

  const setBionicPersist = (v: boolean) => {
    setBionic(v);
    bewaarFocusKeuze(browserStorage(), v, browserSessieStorage());
  };
  const setView = (v: View) => {
    // Touch: Filmpjes/Dumpert openen meteen de verticale feed (sluiten gaat naar het overzicht); desktop houdt het overzicht met kopjes.
    if ((v === "filmpjes" || v === "dumpert") && data && touchNu()) {
      // Filmpjes: start in Shorts (of Journaals als er geen shorts zijn); wisselen kan bovenin de feed.
      const fl = vids ?? data;
      const list = v === "filmpjes" ? fl.filmpjes.filter((x) => soortVan(x) === startSoort(fl.filmpjes)) : fl.dumpert;
      if (list.length) {
        feedNav.geopend(false);
        window.location.hash = `#/${v}/${encodeURIComponent(videoSlug(list[0]))}`;
        return;
      }
    }
    if (viewHash(v) === (window.location.hash || "#/")) return;
    window.location.hash = viewHash(v);
  };
  const openFeed = useCallback((cat: "filmpjes" | "dumpert", slug: string) => {
    feedNav.geopend(true);
    window.location.hash = `#/${cat}/${encodeURIComponent(slug)}`;
  }, []);
  const closeFeed = useCallback((cat: "filmpjes" | "dumpert") => {
    feedNav.sluit(cat);
  }, []);
  const open = useCallback((key: string) => {
    schrijfZoekUrl(zoekterm);
    openedInside = true;
    window.location.hash = `#/bericht/${key}`;
  }, [schrijfZoekUrl, zoekterm]);
  const goHome = () => {
    if (window.location.hash && window.location.hash !== "#/" && window.location.hash !== "#") window.location.hash = "#/";
    else {
      window.dispatchEvent(new Event("nf-top"));
      window.scrollTo({ top: 0, behavior: scrollGedrag() });
    }
  };

  const dateline = (
      <div className="dateline">
        <span className="date">{raw ? cap(raw.datum) : "\u00a0"}</span>
        {raw ? (
          <span className="upd">
            <i className={`live ${error ? "off" : ""}`} />
            {amsterdamTime(raw.gegenereerd) ? (
              <>
                Bijgewerkt om <span className="tnum">{amsterdamTime(raw.gegenereerd)}</span>
              </>
            ) : (
              "Bijgewerkt vandaag"
            )}
          </span>
        ) : null}
      </div>
  );
  const isFeedView = !!data && !route.selected && route.view !== "filmpjes" && route.view !== "dumpert";
  const zoekBasis = useMemo(() => isFeedView && data ? (route.view === "alles" ? (flt.f.cats.length ? data.items : data.items.filter((i) => i.cat !== "politiek")) : data.items.filter((i) => i.cat === route.view)) : [], [isFeedView, data, route.view, flt.f.cats]);
  const zoekFilter = useMemo(() => isFeedView && data && raw ? filterNieuws(zoekBasis, flt.f, flt.vorig, raw.gegenereerd, route.view === "alles") : null, [isFeedView, data, raw, zoekBasis, flt.f, flt.vorig, route.view]);
  // Koptreffers eerst (#1010); bij sortering "nieuw" eerst op tijd, want NewsFeed sorteert dan niet meer zelf.
  const bronSleutel = useCallback((it: Item, b: Bron) => itemBronSleutel(index, it, b), [index]);
  const bronKeuzes = useMemo(() => data ? bronOpties(data.items, bronSleutel) : [], [data, bronSleutel]);
  const bronLabelGekozen = bronKeuzes.find((o) => o.sleutel === zoekBron)?.label;
  // Een bron die tijdens het zoeken wordt uitgezet verdwijnt uit de opties: keuze wissen en dat melden.
  useEffect(() => {
    if (!zoekBron || !data || bronLabelGekozen) return;
    setZoekBronGewist(zoekBronNaam.current || zoekBron.split("|").slice(1).join("|"));
    setZoekBron("");
  }, [zoekBron, data, bronLabelGekozen]);
  useEffect(() => { if (bronLabelGekozen) zoekBronNaam.current = bronLabelGekozen; }, [bronLabelGekozen]);
  const kiesZoekBron = (sleutel: string) => { setZoekBronGewist(""); setZoekBron(sleutel); };
  const metZoekTijd = (items: Item[]) => zoekTijd.pas?.(items, raw?.gegenereerd) ?? items;
  const zoekItemsBron = zoekFilter && data ? metZoekTijd(filterOpBron(zoekBereik(zoekAlles, data.items, zoekFilter.items), zoekBron, bronSleutel)) : [];
  const zoekUitkomst = zoekFilter && data ? rangschikKoptreffers(zoekItems(zoekItemsBron, zoekterm, zoekmodus, alleenKoppen, heleWoorden), zoekterm, zoekmodus, heleWoorden) : [];
  const suggesties = useMemo(() => zoekFilter && data && zoekterm.trim() && !zoekUitkomst.length ? zoeksuggesties(zoekItemsBron, zoekterm, alleenKoppen, zoekmodus, heleWoorden) : [], [zoekFilter, data, zoekterm, zoekItemsBron, zoekUitkomst.length, alleenKoppen, zoekmodus, heleWoorden]);
  // Zonder tijd-, regio-, video- en samengevoegd-filter: wat de filters aan treffers verbergen (#613).
  const zoekBeperkt = !!zoekFilter && (zoekFilter.tijd !== "alles" || flt.f.video || flt.f.samen || flt.f.regio.length > 0);
  const wisZoekFilters = () => flt.set({ tijd: "alles", video: false, samen: false, regio: [] });
  const zoekVerborgen = zoekBeperkt && raw && normaliseer(zoekterm) ? Math.max(0, zoekItems(metZoekTijd(filterOpBron(filterNieuws(zoekBasis, { ...flt.f, tijd: "alles", video: false, samen: false, regio: [] }, flt.vorig, raw.gegenereerd, route.view === "alles").items, zoekBron, bronSleutel)), zoekterm, zoekmodus, alleenKoppen, heleWoorden).length - zoekUitkomst.length) : 0;
  const zoekScope: ZoekScope | undefined = zoekFilter ? {
    tekst: zoekAlles ? "Zoeken in alle rubrieken en beschikbare berichten; tijd-, rubriek-, regio-, video- en samenvoegfilters zijn verruimd. Het bronfilter blijft actief." : scopeTekst({ rubriek: route.view === "alles" ? "Home" : CAT_LABEL[route.view as keyof typeof CAT_LABEL] ?? String(route.view), zonderPolitiek: route.view === "alles" && !flt.f.cats.length, tijd: TIJD_LABEL[zoekFilter.tijd] + (zoekFilter.auto ? " (automatisch)" : ""), bronnenUit: off.size, bron: bronLabelGekozen }),
    tijdvenster: { ...zoekTijd, wijzig: setZoekTijd },
    bron: { opties: bronKeuzes, gekozen: zoekBron, label: bronLabelGekozen, onKies: kiesZoekBron, gewist: zoekBronGewist || undefined },
    verborgen: zoekVerborgen,
    wisFilters: !zoekAlles && zoekBeperkt ? wisZoekFilters : undefined,
    herstel: zoekAlles ? () => { setZoekAllesSelectie(null); zoekInvoer.current?.focus(); } : undefined,
  } : undefined;
  const top = (
    <>
      <TopBar theme={theme} onTheme={toggle} bionic={bionic} onBionic={setBionicPersist} onHome={goHome} onSources={() => setSheet(true)} filtered={off.size} zoeken={isFeedView ? <Zoekbalk alleenKoppen={alleenKoppen} onAlleenKoppen={setAlleenKoppen} heleWoorden={heleWoorden} onHeleWoorden={setHeleWoorden} modus={zoekmodus} onModus={setZoekmodus} query={zoekterm} onChange={wijzigZoekterm} aantal={zoekUitkomst.length} invoer={zoekInvoer} scope={zoekScope} /> : undefined} />
      {isFeedView ? null : dateline}
      {sheet ? (
        <Foutgrens code="CLIENT_SHEET" herstel={SourcesSheet.herstel}><Suspense fallback={null}>
          <SourcesSheet catalogStatus={catalogStatus} onOpnieuw={catalogOpnieuw} groups={groups} weer={raw?.weer?.bronnen ?? []} off={off} setMany={setMany} reset={reset} onClose={() => setSheet(false)} />
        </Suspense></Foutgrens>
      ) : null}
    </>
  );

  if (!data || !raw) {
    return (
      <Frame top={top}>
        <main className="wrap" id="top" tabIndex={-1}>
          <h1 className="sr-only">Nieuws</h1>
          {error ? (
            <div className="empty" style={{ marginTop: 24 }}>
              <Icon name="alert" />
              Het nieuws laden lukt even niet.
              <button type="button" className="linkbtn" onClick={reload}>
                Probeer opnieuw
              </button>
            </div>
          ) : (
            <div aria-busy="true" aria-label="Nieuws laden" className="skeleton">
              <div className="front">
                <div>
                  <div className="skel" style={{ width: 90, height: 12 }} />
                  <div className="skel" style={{ height: 22, marginTop: 14 }} />
                  <div className="skel" style={{ height: 22, marginTop: 10 }} />
                  <div className="skel" style={{ height: 22, marginTop: 10, width: "70%" }} />
                </div>
                <div className="skel" style={{ height: 240 }} />
              </div>
              <div className="skel" style={{ height: 40, marginTop: 40 }} />
              {[0, 1, 2].map((i) => (
                <div key={i} className="skel" style={{ height: 96, marginTop: 20 }} />
              ))}
            </div>
          )}
          <Footer />
        </main>
      </Frame>
    );
  }

  if (selectedItem) {
    return (
      <Frame top={top}>
        <main className="wrap page-in" id="top" tabIndex={-1} key={`d-${route.selected}`}>
          <Foutgrens key={route.selected} code="CLIENT_DETAIL" herstel={DetailView.herstel}>
          <Suspense fallback={null}>
            <ArtikelDetail
              item={selectedItem}
              meerBronnen={off.size ? actieveBronnen(selectedItem, index, off) : undefined}
              dag={ams(Date.parse(raw.gegenereerd!)).iso}
              bionic={bionic}
              onBack={(opties) => {
                geveegd.current = !!opties?.geveegd;
                if (geveegd.current) setTimeout(() => { geveegd.current = false; }, 1000);
                if (openedInside || window.history.state?.binnen) window.history.back();
                else window.location.hash = "#/";
              }}
            />
          </Suspense>
          </Foutgrens>
          <Footer />
        </main>
      </Frame>
    );
  }

  if (route.gedeeldeDag && !selectedItem) {
    return (
      <Frame top={top}>
        <main className="wrap" id="top" tabIndex={-1}>
          <div className="empty" role="status">
            Dit bericht van {route.gedeeldeDag} is niet meer beschikbaar.
            <a className="linkbtn" href="#/">Bekijk het actuele overzicht</a>
          </div>
          <Footer />
        </main>
      </Frame>
    );
  }

  const view = route.view;
  const isVideo = view === "filmpjes" || view === "dumpert";
  const kortSources = raw.items.reduce((n, a) => n + (a.bronnen?.length ?? 0), 0);
  const hidden = filtered?.hidden ?? 0;
  const filterNote = off.size ? (
    <div className="filternote" role="status">
      <span>
        {hidden ? `${hidden} ${hidden === 1 ? "bericht" : "berichten"} verborgen` : "Bronnenfilter staat aan"} · {off.size} {off.size === 1 ? "bron" : "bronnen"} uit
      </span>
      <button type="button" className="textbtn" onClick={() => setSheet(true)}>
        Aanpassen
      </button>
      <button type="button" className="textbtn" onClick={reset}>
        Alles tonen
      </button>
    </div>
  ) : null;
  const alles = view === "alles";
  const rubriekItems = (items: typeof data.items) => alles ? (flt.f.cats.length ? items : items.filter((i) => i.cat !== "politiek")) : items.filter((i) => i.cat === view);
  const basisItems = rubriekItems(data.items);
  const uitkomst = isVideo ? null : filterNieuws(basisItems, flt.f, flt.vorig, raw.gegenereerd, alles);
  const filterLeeg = <LeegMelding aantal={basisItems.length} ruwAantal={rubriekItems(raw.items).length} onAanpassen={() => setFsheet(true)} onReset={flt.reset} onBronnen={() => setSheet(true)} onBronnenReset={reset} />;
  const filterBalk = <FilterBalk u={uitkomst} f={flt.f} alles={alles} video={isVideo} onOpen={() => setFsheet(true)} />;
  const filterBlad = fsheet ? (
    <Foutgrens code="CLIENT_FILTER_SHEET" herstel={FilterBlad.herstel}><Suspense fallback={null}>
      <FilterBlad f={flt.f} set={flt.set} reset={flt.reset} u={uitkomst} bron={basisItems} catBron={data.items} vorig={flt.vorig} alles={alles} video={isVideo} onClose={sluitFilters} />
    </Suspense></Foutgrens>
  ) : null;
  if (!isVideo) {
    return (
      <Frame top={top} feed>
        <main className="nf-main" id="top" tabIndex={-1}>
          <h1 className="sr-only">{alles ? "Nieuws" : view}</h1>
          <div className="nf-tabs">
            <div className="wrap">
              <Tabs data={data} view={view} onChange={setView} />
              {filterBalk}
              {filterNote}
            </div>
          </div>
          {filterBlad}
          <div id="rubriek-paneel" className="nf-panel" role="tabpanel" aria-labelledby={rubriekTabId(view)}>
          <Foutgrens key={view} code="CLIENT_FEED"><NewsFeed footer={<Footer />}
            key={view}
            tab={view}
            ververs={reload}
            verversActief={!error}
            laatstVerversd={laatstVerversd}
            items={zoekUitkomst}
            zoekterm={zoekterm}
            heleWoorden={heleWoorden}
            nieuwsdata={raw}
            keepOrder={flt.f.sort !== "nieuw" || !!zoekterm.trim()}
            empty={heeftZoekinvoer(zoekterm) ? <ZoekLeeg query={zoekterm} bron={bronLabelGekozen} onWisBron={() => kiesZoekBron("")} suggesties={suggesties} onSuggestie={(term) => { wijzigZoekterm(term); if (zoekAlles) setZoekAllesSelectie({ ...zoekselectie, term }); zoekInvoer.current?.focus(); }} onWis={() => { wijzigZoekterm(""); zoekInvoer.current?.focus(); }} verborgen={zoekVerborgen} onWisFilters={zoekAlles ? undefined : wisZoekFilters} onZoekAlles={!zoekAlles ? () => { setZoekAllesSelectie(zoekselectie); zoekInvoer.current?.focus(); } : undefined} /> : filterLeeg}
            bionic={bionic}
            focusKey={focusKey}
            onOpen={open}
            kompakt={kopKompact(alles)}
            samenvatting={!!raw.tab_samenvatting?.[view]?.tekst && basisItems.length > 0}
            head={
              <div className="wrap nc-head-in">
                {dateline}
                <Front>
                  {alles ? <Briefing text={raw.dag_samenvatting} bionic={bionic} sources={kortSources} time={amsterdamTime(raw.gegenereerd)} note={briefNote} /> : <TabBriefing text={raw.tab_samenvatting?.[view]?.tekst} aantal={basisItems.length}><Briefing text={raw.tab_samenvatting?.[view]?.tekst || ""} bionic={bionic} sources={0} time="" /></TabBriefing>}
                  {alles && <WeatherBox W={raw.weer} bionic={bionic} />}
                </Front>
              </div>
            }
          /></Foutgrens>
          </div>
        </main>
      </Frame>
    );
  }
  return (
    <Frame top={top}>
      <main className="wrap" id="top" tabIndex={-1}>
        <h1 className="sr-only">{view === "filmpjes" ? "Filmpjes" : "Dumpert"}</h1>
        <Front>
          <Briefing text={raw.dag_samenvatting} bionic={bionic} sources={kortSources} time={amsterdamTime(raw.gegenereerd)} note={briefNote} />
        </Front>
        <Tabs data={data} view={view} onChange={setView} />
        {filterBalk}
        {filterBlad}
        {off.size ? (
          <div className="filternote" role="status">
            <span>
              {hidden ? `${hidden} ${hidden === 1 ? "bericht" : "berichten"} verborgen` : "Bronnenfilter staat aan"} · {off.size} {off.size === 1 ? "bron" : "bronnen"} uit
            </span>
            <button type="button" className="textbtn" onClick={() => setSheet(true)}>
              Aanpassen
            </button>
            <button type="button" className="textbtn" onClick={reset}>
              Alles tonen
            </button>
          </div>
        ) : null}
        <ZoekActief query={zoekterm} onWis={() => wijzigZoekterm("")} />
        <div id="rubriek-paneel" role="tabpanel" aria-labelledby={rubriekTabId(view)}>
        {isVideo ? (
          <Foutgrens key={view} code="CLIENT_VIDEO" herstel={VideoGrid.herstel}><Suspense fallback={null}>
            <VideoGrid
              key={view}
              cat={view}
              list={view === "filmpjes" ? vids!.filmpjes : vids!.dumpert}
              bionic={bionic}
              bronFilter={view === "filmpjes"}
              enter={!introDone && !rustig()}
              video={route.video}
              onOpen={(slug) => openFeed(view, slug)}
              onCloseFeed={() => closeFeed(view)}
              zoek={<ZoekActief query={zoekterm} onWis={() => wijzigZoekterm("")} klasse="feed-zoek" />}
            />
          </Suspense></Foutgrens>
        ) : (
          <NewsList
            key={view}
            view={view}
            items={uitkomst?.items ?? []}
            keepOrder={flt.f.sort !== "nieuw"}
            empty={filterLeeg}
            bionic={bionic}
            focusKey={focusKey}
            onOpen={open}
          />
        )}
        </div>
        <Footer />
      </main>
    </Frame>
  );
}
