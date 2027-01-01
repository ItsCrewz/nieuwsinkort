import { officieleKaart } from "./aparte-kaart";
import { WeerKaart } from "./weer-kaart";
import { useAppBronnen } from "./app-bronnen";
import { FilterNotitie, GedeeldVerlopen, LaadStatus } from "./app-status";
import { huidigeRoute, useHashRoute, useRubriekAnimatie, type AppRoute } from "./app-route";
import { useAppZoeken, type Zoekfilters } from "./app-zoeken";
import { useData } from "./app-data";
import { useTheme } from "./app-thema";
import { TopBar } from "./app-topbar";
import { gedeeldeDagBeschikbaar } from "./gedeeldelink";
import { openBericht, registreerBerichten, stuurOudeBerichtlinkDoor, verlaatBerichtPadVoorHash, isBerichtPad, meldRoute } from "./berichtnavigatie";
import { Foutgrens, lazyHerstel } from "./foutgrens";
import { routeMetKaartovergang, rustig, scrollGedrag } from "./beweging";
import { artikelId } from "./artikelid";
import { ams } from "./tijd";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Bron, Cat, Item, View } from "./types";
import { bewaarFocusKeuze, browserSessieStorage, browserStorage, leesFocusKeuze, volgFocusKeuze } from "./focuslezen";
import { actieveBronnen, filterArtikelBronnen, itemBronSleutel } from "./sources";
import { soortVan, startSoort } from "./videosoort";
import { useVoorladen } from "./usevoorladen";
import { videoSlug, vindSlug } from "./slug";
import { FilterBalk, TIJD_LABEL, CAT_OPT, STANDAARD, houdVolgorde, filterNieuws, filterVideos, useFilters, useVideoKlok } from "./filters";
import { touchNu } from "./invoer";
import { volgGeluid } from "./geluid";
import { CAT_LABEL, rubriekTabId } from "./tabs";
import { viewHash, viewTitel } from "./route";
import { LeegMelding } from "./leegmelding";
import { bereidMeldingVoor } from "./melding";
import { zetMeerVersie } from "./meer";
import { heeftZoekinvoer, bronOpties, filterOpBron, zoeksuggesties, zoekItems, rangschikZoek } from "./zoek";
import { Zoekbalk, ZoekLeeg, type ZoekScope } from "./zoekbalk";
import { useKlok } from "./useklok";
import { markeerFeed } from "./app-route";
import { maakFeedNavigatie } from "./feedsluiten";
import { itemKey } from "./nieuws-hulp";
import { Tabs } from "./app-tabs";
import { ArtikelDetail, DetailView } from "./app-detail";
import { appStatus, Footer, Frame, PaginaIn, RubriekenBalk } from "./app-frame";

export { useData } from "./app-data";
export { useTheme } from "./app-thema";
export { NewsCard, KaartInhoud } from "./app-kaart";

// Niet-kritiek: pas laden als het blad opengaat (docs/architectuur.md#chunk-indeling)
const KopBewaard = lazyHerstel(() => import("./bewaar-knop").then((m) => ({ default: m.KopBewaard })));
const Redactie = lazyHerstel(() => import("./redactie"));
const NewsFeed = lazyHerstel(() => import("./app-nieuwsfeed").then((m) => ({ default: m.NewsFeed })));
const SourcesSheet = lazyHerstel(() => import("./sheet").then((m) => ({ default: m.SourcesSheet })));
const VideoGrid = lazyHerstel(() => import("./video").then((m) => ({ default: m.VideoGrid })));
const FilterBlad = lazyHerstel(() => import("./filters-blad").then((m) => ({ default: m.FilterBlad })));
const OverPagina = lazyHerstel(() => import("./over"));
const ContactPagina = lazyHerstel(() => import("./contact"));

// feed geopend vanuit het overzicht (dan is sluiten = history.back())
const feedNav = maakFeedNavigatie({ get location() { return window.location; }, get history() { return window.history; } });

function navigeerHash(hash: string) {
  if (!verlaatBerichtPadVoorHash(hash)) window.location.hash = hash;
}

// Alleen de klok als het van vandaag is, anders met datum: een terugval van weken oud mag nooit als "net" overkomen.
const tijdLabel = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" }) === new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" })
  ? new Date(ms).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
  : new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });

// /over en /contact: losse tekstpagina's op een eigen pad.
const statischePagina = () => typeof window === "undefined" ? undefined
  : window.location.hash === "#/over" ? "over" : /^\/(over|contact)(?:\.html|\/)?$/i.exec(window.location.pathname)?.[1].toLowerCase();

export default function App() {
  const pagina = statischePagina();
  const isStatisch = !!pagina;
  const { data: raw, error, offlineTijd, reload } = useData();
  zetMeerVersie(raw); // useData behoudt dezelfde referentie zolang de inhoud gelijk is (#1252)
  const laatstVerversd = useRef(0);
  // Rustige melding i.p.v. stil falen: bijwerken mislukt, of de AI-dagruimte is (bijna) op.
  const briefNote = [
    error && raw ? `Bijwerken lukt even niet; je ziet het nieuws van de laatste keer${offlineTijd !== null ? ` (van ${tijdLabel(offlineTijd)})` : ""}.` : "",
    raw?.uur?.ai === "op" ? "Samenvatten lukt even niet meer vandaag (dagruimte op). Nieuwe berichten staan er wel, met de tekst van de bron." : "",
  ].filter(Boolean).join(" ");
  const { theme, toggle } = useTheme();
  const { catalogStatus, catalogOpnieuw, off, setMany, reset, groups, index, filtered, data } = useAppBronnen(raw);
  registreerBerichten(raw?.items, raw?.gegenereerd);
  const [route, setRoute] = useState<AppRoute>(() => huidigeRoute());
  useEffect(() => {
    if (stuurOudeBerichtlinkDoor()) meldRoute();
  }, [raw]);
  // Ook een direct gedeeld bericht kan buiten de gefilterde lijst staan.
  const selectedItem = !isStatisch && route.selected && gedeeldeDagBeschikbaar(route.gedeeldeDag, raw?.gegenereerd)
    ? data?.items.find((i) => (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? raw?.items.find((i) => !officieleKaart(i) && (itemKey(i) === route.selected || artikelId(i) === route.selected)) ?? null
    : null;
  useLayoutEffect(() => {
    document.title = pagina
      ? pagina === "contact" ? "Contact · Nieuws in Kort" : "Over Nieuws in Kort"
      : selectedItem
        ? `${selectedItem.kop} – Nieuws in Kort`
        : route.rubrieken
          ? "Rubrieken · Nieuws in Kort"
          : viewTitel(route.view);
  }, [pagina, route.view, route.rubrieken, selectedItem]);
  useRubriekAnimatie(route);
  const [bionic, setBionic] = useState(() => leesFocusKeuze(browserStorage(), browserSessieStorage())); // lazy: geen flits van aan naar uit
  const [sheet, setSheet] = useState(false);
  const [fsheet, setFsheet] = useState(false);
  const sluitFilters = useCallback(() => setFsheet(false), []); // stabiel: FilterBlad herstelt anders focus bij elke filterwijziging (#623)
  const { zoekTijd, zoekBron, zoekBronNaam, zoekBronGewist, setZoekBronGewist, zoekmodus, zoekterm, alleenKoppen, heleWoorden, zoekRubriek, zoekPeriode, wijzigFilter, wijzigZoekterm, bewaarZoekopdracht, opgeslagenZoek, volgZoekroute, zoekInvoer, zoekbalkSleutel } = useAppZoeken();
  const focusZoekenNaRoute = useRef(false);
  const flt = useFilters();
  const [bewaardItems, setBewaardItems] = useState<Item[]>([]);
  // Gezet zolang Redactie bewaarde berichten toont; aanroepen brengt de rubriek terug (#1667).
  const [verlaatBewaard, setVerlaatBewaard] = useState<(() => void) | null>(null);
  const klok = useKlok(data, flt.f.tijd, flt.vorig);
  const videoKlok = useVideoKlok(route.video ? flt.f.tijd : "alles");
  const vids = useMemo(
    () => (data ? { filmpjes: filterVideos(data.filmpjes, flt.f, flt.vorig, data.gegenereerd) } : null),
    [data, flt.f, flt.vorig, klok, videoKlok]
  );
  useEffect(() => volgGeluid(), []); // ook zonder open speler de voorkeur uit andere tabbladen volgen (#1039)
  useEffect(() => bereidMeldingVoor(), []); // lege live-regio staat klaar vóór de eerste bewaarmelding (schermlezers)
  useVoorladen(vids, data?.gegenereerd, !!route.video); // thumbs vooraf in idle-tijd; video pas bij intentie (tab aanraken/focus)
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => volgFocusKeuze(setBionic), []); // Focus-lezen uit een ander tabblad direct overnemen (#1029)

  // Bewaar de lijstpositie vlak vóór openen, zodat scrollen zelf geen layoutmeting nodig heeft.
  const prevSel = useRef(route.selected);
  const lijstPlek = useRef({ view: route.view, y: 0 });
  const bewaarLijstPlek = useCallback(() => { lijstPlek.current.y = window.scrollY; }, []);
  const meetVoorScroll = useRef<(dy: number, doelkaart?: HTMLElement) => void>();
  const { geveegd, sluitVideoBijTerug } = useHashRoute(route, setRoute, setFocusKey, volgZoekroute, bewaarLijstPlek, meetVoorScroll);

  const geopendeHerhaalrij = useRef<string | null>(null);
  useLayoutEffect(() => {
    const was = prevSel.current;
    prevSel.current = route.selected;
    const plek = lijstPlek.current;
    if (!route.selected && !was && plek.view !== route.view) { plek.view = route.view; plek.y = 0; window.scrollTo(0, 0); return; }
    if (was === route.selected) return;
    const hoogte = window.innerHeight;
    const maxY = Math.max(0, document.documentElement.scrollHeight - hoogte);
    const scroll = (doel: number, doelkaart?: HTMLElement) => {
      const y = Math.max(0, Math.min(doel, maxY));
      meetVoorScroll.current?.(window.scrollY - y, doelkaart);
      window.scrollTo(0, y);
    };
    if (route.selected) scroll(0);
    else if (was) {
      const kaarten = [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(was)}"]`)].filter((el) => el.getClientRects().length > 0);
      const herhaalrij = was === geopendeHerhaalrij.current && kaarten.find((el) => el.classList.contains("besproken-herhaal"));
      // Focus en inklapanimatie gebruiken dezelfde kaart.
      const n = herhaalrij || kaarten[0];
      if (plek.view !== route.view) { plek.view = route.view; plek.y = 0; }
      const y = Math.min(plek.y, maxY);
      if (n) {
        if (!n.closest(".nf")) {
          const r = n.getBoundingClientRect();
          const top = r.top + window.scrollY;
          // Kies de scrollbestemming vóór de write, ook als de lijst intussen korter is.
          scroll(top + r.height < y || top > y + hoogte ? top + (r.height - hoogte) / 2 : y, n);
        } else meetVoorScroll.current?.(0, n);
        // Focus terug op de link/kaart (toetsenbord, schermlezer)
        const f = n instanceof HTMLAnchorElement ? n : n.querySelector<HTMLElement>("a[href]") ?? n;
        if (f === n && !n.hasAttribute("tabindex")) n.tabIndex = -1;
        f.focus({ preventScroll: true });
      } else {
        scroll(y);
        // Zoekknop alleen als er echt gezocht wordt, anders de hoofdinhoud
        (document.querySelector<HTMLElement>('.zoek-knop[aria-expanded="true"]') ?? document.querySelector<HTMLElement>("main#top"))?.focus({ preventScroll: true });
      }
    }
  }, [route.selected, route.view]);
  useLayoutEffect(() => {
    if (focusZoekenNaRoute.current && !route.selected && !route.bewaard && !isStatisch) {
      focusZoekenNaRoute.current = false;
      zoekInvoer.current?.focus();
    }
  }, [route.selected, route.bewaard, isStatisch]);


  useEffect(() => {
    if (data) appStatus.introDone = true;
  }, [data]);

  const setBionicPersist = (v: boolean) => {
    setBionic(v);
    bewaarFocusKeuze(browserStorage(), v, browserSessieStorage());
  };
  const gekozenVideo = useRef<string | null>(null);
  useEffect(() => {
    if (!route.video) gekozenVideo.current = null;
  }, [route.video]);
  const setView = (v: View) => {
    // Touch: Filmpjes opent meteen de verticale feed (sluiten gaat naar het overzicht); desktop houdt het overzicht met kopjes.
    if (v === "filmpjes" && data && touchNu()) {
      const fl = vids ?? data;
      const list = fl.filmpjes.filter((x) => soortVan(x) === startSoort(fl.filmpjes));
      if (list.length) {
        feedNav.geopend(false);
        gekozenVideo.current = videoSlug(list[0]);
        navigeerHash(`#/filmpjes/${encodeURIComponent(gekozenVideo.current)}`);
        return;
      }
    }
    if (!isBerichtPad() && viewHash(v) === (window.location.hash || "#/")) { verlaatBewaard?.(); return; }
    navigeerHash(viewHash(v));
  };
  const openFeed = useCallback((cat: "filmpjes", slug: string) => {
    gekozenVideo.current = slug;
    feedNav.geopend(true);
    navigeerHash(`#/${cat}/${encodeURIComponent(slug)}`);
  }, []);
  const closeFeed = useCallback((cat: "filmpjes") => {
    gekozenVideo.current = null;
    feedNav.sluit(cat);
  }, []);
  const goHome = () => {
    document.querySelector<HTMLButtonElement>(".zoek-sluit")?.click();
    if (isStatisch) { window.location.href = "/#/"; return; }
    if (isBerichtPad()) verlaatBerichtPadVoorHash("#/");
    else if (window.location.hash && window.location.hash !== "#/" && window.location.hash !== "#") window.location.hash = "#/";
    else {
      window.dispatchEvent(new Event("nf-top"));
      window.scrollTo({ top: 0, behavior: scrollGedrag() });
    }
  };

  const kanZoeken = !isStatisch && !!data && !route.gedeeldeDag;
  const filterBronnen = useCallback((item: Item) => filterArtikelBronnen(item, index, off), [index, off]);
  // Zoeken gaat over alles wat er is (#1629): het nieuws plus bewaarde berichten, los van rubriek en dagfilter. Uitgezette bronnen blijven uit.
  const corpus = useMemo(() => {
    if (!data) return [];
    const bekend = new Set(raw?.items.map((i) => artikelId(i) || itemKey(i)));
    const ouder = bewaardItems.flatMap((i) => {
      if (bekend.has(artikelId(i) || itemKey(i))) return [];
      const actief = filterBronnen(i);
      return actief ? [actief] : [];
    });
    return [...data.items, ...ouder];
  }, [data, raw, bewaardItems, filterBronnen]);
  const bronSleutel = useCallback((it: Item, b: Bron) => itemBronSleutel(index, it, b), [index]);
  const bronKeuzes = useMemo(() => bronOpties(corpus, bronSleutel), [corpus, bronSleutel]);
  const bronLabelGekozen = bronKeuzes.find((o) => o.sleutel === zoekBron)?.label;
  // Een bron die tijdens het zoeken wordt uitgezet verdwijnt uit de opties: keuze wissen en dat melden.
  useEffect(() => {
    if (!zoekBron || !data || bronLabelGekozen) return;
    setZoekBronGewist(zoekBronNaam.current || zoekBron.split("|").slice(1).join("|"));
    wijzigFilter("zoekBron", "");
  }, [zoekBron, data, bronLabelGekozen, wijzigFilter]);
  useEffect(() => { if (bronLabelGekozen) zoekBronNaam.current = bronLabelGekozen; }, [bronLabelGekozen]);
  const kiesZoekBron = (sleutel: string) => { setZoekBronGewist(""); wijzigFilter("zoekBron", sleutel); };
  const rubriekLabel = CAT_LABEL[zoekRubriek as Cat];
  const periodeLabel = TIJD_LABEL[zoekPeriode as keyof typeof TIJD_LABEL];
  const gekozen = [rubriekLabel, periodeLabel, bronLabelGekozen, (zoekTijd.begin || zoekTijd.einde) && "Tijdvenster"].filter(Boolean);
  const zoekcontext = kanZoeken && (heeftZoekinvoer(zoekterm) || gekozen.length > 0);
  const zoekt = zoekcontext && !route.bewaard;
  const open = useCallback((key: string, herhaal?: boolean) => {
    geopendeHerhaalrij.current = herhaal ? key : null;
    const zoekfilters = zoekt ? bewaarZoekopdracht() : undefined;
    markeerFeed(key);
    openBericht(key, { binnen: true, zoekfilters, kaart: huidigeRoute().view });
  }, [bewaarZoekopdracht, zoekt]);
  const naarZoekresultaten = () => {
    const zoekfilters = bewaarZoekopdracht();
    if (isBerichtPad()) { window.history.pushState({ zoekfilters }, "", `/${window.location.search}#/`); meldRoute(); }
    else { window.location.hash = "#/"; history.replaceState({ zoekfilters }, ""); }
  };
  const openZoekroute = () => {
    focusZoekenNaRoute.current = true;
    if (route.bewaard && window.history.state?.zoekTerug) window.history.back();
    else naarZoekresultaten();
  };
  // Eén definitie per lijst: voor wat je ziet én voor de vraag of er een kaart is om naar terug te vegen (#1809).
  const zoekBasisVoor = (z: Omit<Zoekfilters, "zoekmodus" | "alleenKoppen" | "heleWoorden">) => {
    let uit = filterOpBron(z.zoekRubriek ? corpus.filter((i) => i.cat === z.zoekRubriek) : corpus, z.zoekBron, bronSleutel);
    if (z.zoekPeriode) uit = filterNieuws(uit, { ...STANDAARD, tijd: z.zoekPeriode as "vandaag" }, flt.vorig, raw?.gegenereerd, false).items;
    return z.zoekTijd.pas?.(uit, raw?.gegenereerd) ?? uit;
  };
  const rubriekItems = (items: Item[], view: View) => view === "alles" ? items : items.filter((i) => i.cat === view);
  const rubriekUitkomst = (view: View) => filterNieuws(rubriekItems(data?.items ?? [], view), flt.f, flt.vorig, raw?.gegenereerd, view === "alles");
  // Pas bij het vegen en loslaten aangeroepen: tijdfilters zijn intussen doorgelopen.
  const heeftTerugKaart = () => {
    const { kaart, zoekfilters } = window.history.state ?? {};
    if (!kaart || !selectedItem || !routeMetKaartovergang(kaart)) return false;
    const z = zoekfilters === undefined ? undefined : opgeslagenZoek(zoekfilters);
    const lijst = z ? zoekItems(zoekBasisVoor(z), zoekterm, z.zoekmodus, z.alleenKoppen, z.heleWoorden) : rubriekUitkomst(kaart).items;
    return lijst.includes(selectedItem);
  };
  const zoekBasis = zoekt ? zoekBasisVoor({ zoekRubriek, zoekBron, zoekPeriode, zoekTijd }) : [];
  const zoekUitkomst = zoekt ? rangschikZoek(zoekItems(zoekBasis, zoekterm, zoekmodus, alleenKoppen, heleWoorden), zoekterm, zoekmodus, heleWoorden, raw?.gegenereerd) : [];
  const suggesties = zoekt && zoekterm.trim() && !zoekUitkomst.length ? zoeksuggesties(zoekBasis, zoekterm, alleenKoppen, zoekmodus, heleWoorden) : [];
  const wisZoekFilters = () => {
    if (history.state?.zoekfilters !== undefined) history.replaceState({ ...history.state, zoekfilters: undefined }, "");
    wijzigFilter("zoekRubriek", "");
    wijzigFilter("zoekPeriode", "");
    kiesZoekBron("");
    wijzigFilter("zoekTijd", {});
  };
  const zoekScope: ZoekScope | undefined = kanZoeken ? {
    tekst: gekozen.length ? `Gefilterd op ${gekozen.join(", ")}` : "Zoekt in alle rubrieken en beschikbare berichten",
    wis: wisZoekFilters,
    rubriek: { waarde: zoekRubriek, naam: rubriekLabel, opties: CAT_OPT.map((c) => [c.id, c.label]), onKies: (v) => wijzigFilter("zoekRubriek", v) },
    periode: { waarde: zoekPeriode, naam: periodeLabel, opties: (["vandaag", "3u", "1u"] as const).map((t) => [t, TIJD_LABEL[t]]), onKies: (v) => wijzigFilter("zoekPeriode", v) },
    tijdvenster: { ...zoekTijd, wijzig: (v) => wijzigFilter("zoekTijd", v) },
    bron: { opties: bronKeuzes, gekozen: zoekBron, label: bronLabelGekozen, onKies: kiesZoekBron, gewist: zoekBronGewist || undefined },
  } : undefined;
  const top = (
    <>
      <TopBar
        weer={raw?.weer ? <WeerKaart W={raw.weer} gegenereerd={raw.gegenereerd} /> : undefined}
        theme={theme}
        onTheme={toggle}
        bionic={bionic}
        onBionic={setBionicPersist}
        onHome={goHome}
        onSources={() => setSheet(true)}
        filtered={off.size}
        filters={kanZoeken && !route.selected && !route.rubrieken && !zoekt}
        zoeken={(
          <Zoekbalk
            key={zoekbalkSleutel}
            alleenKoppen={alleenKoppen}
            onAlleenKoppen={(v) => wijzigFilter("alleenKoppen", v)}
            heleWoorden={heleWoorden}
            onHeleWoorden={(v) => wijzigFilter("heleWoorden", v)}
            modus={zoekmodus}
            onModus={(v) => wijzigFilter("zoekmodus", v)}
            query={zoekterm}
            openZoekroute={route.selected || route.bewaard ? openZoekroute : undefined}
            onChange={(term) => {
              if (term && isStatisch) {
                // Ook /over en /contact worden een gewone approute, zodat het zoekveld zijn focus behoudt.
                focusZoekenNaRoute.current = true;
                window.history.pushState(null, "", `/${window.location.search}#/`);
                window.dispatchEvent(new Event("hashchange"));
              }
              wijzigZoekterm(term);
            }}
            aantal={zoekUitkomst.length}
            filtert={gekozen.length > 0}
            invoer={zoekInvoer}
            scope={zoekScope}
          />
        )}
      />
      <Suspense fallback={null}><KopBewaard data={raw} live={!error} onLijst={setBewaardItems} onOpen={isStatisch ? undefined : (e) => {
        if (!zoekt) return;
        const zoekfilters = bewaarZoekopdracht();
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          if (isBerichtPad()) window.history.replaceState({ ...window.history.state, zoekTerug: true, zoekfilters }, "", `/${window.location.search}#/bewaard`);
          else { window.location.hash = "#/bewaard"; window.history.replaceState({ zoekTerug: true, zoekfilters }, ""); }
          if (isBerichtPad()) meldRoute();
        }
      }} /></Suspense>
      {sheet ? (
        <Foutgrens code="CLIENT_SHEET" herstel={SourcesSheet.herstel}><Suspense fallback={null}>
          <SourcesSheet catalogStatus={catalogStatus} onOpnieuw={catalogOpnieuw} groups={groups} weer={raw?.weer?.bronnen ?? []} off={off} setMany={setMany} reset={reset} onClose={() => setSheet(false)} />
        </Suspense></Foutgrens>
      ) : null}
    </>
  );

  if (pagina) {
    const Pagina = pagina === "contact" ? ContactPagina : OverPagina;
    return (
      <Frame top={top}>
        <PaginaIn key={pagina}>
          <Foutgrens code={pagina === "contact" ? "CLIENT_CONTACT" : "CLIENT_OVER"} herstel={Pagina.herstel}>
            <Suspense fallback={null}>
              <Pagina />
            </Suspense>
          </Foutgrens>
          <Footer />
        </PaginaIn>
      </Frame>
    );
  }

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
        <PaginaIn key={`d-${route.selected}`}>
          <Foutgrens key={route.selected} code="CLIENT_DETAIL" herstel={DetailView.herstel}>
          <Suspense fallback={null}>
            <ArtikelDetail
              item={selectedItem}
              heeftTerugKaart={heeftTerugKaart}
              meerBronnen={off.size ? actieveBronnen(selectedItem, index, off) : undefined}
              filmpjes={data?.artikelVideos}
              dag={ams(Date.parse(raw.gegenereerd!)).iso}
              bionic={bionic}
              onBack={(opties) => {
                geveegd.current = !!opties?.geveegd;
                if (geveegd.current) setTimeout(() => { geveegd.current = false; }, 1000);
                if (window.history.state?.binnen) window.history.back();
                else if (zoekcontext) naarZoekresultaten();
                else if (isBerichtPad()) { window.history.replaceState(window.history.state, "", `/${window.location.search}#/`); meldRoute(); }
                else window.location.hash = "#/";
              }}
            />
          </Suspense>
          </Foutgrens>
          <Footer />
        </PaginaIn>
      </Frame>
    );
  }

  if (route.gedeeldeDag && !selectedItem) {
    return <GedeeldVerlopen dag={route.gedeeldeDag} top={top} footer={<Footer />} />;
  }

  const view = route.view;
  const isVideo = view === "filmpjes" && !zoekt;
  const hidden = filtered?.hidden ?? 0;
  const filterNote = <FilterNotitie aantal={off.size} hidden={hidden} onAanpassen={() => setSheet(true)} onReset={reset} />;
  const alles = view === "alles";
  const basisItems = rubriekItems(data.items, view);
  const uitkomst = isVideo ? null : rubriekUitkomst(view);
  const filterLeeg = <LeegMelding aantal={basisItems.length} ruwAantal={rubriekItems(raw.items, view).length} onAanpassen={() => setFsheet(true)} onReset={flt.reset} onBronnen={() => setSheet(true)} onBronnenReset={reset} />;
  const filterBalk = <FilterBalk u={uitkomst} f={flt.f} alles={alles} video={isVideo} onOpen={() => setFsheet(true)} />;
  const filterBlad = fsheet ? (
    <Foutgrens code="CLIENT_FILTER_SHEET" herstel={FilterBlad.herstel}><Suspense fallback={null}>
      <FilterBlad f={flt.f} set={flt.set} reset={flt.reset} u={uitkomst} bron={basisItems} catBron={data.items} vorig={flt.vorig} alles={alles} video={isVideo} onClose={sluitFilters} />
    </Suspense></Foutgrens>
  ) : null;
  const zoekLeeg = zoekt ? <ZoekLeeg query={zoekterm} bron={bronLabelGekozen} suggesties={suggesties} onSuggestie={(term) => { wijzigZoekterm(term); zoekInvoer.current?.focus(); }} onWis={() => { wijzigZoekterm(""); zoekInvoer.current?.focus(); }} onWisFilters={gekozen.length ? wisZoekFilters : undefined} /> : filterLeeg;
  const lijstItems = zoekt ? zoekUitkomst : uitkomst?.items ?? [];
  // De route is al bekend voordat de lazy Redactie zich meldt (#1667).
  const geenRubriek = !!route.bewaard || !!verlaatBewaard;
  const rubriekenBalk = zoekt || route.rubrieken ? null : (
    <RubriekenBalk>
      <Tabs data={data} view={view} onChange={setView} geen={geenRubriek} />
      {!isVideo && filterBalk}
      {filterNote}
    </RubriekenBalk>
  );

  if (!isVideo) {
    return (
      <Frame top={top} feed>
        <main className="nf-main" id="top" tabIndex={-1}>
          {!zoekt && <h1 className="sr-only">{alles ? "Nieuws" : view}</h1>}
          {rubriekenBalk}
          {filterBlad}
          <div id="rubriek-paneel" className="nf-panel" {...!(zoekt || geenRubriek) && { role: "tabpanel", "aria-labelledby": rubriekTabId(view) }}>
          <Foutgrens key={view} code="CLIENT_FEED"><Suspense fallback={<p className="redactie-laden" role="status">Het nieuws wordt klaargezet…</p>}><Redactie live={!error} zoeken={zoekt} terugZoeken={zoekcontext ? route.bewaard ? openZoekroute : naarZoekresultaten : undefined} filterBronnen={filterBronnen} items={lijstItems} data={raw} view={view} bionic={bionic} onOpen={open} keepOrder={zoekt || houdVolgorde(flt.f, zoekterm)} empty={zoekLeeg} footer={<Footer />} note={briefNote} zoekterm={route.bewaard ? "" : zoekterm} heleWoorden={heleWoorden} rubrieken={!!route.rubrieken} opZonderRubriek={setVerlaatBewaard}><NewsFeed footer={<Footer />}
            key={view}
            tab={view}
            ververs={reload}
            verversActief={!error}
            laatstVerversd={laatstVerversd}
            items={lijstItems}
            zoekterm={zoekterm}
            heleWoorden={heleWoorden}
            nieuwsdata={raw}
            keepOrder={zoekt || houdVolgorde(flt.f, zoekterm)}
            empty={zoekLeeg}
            bionic={bionic}
            focusKey={focusKey}
            onOpen={open}
          /></Redactie></Suspense></Foutgrens>
          </div>
        </main>
      </Frame>
    );
  }
  return (
    <Frame top={top} feed>
      <main className="nf-main" id="top" tabIndex={-1}>
        <h1 className="sr-only">Filmpjes</h1>
        {rubriekenBalk}
        {filterBlad}
        <div id="rubriek-paneel" className="nf-panel" role="tabpanel" aria-labelledby={rubriekTabId(view)}>
          <div className="redactie pagina-video">
            {filterBalk}
            {briefNote && <p className="redactie-melding" role="status">{briefNote}</p>}
            <Foutgrens key={view} code="CLIENT_VIDEO" herstel={VideoGrid.herstel}><Suspense fallback={null}>
              <VideoGrid
                key={view}
                cat="filmpjes"
                list={vids?.filmpjes ?? []}
                bionic={bionic}
                bronFilter
                enter={!appStatus.introDone && !rustig()}
                video={route.video}
                gedeeldeFilm={route.video ? vindSlug(data.filmpjes, route.video) : null}
                naKlik={!!route.video && route.video === gekozenVideo.current}
                onOpen={(slug) => openFeed("filmpjes", slug)}
                onCloseFeed={() => closeFeed("filmpjes")}
                sluitVideoBijTerug={sluitVideoBijTerug}
              />
            </Suspense></Foutgrens>
            <Footer />
          </div>
        </div>
      </main>
    </Frame>
  );
}
