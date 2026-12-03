import { filterZoekTijd, valideerZoekTijd } from "./zoek-tijdvenster";
import { gedeeldeDagBeschikbaar } from "./gedeeldelink";
import { useTrekverversen } from "./trekverversen";
import { Foutgrens, lazyHerstel } from "./foutgrens";
import { bewaarNieuwspositie, herstelNieuwspositie, leesNieuwspositie, type Nieuwspositie } from "./nieuwspositie";
import { flushSync } from "react-dom";
import { DUUR, animeer, kanOvergang, metOvergang, rustig, scrollGedrag } from "./beweging";
import { artikelId } from "./artikelid";
import { ams } from "./tijd";
import { toonBekendmaking } from "./bekendmaking";
import { relevantePunten, verzamelUrl } from "./puntenrelevantie";
import { Suspense, memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bron, Data, Item, View } from "./types";
import { BionicText, FocusSwitch } from "./ui";
import { bewaarFocusKeuze, browserSessieStorage, browserStorage, leesFocusKeuze, ruimOudeFocusKeuzeOp, volgFocusKeuze } from "./focuslezen";
import { actieveBronnen, buildSources, itemBronSleutel, migreerBronKeuzes, useCatalog, useFiltered, useSourceFilter } from "./sources";
import { Icon, IconSprite } from "./icons";
import { playerFor, soortVan, startSoort } from "./videosoort";
import { sorteerOpGroep } from "./filmgroep";
import { useVoorladen } from "./usevoorladen";
import { videoSlug } from "./slug";
import { zaaiSamenvattingen } from "./samenvattingcache";
import { schoon } from "./schoon";
import { valideer } from "./valideer";
import { debug } from "./debug";
import { Beelden, Thumb } from "./beelden";
import { FilterBalk, TIJD_LABEL, filterNieuws, filterVideos, useFilters, useVideoKlok } from "./filters";
import { veiligeUrl } from "./url";
import { herindeel } from "./regio";
import { bronnenTekst, fotos, heeftLeesVerder, leesVerderNaam } from "./leesverder";
import { touchNu } from "./invoer";
import { volgGeluid } from "./geluid";
import { laadData, neemVroegeData } from "./vroeg";
import { CAT_LABEL, rubriekTabId, wisselRichting } from "./tabs";
import { TabBriefing, kopKompact } from "./tabbriefing";
import { parseHash, viewHash, viewTitel, type Route } from "./route";
import { FeedNavigatie } from "./feednavigatie";
import { LeegMelding } from "./leegmelding";
import { prefetchMeer, voorlaadMeer, zetMeerVersie } from "./meer";
import { bewaakGrens, heeftGisteren, kiesNieuweData, verwijderGisteren } from "./vandaag";
import { heeftZoekinvoer, bronOpties, filterOpBron, zoeksuggesties, zoekItems, zoekBereik, rangschikKoptreffers, markeerDelen, zoekFragment, normaliseer, scopeTekst, leesZoekterm, schrijfZoekterm, zelfdeZoekselectie, type Zoekselectie, type Zoekmodus } from "./zoek";
import { Zoekbalk, ZoekActief, ZoekLeeg, resultatenId, type ZoekScope } from "./zoekbalk";
import { useKlok } from "./useklok";
import { maakFeedNavigatie } from "./feedsluiten";
import { amsterdamTime, bronLabel, cap, itemKey, pickLead, sortItems } from "./nieuws-hulp";
import { WeatherBox } from "./app-weer";
import { Briefing, Tabs } from "./app-tabs";
import { feedToetsDoel } from "./toetsdoel";

// Niet-kritiek: pas laden als het blad opengaat (docs/architectuur.md#chunk-indeling)
const SourcesSheet = lazyHerstel(() => import("./sheet").then((m) => ({ default: m.SourcesSheet })));
const VideoGrid = lazyHerstel(() => import("./video").then((m) => ({ default: m.VideoGrid })));
let detailModule: typeof import("./detail") | undefined;
let detailBelofte: Promise<typeof import("./detail")> | undefined;
const laadDetail = () => detailBelofte ??= import("./detail").then((m) => (detailModule = m), (e) => { detailBelofte = undefined; throw e; });
const DetailView = lazyHerstel(() => laadDetail().then((m) => ({ default: m.DetailView })));
// Houd het componenttype gelijk zolang een artikel openstaat, ook als de module intussen laadt.
function ArtikelDetail(props: React.ComponentProps<typeof DetailView>) {
  const [Component] = useState(() => detailModule?.DetailView ?? DetailView);
  return <Component {...props} />;
}
const FilterBlad = lazyHerstel(() => import("./filters-blad").then((m) => ({ default: m.FilterBlad })));


const ALLES_FIRST = 24; // op "Home" eerst zoveel kaarten, daarna "Toon alle"
const THEME_KEY = "nieuwsinkort-thema";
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
type OpenFn = (k: string) => void;
function useOpen(key: string, onOpen: OpenFn) {
  return (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onOpen(key);
  };
}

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
function fitCard(el: HTMLElement) {
  const sum = el.querySelector<HTMLElement>(".nc-sum");
  el.classList.remove("fit-imgsm", "fit-imgxs", "fit-noimg", "fit-nopts", "fit-scroll");
  el.querySelectorAll<HTMLElement>(".nc-pts li").forEach((li) => (li.hidden = false));
  if (sum) {
    sum.classList.remove("clamp");
    sum.style.removeProperty("--sum-lines");
  }
  const over = () => el.scrollHeight - el.clientHeight > 1;
  if (!el.clientHeight || !over()) return;
  // eerst de foto kleiner, dan de punten en samenvatting, als laatste de foto weg
  el.classList.add("fit-imgsm");
  if (!over()) return;
  // punten één voor één van achteren weghalen; pas als er geen meer past, de hele lijst weg
  const pts = [...el.querySelectorAll<HTMLElement>(".nc-pts li")];
  for (let k = pts.length - 1; k >= 0 && over(); k--) pts[k].hidden = true;
  if (pts.length && !over()) return;
  if (pts.length) el.classList.add("fit-nopts");
  if (sum) {
    const lh = parseFloat(getComputedStyle(sum).lineHeight) || 26;
    const lines = Math.round(sum.getBoundingClientRect().height / lh);
    let keep = lines - Math.ceil((el.scrollHeight - el.clientHeight) / lh);
    sum.classList.add("clamp");
    for (keep = Math.max(2, Math.min(keep, lines)); ; keep--) {
      sum.style.setProperty("--sum-lines", String(keep));
      if (!over() || keep <= 2) break;
    }
    if (!over()) return;
  }
  if (el.querySelector(".nc-img")) {
    el.classList.add("fit-imgxs");
    if (!over()) return;
    el.classList.add("fit-noimg");
    if (!over()) return;
  }
  el.classList.add("fit-scroll");
}

const KAARTEN_VOORAF = 6, KAARTEN_VOORUIT = 6; // kaarten met inhoud bij de start / vooruit vanaf de huidige kaart

// De kaart blijft altijd staan (zelfde hoogte, scroll-snap, data-id, aria-label); de inhoud wordt pas gemount als de kaart bijna aan de beurt is (zie NewsFeed: `mount`).
export const NewsCard = memo(function NewsCard({ item, i, total, bionic, onOpen, leeg, zoekterm, heleWoorden = false }: { item: Item; i: number; total: number; bionic: boolean; onOpen: OpenFn; leeg?: boolean; zoekterm: string; heleWoorden?: boolean }) {
  const pad = artikelId(item) || itemKey(item);
  return (
    <div className={`nc cat-${item.cat}`} data-id={pad} data-i={i} role="group" aria-label={`${i + 1} van ${total}: ${item.kop}`}>
      {leeg ? null : <KaartInhoud item={item} i={i} bionic={bionic} onOpen={onOpen} zoekterm={zoekterm} heleWoorden={heleWoorden} />}
    </div>
  );
});

export function KaartInhoud({ item, i, bionic, onOpen, zoekterm, heleWoorden = false }: { item: Item; i: number; bionic: boolean; onOpen: OpenFn; zoekterm: string; heleWoorden?: boolean }) {
  const key = itemKey(item);
  const cardRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    // Alleen kaarten in/naast beeld passend maken: 150+ kaarten tegelijk meten blokkeert een iPhone seconden lang.
    let raf = 0, near = false, dirty = true;
    const meetNabij = () => { const r = el.getBoundingClientRect(); return r.top < innerHeight * 3 && r.bottom > -innerHeight * 2; };
    let io: IntersectionObserver | null = null;
    const run = () => {
      dirty = true;
      if (!io) near = meetNabij(); // zonder IO is near anders mogelijk verouderd
      if (!near) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { dirty = false; fitCard(el); });
    };
    if (meetNabij()) { near = true; dirty = false; fitCard(el); }
    io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; if (near && dirty) run(); }, { rootMargin: "200% 0px" });
    io?.observe(el);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(run);
    ro?.observe(el);
    // Zonder IO: alleen meten als de kaart nog gepast moet worden, hooguit één keer per frame.
    let scrollRaf = 0;
    const controleerNabij = () => {
      if (!dirty || scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; if (dirty) run(); });
    };
    const bijResize = run;
    if (!io) window.addEventListener("scroll", controleerNabij, { capture: true, passive: true });
    if (!ro || !io) window.addEventListener("resize", bijResize);
    el.addEventListener("nc-dirty", run);
    document.fonts?.ready.then(run).catch(() => {});
    return () => {
      ro?.disconnect();
      io?.disconnect();
      if (!io) window.removeEventListener("scroll", controleerNabij, true);
      cancelAnimationFrame(scrollRaf);
      if (!ro || !io) window.removeEventListener("resize", bijResize);
      el.removeEventListener("nc-dirty", run);
      cancelAnimationFrame(raf);
    };
  }, [bionic, item, zoekterm, heleWoorden]);
  const pad = artikelId(item) || key; // #1278: eigen id i.p.v. kopsleutel, zodat dubbele koppen het eigen bericht openen
  const click = useOpen(pad, onOpen);
  const beelden = useMemo(() => fotos(item), [item]);
  const refit = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 3 && r.bottom > -innerHeight * 2) requestAnimationFrame(() => fitCard(el));
    else el.dispatchEvent(new Event("nc-dirty")); // wordt bij in-beeld-komen alsnog gepast (ResizeObserver/IO)
  }, []);
  const bronnen = item.bronnen ?? [];
  const first = bronnen[0];
  const tekst = toonBekendmaking(item);
  const sum = tekst.ai || tekst.samenvatting;
  const punten = (item.bronnen?.some((b) => verzamelUrl(b.href)) ? relevantePunten(item.punten ?? [], item.kop, item.ai, item.samenvatting) : item.punten ?? []).slice(0, 3);
  const meer = heeftLeesVerder(item);
  // Hover en toetsenbordfocus zijn dezelfde (begrensde) intentie; focus opent of verplaatst niets.
  const intentie = () => { laadDetail().catch(() => {}); voorlaadMeer(item); };
  const fragment = zoekterm.trim() ? zoekFragment(item, zoekterm, [item.kop, sum, ...punten], undefined, heleWoorden) : null;
  return (
    <article ref={cardRef} className={`nc-in ${beelden.length ? "has-img" : "no-img"}`}>
      <div className="nc-body">
      {beelden.length ? <Beelden urls={beelden} eager={i < 2} voorrang={false} /* eerste kaart ligt onder de kop, niet boven de vouw: geen hoge prioriteit */ className="nc-img" onChange={refit} /> : <span className="nc-rule" aria-hidden="true" />}
      <div className="nc-meta">
        <span className="nc-cat">{CAT_LABEL[item.cat] ?? item.cat}</span>
        {item.tijd ? <time className="tnum">{item.tijd}</time> : null}
        {item.ruw ? <span>nog niet samengevat</span> : null}
        <span className="nc-src" title={bronnen.map((b) => b.site).join(", ")}>
          {bronnen.length ? bronLabel(bronnen) : "Geen bron"}
        </span>
      </div>
      <h2 className="nc-title">
        <a href={`#/bericht/${pad}`} onClick={click} onPointerDown={laadDetail} onMouseEnter={laadDetail}>
          <ZoekTekst tekst={item.kop} query={zoekterm} heleWoorden={heleWoorden} />
        </a>
      </h2>
      {sum ? (
        <p className="nc-sum bn">
          <ZoekTekst tekst={sum} query={zoekterm} heleWoorden={heleWoorden} bionic={bionic} />
        </p>
      ) : null}
      {fragment ? (
        <p className="nc-zoek">
          <span className="nc-zoek-l">Gevonden in {fragment.label.toLowerCase()}: </span>
          {fragment.delen.map((d, k) => d.markeer ? <mark key={k}>{d.tekst}</mark> : d.tekst)}
        </p>
      ) : null}
      {punten.length ? (
        <ul className="nc-pts">
          {punten.map((t, k) => (
            <li key={k} className="bn">
              {zoekterm.trim() ? <ZoekTekst tekst={t} query={zoekterm} heleWoorden={heleWoorden} bionic={bionic} /> : <BionicText text={t} on={bionic} />}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="nc-act">
        <div className="nc-act-row">
        {meer ? (
          <a className="btn" href={`#/bericht/${pad}`} aria-label={leesVerderNaam(item.kop)} onClick={click} onPointerDown={() => { void laadDetail(); void prefetchMeer(item); }} onMouseEnter={intentie} onFocus={intentie}>
            Lees verder
          </a>
        ) : null}
        {first ? (
          <a className={`btn${meer ? " ghost" : ""}`} href={veiligeUrl(first.href)} target="_blank" rel="noopener noreferrer">
            <span>Origineel bij {first.site}</span>
            <Icon name="ext" />
          </a>
        ) : null}
        </div>
        {bronnen.length > 1 ? <span className="nc-more">+{bronnen.length - 1} {bronnen.length === 2 ? "bron" : "bronnen"}</span> : null}
      </div>
      </div>
    </article>
  );
}

function ZoekTekst({ tekst, query, bionic = false, heleWoorden = false }: { tekst: string; query: string; bionic?: boolean; heleWoorden?: boolean }) {
  return <>{markeerDelen(tekst, query, heleWoorden).map((deel, i) => deel.markeer ? <mark key={i}><BionicText text={deel.tekst} on={bionic} /></mark> : <BionicText key={i} text={deel.tekst} on={bionic} />)}</>;
}

function NewsFeed({ tab, items, nieuwsdata, head, bionic, focusKey, onOpen, keepOrder, empty, kompakt, samenvatting, zoekterm, heleWoorden = false, ververs, verversActief, laatstVerversd }: { ververs: () => Promise<boolean | undefined>; verversActief: boolean; laatstVerversd: { current: number }; tab: string; items: Item[]; nieuwsdata: unknown; zoekterm: string; heleWoorden?: boolean; head: ReactNode; kompakt?: boolean; samenvatting?: boolean; bionic: boolean; focusKey: string | null; onOpen: OpenFn; keepOrder?: boolean; empty?: ReactNode }) {
  const sorted = useMemo(() => {
    if (keepOrder) return items;
    const s = sortItems(items);
    const li = pickLead(s);
    return li > 0 ? [s[li], ...s.filter((_, k) => k !== li)] : s;
  }, [items, keepOrder]);
  const ref = useRef<HTMLDivElement>(null);
  const trek = useTrekverversen(ref, verversActief, ververs, laatstVerversd);
  const railRef = useRef<HTMLSpanElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const [idx, setIdx] = useState(-1); // -1 = de "vandaag"-kaart met samenvatting en weer
  const idxRef = useRef(idx);
  idxRef.current = idx;
  // Richting van de tellerwissel (= scrollrichting); niet bij de eerste weergave.
  const telVorig = useRef(idx);
  const telRichting = useRef("");
  if (telVorig.current !== idx) { telRichting.current = idx > telVorig.current ? "nf-op" : "nf-neer"; telVorig.current = idx; }
  const total = sorted.length;
  const positie = useRef<Nieuwspositie | null>(leesNieuwspositie(tab));
  const [nieuw, setNieuw] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ids = sorted.map((item) => artikelId(item) || itemKey(item));
    const oud = positie.current;
    if (oud) {
      const herstel = herstelNieuwspositie(oud, ids);
      const kaart = Array.from(el.querySelectorAll<HTMLElement>(".nc")).find((c) => c.dataset.id === herstel.id);
      if (kaart) {
        el.scrollTop = kaart.offsetTop + oud.offset;
        const i = ids.indexOf(herstel.id!);
        setIdx(i);
        [kaart.previousElementSibling, kaart, kaart.nextElementSibling].forEach((x) => { if (x instanceof HTMLElement && x.classList.contains("nc")) x.dataset.b = "1"; });
      } else el.scrollTop = 0;
      positie.current = { id: herstel.id, offset: herstel.id ? oud.offset : 0, volgorde: ids, nieuw: herstel.nieuw };
      setNieuw(herstel.nieuw.length);
    } else positie.current = { id: null, offset: 0, volgorde: ids, nieuw: [] };
    bewaarNieuwspositie(tab, positie.current);
  }, [nieuwsdata, tab]);
  // Alleen de eerste kaarten + een venster rond de huidige positie krijgen inhoud (DOM 7600 -> ~1500 elementen); lege kaarten houden dezelfde hoogte.
  const focusIdx = focusKey ? sorted.findIndex((x) => (artikelId(x) || itemKey(x)) === focusKey) : -1;
  const mountRef = useRef(0);
  mountRef.current = Math.max(mountRef.current, Math.min(total, Math.max(KAARTEN_VOORAF, idx + 1 + KAARTEN_VOORUIT, focusIdx + 1 + KAARTEN_VOORUIT)));
  const mount = mountRef.current;

  // Positie bijhouden: één rAF per scrollframe, state alleen bij een nieuwe kaart; de balk via transform.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let opgeslagen = positie.current;
    const read = () => {
      raf = 0;
      const cards = el.querySelectorAll<HTMLElement>(".nc");
      const y = el.scrollTop + el.clientHeight * 0.4;
      let cur = -1;
      for (let k = 0; k < cards.length; k++) if (cards[k].offsetTop <= y) cur = k;
      if (cur !== idxRef.current) setIdx(cur);
      const boven = Array.from(cards).reverse().find((c) => c.offsetTop <= el.scrollTop + 1);
      const opTop = el.scrollTop < 60;
      const p = positie.current;
      if (p) {
        const id = boven?.dataset.id ?? null;
        positie.current = { ...p, id, offset: boven ? el.scrollTop - boven.offsetTop : 0, nieuw: opTop ? [] : p.nieuw };
        if (opTop && p.nieuw.length) setNieuw(0);
        if (id !== p.id || (opTop && p.nieuw.length)) {
          bewaarNieuwspositie(tab, positie.current);
          opgeslagen = positie.current;
        }
      }
      const max = el.scrollHeight - el.clientHeight;
      startRef.current?.classList.toggle("off", el.scrollTop > 60);
      if (railRef.current) railRef.current.style.transform = `scaleY(${max > 0 ? Math.min(1, el.scrollTop / max) : 0})`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    read();
    // Kaart-entree (DOM-klassen, geen React-render): kaarten die bij het mounten buiten beeld liggen krijgen 'wacht' en spelen eenmalig 'in' af als ze in beeld komen.
    // Kaarten die al in beeld staan (eerste kaart, LCP) of die bij terug-uit-artikel horen, en alles bij reduced motion, krijgen niets.
    const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
      (es) => es.forEach((e) => {
        if (!e.isIntersecting) return;
        const c = e.target as HTMLElement;
        if (c.classList.contains("wacht")) { c.classList.remove("wacht"); c.classList.add("in"); }
        io?.unobserve(c);
      }),
      { root: el, threshold: 0.35 }
    );
    const cards = io ? Array.from(el.querySelectorAll<HTMLElement>(".nc")) : [];
    const nieuw = cards.filter((c) => !c.dataset.b); // bij een herrun (nieuwe data) alleen nieuwe kaarten beoordelen
    const vr = el.getBoundingClientRect();
    const rects = nieuw.map((c) => c.getBoundingClientRect()); // eerst alles meten, dan schrijven
    nieuw.forEach((c, k) => {
      c.dataset.b = "1";
      if (!rustig() && !(rects[k].bottom > vr.top && rects[k].top < vr.bottom)) c.classList.add("wacht");
    });
    cards.forEach((c) => c.classList.contains("wacht") && io?.observe(c));
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf) { cancelAnimationFrame(raf); read(); }
      if (positie.current && positie.current !== opgeslagen) bewaarNieuwspositie(tab, positie.current);
      io?.disconnect();
    };
  }, [sorted, tab]);

  // Terug uit een bericht: meteen weer op die kaart.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !focusKey || positie.current?.id) return;
    const n = el.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusKey)}"]`);
    if (!n) return;
    el.scrollTop = n.offsetTop;
    // doelkaart en buren: geen entree (dataset.b voorkomt 'wacht' in het IO-effect)
    const c = n.closest<HTMLElement>(".nc");
    [c?.previousElementSibling, c, c?.nextElementSibling].forEach((x) => { if (x instanceof HTMLElement && x.classList.contains("nc")) x.dataset.b = "1"; });
  }, [focusKey]);

  const go = useCallback((to: number) => {
    const el = ref.current;
    if (!el) return;
    const cards = el.querySelectorAll<HTMLElement>(".nc");
    const k = Math.max(-1, Math.min(cards.length - 1, to));
    el.scrollTo({ top: k < 0 ? 0 : cards[k].offsetTop, behavior: scrollGedrag() });
  }, []);

  // Pijltjes, PageUp/Down, spatie, j/k, Home/End
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input,textarea,select,[contenteditable],.sheet,.menu,[role=dialog]") || document.querySelector(".sheet,.feed"))) return;
      if (!feedToetsDoel(t, ref.current)) return;
      const k = e.key;
      // spatie/Enter op een knop, link of ander bedienbaar element: native activatie laten werken
      if ((k === " " || k === "Enter") && t && t.closest("button,a,input,textarea,select,summary,[role=button],[contenteditable]")) return;
      let to: number | null = null;
      if (k === "ArrowDown" || k === "PageDown" || k === "j" || (k === " " && !e.shiftKey)) to = idxRef.current + 1;
      else if (k === "ArrowUp" || k === "PageUp" || k === "k" || (k === " " && e.shiftKey)) to = idxRef.current - 1;
      else if (k === "Home") to = -1;
      else if (k === "End") to = 1e6;
      if (to === null) return;
      if (t && t.closest(".tabs") && (k === "ArrowUp" || k === "ArrowDown")) return;
      // Lees eerst de rest van de actieve lange kaart, ook als de focus buiten de kaart staat.
      const richting = k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey) ? 1
        : k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey) ? -1 : 0;
      const kaart = ref.current?.querySelectorAll<HTMLElement>(".nc")[idxRef.current]?.querySelector<HTMLElement>(".nc-in.fit-scroll");
      if (richting && kaart && (richting > 0 ? kaart.scrollTop + kaart.clientHeight < kaart.scrollHeight - 1 : kaart.scrollTop > 1)) {
        e.preventDefault();
        const stap = k.startsWith("Arrow") ? 40 : Math.max(40, kaart.clientHeight * 0.8);
        kaart.scrollTop += richting * stap;
        return;
      }
      e.preventDefault();
      go(to);
    };
    const onTop = () => go(-1);
    window.addEventListener("keydown", onKey);
    window.addEventListener("nf-top", onTop);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("nf-top", onTop);
    };
  }, [go]);

  return (
    <div className="nf-box">
      <div className={`ptr${trek.trekt ? " trekt" : ""}${trek.afstand >= 56 ? " klaar" : ""}`} style={{ transform: `translateY(${trek.verminderd ? (trek.afstand >= 56 ? 56 : 0) : trek.afstand}px)` }} role="status" aria-live="polite">
        <span className="ptr-pijl" style={{ transform: `rotate(${trek.verminderd ? 0 : Math.min(trek.afstand / 56, 1) * 180}deg)` }} aria-hidden="true">↓</span>
        {(trek.status || (trek.verminderd && trek.afstand >= 56)) && <span>{trek.status || "Loslaten om te verversen"}</span>}
      </div>
      <div className="nf" id={resultatenId} ref={ref} tabIndex={-1} role="region" aria-label={zoekterm.trim() && total > 0 ? `Zoekresultaten, ${total} berichten` : "Berichten, één per scherm"}>
        <div className={kompakt ? `nc-head kompakt${samenvatting ? " samenvatting" : ""}` : "nc-head"}>{head}</div>
        {total === 0 ? (
          empty ?? <div className="empty">
            <Icon name="clock" />
            Nog geen berichten van vandaag in deze rubriek. Het eerste nieuws van vandaag komt rond 05:00–06:00.
          </div>
        ) : (
          sorted.map((it, i) => <NewsCard key={itemKey(it)} item={it} i={i} total={total} bionic={bionic} onOpen={onOpen} leeg={i >= mount} zoekterm={zoekterm} heleWoorden={heleWoorden} />)
        )}
        <div className="nc-end">
          <Footer />
        </div>
      </div>
      {nieuw > 0 && <div className="nf-nieuw" role="status"><button type="button" onClick={() => { if (positie.current) { positie.current.nieuw = []; bewaarNieuwspositie(tab, positie.current); } setNieuw(0); go(-1); }}>{nieuw} nieuwe {nieuw === 1 ? "artikel" : "artikelen"}</button><button type="button" aria-label="Melding sluiten" onClick={() => { if (positie.current) { positie.current.nieuw = []; bewaarNieuwspositie(tab, positie.current); } setNieuw(0); }}>×</button></div>}
      {total > 0 ? (
        <>
        <FeedNavigatie verborgen={idx < 0}>
          <span className="nf-rail">
            <span ref={railRef} />
          </span>
          <div className={`nf-pos ${idx >= 0 ? "on" : ""}`}>
            <button type="button" className="nf-btn" aria-label="Vorig bericht" onClick={() => go(idx - 1)}>
              <Icon name="chevup" />
            </button>
            <span className="tnum" aria-live="polite">
              <span key={idx} className={`nf-n ${telRichting.current}`}>{Math.max(1, idx + 1)}/{total}</span>
            </span>
            <button type="button" className="nf-btn" aria-label="Volgend bericht" onClick={() => go(idx + 1)}>
              <Icon name="chevdown" />
            </button>
          </div>
        </FeedNavigatie>
          {idx < 0 ? (
            <button type="button" ref={startRef} className="nf-start" onClick={() => go(0)}>
              {total} berichten
              <Icon name="chevdown" />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

let afgewezenBerichten = 0;
// ---------------------------------------------------------------- data + thema
export function useData() {
  const volgnummer = useRef(0);
  const generatie = useRef<string | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    const aanvraag = ++volgnummer.current;
    try {
      const antwoord = await laadData(neemVroegeData());
      if (aanvraag !== volgnummer.current) return;
      const gevalideerd = valideer(antwoord);
      afgewezenBerichten = gevalideerd.afgewezen;
      const d = schoon(gevalideerd.data as Data); // ook hier ontdubbelen: statische data zonder Pages Function
      d.items ??= [];
      d.items = d.items.map(herindeel); // ook statische/oude data: buitenland uit "nl" halen
      d.filmpjes ??= [];
      zaaiSamenvattingen(d.samenvattingen);
      d.dumpert ??= [];
      d.dumpert = d.dumpert.filter((v) => !!playerFor(v)); // alleen echte, afspeelbare filmpjes
      d.filmpjes = sorteerOpGroep(d.filmpjes.map((v) => ({ ...v, soort: soortVan(v) }))); // Shorts of Journaals; op onderwerpgroep (#459): Sport onderaan, ook voor de volgorde van doorlopend kijken
      const nieuw = !!generatie.current && Date.parse(d.gegenereerd || "") > Date.parse(generatie.current);
      if (!generatie.current || nieuw) generatie.current = d.gegenereerd;
      setData((prev) => kiesNieuweData(prev, verwijderGisteren(d, Date.now())));
      setError(false);
      return nieuw;
    } catch {
      if (aanvraag === volgnummer.current) setError(true);
    }
  }, []);
  useEffect(() => {
    load();
    // ververs als je terugkomt op het tabblad, en elk kwartier
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 15 * 60 * 1000);
    return () => {
      volgnummer.current++;
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(t);
    };
  }, [load]);
  // Gisteren-video's weg rond de eerstvolgende 10:00 (één timer, geen controle per seconde); een nieuwe `data` herplant, zonder gisteren-items stopt het (#1125)
  const metGisteren = heeftGisteren(data);
  useEffect(() => (metGisteren ? bewaakGrens(() => setData((d) => d && verwijderGisteren(d, Date.now()))) : undefined), [metGisteren, data]);
  return { data, error, reload: load };
}

type Theme = "light" | "dark";
function systemTheme(): Theme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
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
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || savedTheme() || systemTheme());
  const handmatig = useRef(false);
  useLayoutEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = () => {
      if (!handmatig.current && !savedTheme()) setTheme(mq.matches ? "dark" : "light");
    };
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  // Direct wisselen: geen kleurovergang op elk element (dat hapert), één repaint en klaar.
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    handmatig.current = true;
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

// ---------------------------------------------------------------- app
function TopBar({
  theme,
  onTheme,
  bionic,
  onBionic,
  onHome,
  onSources,
  filtered,
  zoeken,
}: {
  zoeken?: ReactNode;
  theme: Theme;
  onTheme: () => void;
  bionic: boolean;
  onBionic: (v: boolean) => void;
  onHome: () => void;
  onSources: () => void;
  filtered: number;
}) {
  const vorigFiltered = useRef(filtered);
  const pop = vorigFiltered.current !== filtered;
  useEffect(() => { vorigFiltered.current = filtered; });
  return (
    <header className="topbar">
      <div className="bar">
        <a
          className="brand"
          href="#/"
          aria-label="Nieuws in het kort, naar de voorpagina"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          <span className="mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Nieuws in het kort
        </a>
        <div className="ctrls">
          <FocusSwitch value={bionic} onChange={onBionic} />
          {zoeken}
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
          <button type="button" className="iconbtn tema" data-actief={theme} aria-label={theme === "dark" ? "Schakel naar lichte modus" : "Schakel naar donkere modus"} onClick={onTheme}>
            <Icon name="sun" className="tm-zon" />
            <Icon name="moon" className="tm-maan" />
          </button>
        </div>
      </div>
    </header>
  );
}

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
  const [zoekTijd, setZoekTijd] = useState({ begin: "", einde: "" });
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
  const zoekItemsBron = zoekFilter && data ? filterZoekTijd(filterOpBron(zoekBereik(zoekAlles, data.items, zoekFilter.items), zoekBron, bronSleutel), zoekTijd.begin, zoekTijd.einde, Date.parse(raw?.gegenereerd || "") || Date.now(), Date.now()) : [];
  const zoekUitkomst = zoekFilter && data ? rangschikKoptreffers(zoekItems(zoekItemsBron, zoekterm, zoekmodus, alleenKoppen, heleWoorden), zoekterm, zoekmodus, heleWoorden) : [];
  const suggesties = useMemo(() => zoekFilter && data && zoekterm.trim() && !zoekUitkomst.length ? zoeksuggesties(zoekItemsBron, zoekterm, alleenKoppen, zoekmodus, heleWoorden) : [], [zoekFilter, data, zoekterm, zoekItemsBron, zoekUitkomst.length, alleenKoppen, zoekmodus, heleWoorden]);
  // Zonder tijd-, regio-, video- en samengevoegd-filter: wat de filters aan treffers verbergen (#613).
  const zoekBeperkt = !!zoekFilter && (zoekFilter.tijd !== "alles" || flt.f.video || flt.f.samen || flt.f.regio.length > 0);
  const wisZoekFilters = () => flt.set({ tijd: "alles", video: false, samen: false, regio: [] });
  const zoekVerborgen = zoekBeperkt && raw && normaliseer(zoekterm) ? Math.max(0, zoekItems(filterZoekTijd(filterOpBron(filterNieuws(zoekBasis, { ...flt.f, tijd: "alles", video: false, samen: false, regio: [] }, flt.vorig, raw.gegenereerd, route.view === "alles").items, zoekBron, bronSleutel), zoekTijd.begin, zoekTijd.einde, Date.parse(raw.gegenereerd || "") || Date.now(), Date.now()), zoekterm, zoekmodus, alleenKoppen, heleWoorden).length - zoekUitkomst.length) : 0;
  const zoekScope: ZoekScope | undefined = zoekFilter ? {
    tekst: zoekAlles ? "Zoeken in alle rubrieken en beschikbare berichten; tijd-, rubriek-, regio-, video- en samenvoegfilters zijn verruimd. Het bronfilter blijft actief." : scopeTekst({ rubriek: route.view === "alles" ? "Home" : CAT_LABEL[route.view as keyof typeof CAT_LABEL] ?? String(route.view), zonderPolitiek: route.view === "alles" && !flt.f.cats.length, tijd: TIJD_LABEL[zoekFilter.tijd] + (zoekFilter.auto ? " (automatisch)" : ""), bronnenUit: off.size, bron: bronLabelGekozen }),
    tijdvenster: { ...zoekTijd, fout: valideerZoekTijd(zoekTijd.begin, zoekTijd.einde), wijzig: (begin, einde) => setZoekTijd({ begin, einde }) },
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
          <Foutgrens key={view} code="CLIENT_FEED"><NewsFeed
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
