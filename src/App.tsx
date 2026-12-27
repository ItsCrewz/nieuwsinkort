import { useAppBronnen } from "./app-bronnen";
import { Dateline, FilterNotitie, GedeeldVerlopen, LaadStatus } from "./app-status";
import { huidigeRoute, useHashRoute, useRubriekAnimatie, type AppRoute } from "./app-route";
import { useAppZoeken } from "./app-zoeken";
import { useData } from "./app-data";
import { useTheme } from "./app-thema";
import { TopBar } from "./app-topbar";
import { gedeeldeDagBeschikbaar } from "./gedeeldelink";
import { Foutgrens, lazyHerstel } from "./foutgrens";
import { WeerKaart } from "./weer-kaart";
import { rustig, scrollGedrag } from "./beweging";
import { artikelId } from "./artikelid";
import { ams } from "./tijd";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Bron, Item, View } from "./types";
import { bewaarFocusKeuze, browserSessieStorage, browserStorage, leesFocusKeuze, volgFocusKeuze } from "./focuslezen";
import { actieveBronnen, itemBronSleutel } from "./sources";
import { soortVan, startSoort } from "./videosoort";
import { useVoorladen } from "./usevoorladen";
import { videoSlug } from "./slug";
import { FilterBalk, TIJD_LABEL, filterNieuws, filterVideos, useFilters, useVideoKlok } from "./filters";
import { touchNu } from "./invoer";
import { volgGeluid } from "./geluid";
import { CAT_LABEL, rubriekTabId } from "./tabs";
import { TabBriefing, kopKompact } from "./tabbriefing";
import { viewHash, viewTitel } from "./route";
import { LeegMelding } from "./leegmelding";
import { bereidMeldingVoor } from "./melding";
import { zetMeerVersie } from "./meer";
import { heeftZoekinvoer, bronOpties, filterOpBron, zoeksuggesties, zoekItems, zoekBereik, rangschikKoptreffers, normaliseer, scopeTekst, zelfdeZoekselectie } from "./zoek";
import { Zoekbalk, ZoekActief, ZoekLeeg, type ZoekScope } from "./zoekbalk";
import { useKlok } from "./useklok";
import { maakFeedNavigatie } from "./feedsluiten";
import { amsterdamTime, itemKey } from "./nieuws-hulp";
import { Briefing, Tabs } from "./app-tabs";
import { ArtikelDetail, DetailView } from "./app-detail";
import { appStatus, Frame, Front } from "./app-frame";

export { useData } from "./app-data";
export { useTheme } from "./app-thema";
export { NewsCard, KaartInhoud } from "./app-kaart";


// Niet-kritiek: pas laden als het blad opengaat (docs/architectuur.md#chunk-indeling)
const Redactie = lazyHerstel(() => import("./redactie"));
const NewsFeed = lazyHerstel(() => import("./app-nieuwsfeed").then((m) => ({ default: m.NewsFeed })));
const NewsList = lazyHerstel(() => import("./app-nieuwslijst").then((m) => ({ default: m.NewsList })));
const SourcesSheet = lazyHerstel(() => import("./sheet").then((m) => ({ default: m.SourcesSheet })));
const VideoGrid = lazyHerstel(() => import("./video").then((m) => ({ default: m.VideoGrid })));
const FilterBlad = lazyHerstel(() => import("./filters-blad").then((m) => ({ default: m.FilterBlad })));

let openedInside = false;
// feed geopend vanuit het overzicht (dan is sluiten = history.back())
const feedNav = maakFeedNavigatie({ get location() { return window.location; }, get history() { return window.history; } });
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
      <p>Samengevat uit de bronnen die bij elk bericht staan. {appStatus.uurActief ? "Elk kwartier bijgewerkt (06:00–23:00)" : "Elke dag om 08:00 en 12:00 bijgewerkt"}, met nieuws vanaf middernacht. nieuwsinkort.nl</p>
      <p><a href="/over">Over deze site</a></p>
    </footer>
  );
}

// Alleen de klok als het van vandaag is, anders met datum: een terugval van weken oud mag nooit als "net" overkomen.
const tijdLabel = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" }) === new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" })
  ? new Date(ms).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
  : new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });

export default function App() {
  const { data: raw, error, offlineTijd, reload } = useData();
  zetMeerVersie(raw); // useData behoudt dezelfde referentie zolang de inhoud gelijk is (#1252)
  const laatstVerversd = useRef(0);
  // Rustige melding i.p.v. stil falen: bijwerken mislukt, of de AI-dagruimte is (bijna) op.
  const briefNote = [
    error && raw ? `Bijwerken lukt even niet; je ziet het nieuws van de laatste keer${offlineTijd !== null ? ` (van ${tijdLabel(offlineTijd)})` : ""}.` : "",
    raw?.uur?.ai === "op" ? "Samenvatten lukt even niet meer vandaag (dagruimte op). Nieuwe berichten staan er wel, met de tekst van de bron." : "",
  ].filter(Boolean).join(" ");
  appStatus.uurActief = Date.now() - Date.parse((raw as any)?.uur?.gegenereerd || "") < 2.5 * 3600e3; // alleen als de uur-run recent draaide
  const { theme, toggle } = useTheme();
  const { catalogStatus, catalogOpnieuw, off, setMany, reset, groups, index, filtered, data } = useAppBronnen(raw);
  const [route, setRoute] = useState<AppRoute>(() => huidigeRoute());
  // Ook een direct gedeeld bericht kan buiten de gefilterde lijst staan.
  const selectedItem = route.selected && gedeeldeDagBeschikbaar(route.gedeeldeDag, raw?.gegenereerd)
    ? data?.items.find((i) => (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? raw?.items.find((i) => (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? null
    : null;
  useLayoutEffect(() => { document.title = selectedItem ? `${selectedItem.kop} – Nieuws in het kort` : route.rubrieken ? "Rubrieken · Nieuws in het kort" : viewTitel(route.view); }, [route.view, route.rubrieken, selectedItem]);
  useRubriekAnimatie(route);
  const [bionic, setBionic] = useState(() => leesFocusKeuze(browserStorage(), browserSessieStorage())); // lazy: geen flits van aan naar uit
  const [sheet, setSheet] = useState(false);
  const [fsheet, setFsheet] = useState(false);
  const sluitFilters = useCallback(() => setFsheet(false), []); // stabiel: FilterBlad herstelt anders focus bij elke filterwijziging (#623)
  const { zoekTijd, setZoekTijd, zoekBron, setZoekBron, zoekBronNaam, zoekBronGewist, setZoekBronGewist, zoekmodus, setZoekmodus, zoekterm, alleenKoppen, setAlleenKoppen, heleWoorden, setHeleWoorden, zoekAllesSelectie, setZoekAllesSelectie, wijzigZoekterm, schrijfZoekUrl, zoekInvoer } = useAppZoeken();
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
  useEffect(() => bereidMeldingVoor(), []); // lege live-regio staat klaar vóór de eerste bewaarmelding (schermlezers)
  useVoorladen(vids, data?.gegenereerd, !!route.video); // thumbs vooraf in idle-tijd; video pas bij intentie (tab aanraken/focus)
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => volgFocusKeuze(setBionic), []); // Focus-lezen uit een ander tabblad direct overnemen (#1029)

  const geveegd = useHashRoute(route, setRoute, setFocusKey);

  // Scroll na het wisselen van pagina: naar boven bij detail en bij een andere rubriek, bij "terug" naar de eerdere
  // lijstpositie (#2612). De lijst scrolt met het venster, dus onthouden we scrollY zolang er geen artikel openstaat.
  const prevSel = useRef(route.selected);
  const lijstPlek = useRef({ view: route.view, y: 0 });
  const selRef = useRef(route.selected);
  selRef.current = route.selected;
  useEffect(() => {
    const volg = () => { if (!selRef.current) lijstPlek.current.y = window.scrollY; };
    window.addEventListener("scroll", volg, { passive: true });
    return () => window.removeEventListener("scroll", volg);
  }, []);
  useLayoutEffect(() => {
    const was = prevSel.current;
    prevSel.current = route.selected;
    const plek = lijstPlek.current;
    if (!route.selected && !was && plek.view !== route.view) { plek.view = route.view; plek.y = 0; window.scrollTo(0, 0); return; }
    if (was === route.selected) return;
    if (route.selected) window.scrollTo(0, 0);
    else if (was) {
      const n = [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(was)}"]`)].find((el) => el.getClientRects().length > 0);
      if (plek.view !== route.view) { plek.view = route.view; plek.y = 0; }
      const y = plek.y; // zelfde rubriek: de oude positie, ook als de kaart zelf (nog) niet in de DOM staat
      if (n) {
        if (!n.closest(".nf")) {
          if (plek.y > 0) window.scrollTo(0, plek.y);
          const r = n.getBoundingClientRect(); // lijst korter geworden: kaart toch in beeld
          if (plek.y <= 0 || r.bottom < 0 || r.top > window.innerHeight) n.scrollIntoView({ block: "center" });
        }
        // Focus terug op de link/kaart (toetsenbord, schermlezer)
        const f = n instanceof HTMLAnchorElement ? n : n.querySelector<HTMLElement>("a[href]") ?? n;
        if (f === n && !n.hasAttribute("tabindex")) n.tabIndex = -1;
        f.focus({ preventScroll: true });
      } else {
        window.scrollTo(0, y > 0 ? y : 0);
        // Zoekknop alleen als er echt gezocht wordt, anders de hoofdinhoud
        (document.querySelector<HTMLElement>('.zoek-knop[aria-expanded="true"]') ?? document.querySelector<HTMLElement>("main#top"))?.focus({ preventScroll: true });
      }
    }
  }, [route.selected, route.view]);

  useEffect(() => {
    if (data) appStatus.introDone = true;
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

  const dateline = <Dateline raw={raw} error={error} />;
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
      {isFeedView || selectedItem ? null : dateline}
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
          <LaadStatus error={error} reload={reload} />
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
    return <GedeeldVerlopen dag={route.gedeeldeDag} top={top} footer={<Footer />} />;
  }

  const view = route.view;
  const isVideo = view === "filmpjes" || view === "dumpert";
  const kortSources = raw.items.reduce((n, a) => n + (a.bronnen?.length ?? 0), 0);
  const hidden = filtered?.hidden ?? 0;
  const filterNote = <FilterNotitie aantal={off.size} hidden={hidden} onAanpassen={() => setSheet(true)} onReset={reset} />;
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
  const zoekLeeg = heeftZoekinvoer(zoekterm) ? <ZoekLeeg query={zoekterm} bron={bronLabelGekozen} onWisBron={() => kiesZoekBron("")} suggesties={suggesties} onSuggestie={(term) => { wijzigZoekterm(term); if (zoekAlles) setZoekAllesSelectie({ ...zoekselectie, term }); zoekInvoer.current?.focus(); }} onWis={() => { wijzigZoekterm(""); zoekInvoer.current?.focus(); }} verborgen={zoekVerborgen} onWisFilters={zoekAlles ? undefined : wisZoekFilters} onZoekAlles={!zoekAlles ? () => { setZoekAllesSelectie(zoekselectie); zoekInvoer.current?.focus(); } : undefined} /> : filterLeeg;
  if (!isVideo) {
    return (
      <Frame top={top} feed>
        <main className="nf-main" id="top" tabIndex={-1}>
          <h1 className="sr-only">{alles ? "Nieuws" : view}</h1>
          {route.rubrieken ? null : <div className="nf-tabs">
            <div className="wrap">
              <Tabs data={data} view={view} onChange={setView} horizontaal />
              {filterBalk}
              {filterNote}
            </div>
          </div>}
          {filterBlad}
          <div id="rubriek-paneel" className="nf-panel" role="tabpanel" aria-labelledby={rubriekTabId(view)}>
          <Foutgrens key={view} code="CLIENT_FEED"><Suspense fallback={<p className="redactie-laden" role="status">Het nieuws wordt klaargezet…</p>}><Redactie items={zoekUitkomst} data={raw} view={view} bionic={bionic} onOpen={open} keepOrder={flt.f.sort !== "nieuw" || !!zoekterm.trim()} empty={zoekLeeg} footer={<Footer />} note={briefNote} zoekterm={zoekterm} heleWoorden={heleWoorden} rubrieken={!!route.rubrieken}><NewsFeed footer={<Footer />}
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
            empty={zoekLeeg}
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
                  {alles && <WeerKaart W={raw.weer} bionic={bionic} />}
                </Front>
              </div>
            }
          /></Redactie></Suspense></Foutgrens>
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
        <Tabs data={data} view={view} onChange={setView} horizontaal />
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
              enter={!appStatus.introDone && !rustig()}
              video={route.video}
              onOpen={(slug) => openFeed(view, slug)}
              onCloseFeed={() => closeFeed(view)}
              zoek={<ZoekActief query={zoekterm} onWis={() => wijzigZoekterm("")} klasse="feed-zoek" />}
            />
          </Suspense></Foutgrens>
        ) : (
          <NewsList introDone={appStatus.introDone}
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
