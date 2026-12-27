// Redactioneel overzicht; de bestaande kaartfeed blijft als leeskeuze beschikbaar.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Data, Item, View } from "./types";
import { Beelden, Thumb } from "./beelden";
import { BionicText } from "./ui";
import { Icon, type IconName } from "./icons";
import { CAT_LABEL } from "./tabs";
import { pickLead, sortItems } from "./nieuws-hulp";
import { fotos } from "./leesverder";
import { useOpen, ZoekTekst, type OpenFn } from "./app-kaart";
import { laadDetail, ArtikelDetail } from "./app-detail";
import { laadStijlen } from "./stijlen";
import { bewaarId } from "./bewaard";
import { BewaarKnop, useBewaard } from "./bewaar-knop";
import { WeerKaart } from "./weer-kaart";
import { ams } from "./tijd";
import { resultatenId } from "./zoekbalk";
import { Suspense, lazy } from "react";
import { createPortal } from "react-dom";

function BronChips({ item }: { item: Item }) {
  return <span className="bronchips">{item.bronnen.slice(0, 3).map((b, i) => <span className="bron" key={b.site + i}>{b.site}</span>)}{item.bronnen.length > 3 && <span className="bron">+{item.bronnen.length - 3}</span>}</span>;
}
function Verhaal({ item, hero, compact, rij, bionic, dag, onOpen, query = "", heleWoorden = false, herhaal = false }: { item: Item; hero?: boolean; compact?: boolean; rij?: boolean; bionic: boolean; dag: string; onOpen: OpenFn; query?: string; heleWoorden?: boolean; herhaal?: boolean }) {
  const id = bewaarId(item);
  const click = useOpen(id, onOpen);
  const beeld = fotos(item).length > 0;
  return <article className={`verhaal nc ${hero ? "held" : "kaart"} ${rij ? "rij" : ""} ${compact ? "kort" : ""} ${herhaal ? "besproken-herhaal" : ""} ${beeld ? "" : "geenbeeld"}`} data-id={id}>
    <a className="verhaal-link" href={`#/bericht/${id}`} onClick={click} onPointerDown={laadDetail} onFocus={() => { void laadDetail(); }}>
      {fotos(item).length ? hero ? <Beelden urls={fotos(item).slice(0, 1)} eager className="held-beeld" /> : <Thumb urls={fotos(item)} /> : null}
      <div className="verhaal-tekst">
        <div className="verhaal-meta"><span>{CAT_LABEL[item.cat] ?? item.cat}</span>{item.tijd && <time>{item.tijd}</time>}{item.ruw && <span>nog niet samengevat</span>}</div>
        <h2 className="kop"><ZoekTekst tekst={item.kop} query={query} heleWoorden={heleWoorden} /></h2>
        {!compact && !rij && (item.ai || item.samenvatting) && <p className="verhaal-som"><ZoekTekst tekst={item.ai || item.samenvatting} query={query} heleWoorden={heleWoorden} bionic={bionic} /></p>}
        <BronChips item={item} />
      </div>
    </a>
    <BewaarKnop item={item} dag={dag} />
  </article>;
}

function Minuut({ items, bionic, onOpen }: { items: Item[]; bionic: boolean; onOpen: OpenFn }) {
  const [stap, setStap] = useState(0);
  const kort = items.slice(0, 5);
  const item = kort[stap % kort.length];
  if (!item) return null;
  return <section className="minuut kaart" id="ochtendbriefing" aria-label="In 60 seconden bij">
    <h2 className="kop">In 60 seconden bij</h2>
    <div className="minuut-stappen" aria-hidden="true">{kort.map((it, i) => <span className={i === stap % kort.length ? "aan" : ""} key={bewaarId(it)} />)}</div>
    <div className="minuut-inhoud" aria-live="polite" aria-atomic="true"><h3>{item.kop}</h3><p><BionicText text={item.ai || item.samenvatting} on={bionic} /></p></div>
    <button className="textbtn" type="button" onClick={() => onOpen(bewaarId(item))}>Lees het bericht <Icon name="next" /></button>
    <div className="minuut-voet"><span>{stap % kort.length + 1} van {kort.length}</span><button type="button" className="btn" onClick={() => setStap(stap + 1)}>Volgende <Icon name="next" /></button></div>
  </section>;
}

// Eigen chunk; laadStijlen wacht op de uitgestelde CSS (noodstijl bij een fout): de hoofdbundel en kritieke CSS blijven onder budget en #/rubrieken heeft geen ongestileerde flits.
const Rubrieken = lazy(() => Promise.all([import("./rubrieken"), laadStijlen()]).then(([m]) => m));
const LIMIET = 24;
const MEDIUM = 3; // niveau 2: de eerste drie overige verhalen als middelgrote kaart (daarna de briefing), de rest als compacte regel
const lijstGeheugen = { sleutel: "", limiet: LIMIET };
export default function Redactie({ items, data, view, bionic, onOpen, keepOrder, empty, children, footer, note, zoekterm, heleWoorden = false, rubrieken = false }: { items: Item[]; data: Data; view: View; bionic: boolean; onOpen: OpenFn; keepOrder?: boolean; empty?: ReactNode; children: ReactNode; footer: ReactNode; note?: string; zoekterm: string; heleWoorden?: boolean; rubrieken?: boolean }) {
  const [modus, setModus] = useState<"vandaag" | "bewaard" | "rubrieken" | "feed">(rubrieken ? "rubrieken" : "vandaag");
  const [openBewaard, setOpenBewaard] = useState<string | null>(null);
  // Lijstlimiet blijft bewaard bij een artikel openen en terug (Redactie wordt dan ontkoppeld), zodat de geopende kaart er na "Meer berichten tonen" nog is (#2612).
  const sleutel = `${view}|${zoekterm}`;
  const [limiet, zetLimiet] = useState(() => (lijstGeheugen.sleutel === sleutel ? lijstGeheugen.limiet : LIMIET));
  const setLimiet = (n: number) => { lijstGeheugen.sleutel = sleutel; lijstGeheugen.limiet = n; zetLimiet(n); };
  const vorige = useRef(sleutel);
  const bewaardPlek = useRef(0); // scrollY van de bewaardlijst vóór het openen van een bewaard bericht
  const { lijst } = useBewaard();
  const kop = useRef<HTMLHeadingElement>(null);
  const sorted = useMemo(() => {
    const s = keepOrder ? items : sortItems(items);
    const i = keepOrder ? 0 : pickLead(s);
    return i > 0 ? [s[i], ...s.filter((_, n) => n !== i)] : s;
  }, [items, keepOrder]);
  useEffect(() => { if (vorige.current === sleutel) return; vorige.current = sleutel; setModus("vandaag"); setLimiet(LIMIET); setOpenBewaard(null); }, [sleutel]); // niet bij het (her)monteren
  // #/rubrieken is een echte route (deeplink, terugknop); de modus volgt de route.
  useEffect(() => { setModus((m) => rubrieken ? "rubrieken" : m === "rubrieken" ? "vandaag" : m); setOpenBewaard(null); }, [rubrieken]);
  useEffect(() => { if (zoekterm.trim() && modus === "rubrieken") { window.location.hash = "#/"; setModus("vandaag"); } }, [zoekterm]); // eslint-disable-line react-hooks/exhaustive-deps
  const desktop = typeof matchMedia === "function" && matchMedia("(min-width:1021px)").matches; // onderste navigatie ontbreekt op desktop: daar een link naar de pagina
  const kies = (m: typeof modus) => { setModus(m); setOpenBewaard(null); window.scrollTo(0, 0); requestAnimationFrame(() => kop.current?.focus()); };
  const bewaard = lijst.find((b) => bewaarId(b.item) === openBewaard);
  const zoek = () => document.querySelector<HTMLButtonElement>(".zoek-knop")?.click();
  useEffect(() => {
    const briefing = () => { setModus("vandaag"); requestAnimationFrame(() => { const el = document.getElementById("ochtendbriefing"); el?.scrollIntoView({ block: "center" }); el?.querySelector("button")?.focus({ preventScroll: true }); }); };
    window.addEventListener("nk-briefing", briefing);
    return () => window.removeEventListener("nk-briefing", briefing);
  }, []);
  const [lead, ...rest] = sorted;
  const besproken = [...rest].sort((a, b) => b.bronnen.length - a.bronnen.length).slice(0, 4);
  const verder = rest.filter((i) => !besproken.includes(i));
  const dag = ams(data.gegenereerd ? Date.parse(data.gegenereerd) : Date.now()).iso;
  const lijstItems = modus === "bewaard" ? lijst.map((b) => b.item) : sorted;
  const openBew = (id: string) => { bewaardPlek.current = window.scrollY; setOpenBewaard(id); window.scrollTo(0, 0); };
  const open = modus === "bewaard" ? openBew : onOpen;
  // Terug uit een bewaard bericht: de lijst op dezelfde plek en de kaart weer focus (net als bij een route-artikel); in een layout-effect,
  // zodat de lijst al in de DOM staat vóór het scrollen en er geen tussenstand te zien is.
  const herstel = useRef<string | null>(null);
  const terugBewaard = (id: string | null) => { herstel.current = id ?? ""; setOpenBewaard(null); };
  useLayoutEffect(() => {
    if (bewaard || herstel.current === null) return;
    const id = herstel.current; herstel.current = null;
    window.scrollTo(0, bewaardPlek.current);
    const n = id ? [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)].find((el) => el.getClientRects().length > 0) : null;
    (n?.querySelector<HTMLElement>("a[href]") ?? n ?? kop.current)?.focus({ preventScroll: true });
  }, [bewaard]);
  const tab = (m: typeof modus, label: string, icon: IconName) => <button type="button" aria-current={modus === m ? "page" : undefined} onClick={() => {
    // De hash volgt de pagina: #/rubrieken voor Rubrieken, anders terug naar de voorpagina (als je daar niet al bent).
    if (m === "rubrieken") window.location.hash = "#/rubrieken";
    else if (view !== "alles" ? m === "vandaag" : rubrieken) window.location.hash = "#/";
    kies(m);
  }}><Icon name={icon} /><span>{label}</span></button>;
  return <>
    {modus === "feed" ? <><div className="redactie-terug"><button type="button" className="textbtn" onClick={() => kies("vandaag")}>Terug naar overzicht</button></div>{children}</> : <div className="redactie">
      {bewaard ? <Suspense fallback={<p role="status">Bericht laden…</p>}><ArtikelDetail item={bewaard.item} dag={bewaard.dag} bionic={bionic} onBack={() => terugBewaard(openBewaard)} /></Suspense> : <>
      <h1 className={modus === "vandaag" ? "sr-only" : "kop redactie-kop"} ref={kop} tabIndex={-1}>{modus === "bewaard" ? "Bewaard voor later" : modus === "rubrieken" ? "Jouw rubrieken" : view === "alles" ? "Vandaag" : CAT_LABEL[view as keyof typeof CAT_LABEL]}</h1>
      {note && <p className="redactie-melding" role="status">{note}</p>}
      {modus === "rubrieken" ? <Suspense fallback={<p className="redactie-laden" role="status">Rubrieken laden…</p>}><Rubrieken data={data} view={view} onKies={() => kies("vandaag")} /></Suspense> : <>
      {modus === "vandaag" && !zoekterm.trim() && lead ? <>
        <div className="bento"><Verhaal item={lead} hero bionic={bionic} dag={dag} onOpen={onOpen} /><section className="besproken" aria-label="Meest besproken"><h2>Meest besproken</h2>{besproken.map((it) => <Verhaal key={bewaarId(it)} item={it} compact bionic={bionic} dag={dag} onOpen={onOpen} />)}</section></div>
        <section className="snel kaart" aria-label="Snel bijgepraat"><header><h2>Snel bijgepraat</h2><span>Stand {data.gegenereerd ? new Date(data.gegenereerd).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" }) : "vandaag"}</span></header><ul>{[...sorted].sort((a, b) => (b.t ?? 0) - (a.t ?? 0)).slice(0, 4).map((it) => <li key={bewaarId(it)}><button type="button" onClick={() => onOpen(bewaarId(it))}><time>{it.tijd}</time><span>{it.kop}{it.bronnen.length >= 3 && <small>{it.bronnen.length} bronnen</small>}</span></button></li>)}</ul></section>
        <h2 className="kop sectiekop">Verder vandaag</h2>
        <div className="redactie-raster">{verder.slice(0, MEDIUM).map((it) => <Verhaal key={bewaarId(it)} item={it} bionic={bionic} dag={dag} onOpen={onOpen} />)}<Minuut items={sorted} bionic={bionic} onOpen={onOpen} />{[...besproken, ...verder.slice(MEDIUM)].slice(0, limiet).map((it) => <Verhaal key={bewaarId(it)} item={it} rij herhaal={besproken.includes(it)} bionic={bionic} dag={dag} onOpen={onOpen} />)}</div>
        {rest.length > limiet + MEDIUM && <button className="btn redactie-meer" type="button" onClick={() => setLimiet(limiet + 24)}>Meer berichten tonen</button>}
        <details className="dagbrief kaart"><summary>De dag in het kort</summary><p><BionicText text={data.dag_samenvatting} on={bionic} /></p><WeerKaart W={data.weer} bionic={bionic} /></details>
      </> : <div className="redactie-raster" id={resultatenId} tabIndex={-1}>{lijstItems.length ? lijstItems.map((it) => <Verhaal key={bewaarId(it)} item={it} bionic={bionic} dag={dag} onOpen={open} query={zoekterm} heleWoorden={heleWoorden} />) : modus === "bewaard" ? <div className="empty"><Icon name="bookmark" /><strong>Nog niets bewaard</strong><p>Tik op het bladwijzericoon bij een bericht om het hier terug te lezen.</p><button type="button" className="textbtn" onClick={() => kies("vandaag")}>Naar het nieuws van vandaag</button></div> : empty}</div>}
      </>}
      <div className="redactie-keuze">{modus !== "rubrieken" && <button className="textbtn" type="button" onClick={() => kies("feed")}>Lees kaart voor kaart <Icon name="next" /></button>}{desktop && modus !== "rubrieken" && <a className="textbtn" href="#/rubrieken">Alle rubrieken</a>}{modus !== "rubrieken" && <button type="button" className="textbtn" onClick={() => kies(modus === "bewaard" ? "vandaag" : "bewaard")}>{modus === "bewaard" ? "Vandaag" : "Bewaarde berichten"}</button>}</div>
      </>}
      {footer}
    </div>}
    {!bewaard && typeof document !== "undefined" && createPortal(<nav className="zweef app modal-root" aria-label="Hoofdnavigatie">{tab("vandaag", "Vandaag", "news")}{tab("rubrieken", "Rubrieken", "grid")}{tab("bewaard", "Bewaard", "bookmark")}<button type="button" data-zoek="" onClick={zoek}><Icon name="search" /><span>Zoek</span></button></nav>, document.body)}
  </>;
}
