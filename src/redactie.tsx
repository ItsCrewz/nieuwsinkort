import { officieleKaart } from "./aparte-kaart";
import { bronNaam } from "./nieuws-hulp";
// Redactioneel overzicht; de bestaande kaartfeed blijft als leeskeuze beschikbaar.
import { cloneElement, isValidElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Data, Item, View } from "./types";
import { Beelden, Thumb } from "./beelden";
import { Icon } from "./icons";
import OnderNavigatie, { type NavKeuze } from "./ondernavigatie";
import { CAT_LABEL } from "./tabs";
import { itemKey, pickLead, sortBelang, sortItems } from "./nieuws-hulp";
import { fotos } from "./leesverder";
import { feedModus } from "./app-route";
import { useOpen, ZoekTekst, type OpenFn } from "./app-kaart";
import { laadDetail, ArtikelDetail } from "./app-detail";
import { laadStijlen } from "./stijlen";
import { toonBewaard, bewaarId, bewaardSleutel, type BewaardBericht } from "./bewaard";
import { BewaarKnop, useBewaard } from "./bewaar-knop";
import { ams } from "./tijd";
import { berichtHref, oudeBerichtIdUitHash } from "./berichtnavigatie";
import { veiligeBronlink } from "./url";
import { resultatenId } from "./zoekbalk";
import { zoekFragment } from "./zoek";
import { Suspense, lazy } from "react";

function BronChips({ item }: { item: Item }) {
  return <span className={officieleKaart(item) ? "bronchips bronchips-officieel" : "bronchips"}>{item.bronnen.slice(0, 3).map((b, i) => <span className="bron" key={b.site + i}>{bronNaam(b)}</span>)}{item.bronnen.length > 3 && <span className="bron">+{item.bronnen.length - 3}</span>}</span>;
}
const datumTekst = (dag: string) => dag ? new Date(`${dag}T12:00:00Z`).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" }) : "";

/** Inhoud voor de hoofdkaart zonder foto: max 3 kernpunten, of zonder kernpunten een langere samenvatting uit bestaande tekst (zonder inhoud te verzinnen). */
export function heroTekstInhoud(item: Pick<Item, "ai" | "samenvatting" | "punten">) {
  const punten = (item.punten ?? []).map((p) => p.trim()).filter(Boolean).slice(0, 3);
  const ai = (item.ai || "").trim();
  const sam = (item.samenvatting || "").trim();
  let tekst = ai || sam;
  if (!punten.length && ai && sam) {
    const aNorm = ai.toLowerCase(), sNorm = sam.toLowerCase();
    if (sNorm.includes(aNorm)) tekst = sam;
    else if (aNorm.includes(sNorm)) tekst = ai;
    else tekst = `${ai} ${sam}`;
  }
  const kort = !punten.length && tekst.length < 380;
  return { tekst, punten, kort };
}

function Verhaal({ item, hero, compact, rij, bionic, dag, onOpen, query = "", heleWoorden = false, herhaal = false, gemengd = false, bewaard }: { item: Item; hero?: boolean; compact?: boolean; rij?: boolean; bionic: boolean; dag: string; onOpen: OpenFn; query?: string; heleWoorden?: boolean; herhaal?: boolean; gemengd?: boolean; bewaard?: BewaardBericht }) {
  const id = bewaard ? bewaardSleutel(bewaard) : bewaarId(item);
  const click = useOpen(id, onOpen, herhaal);
  const verborgen = !!bewaard && (bewaard.status === "ingetrokken" || !!bewaard.ontbreekt);
  const fotoUrls = fotos(item);
  const [beeldWeg, setBeeldWeg] = useState(false);
  useEffect(() => { setBeeldWeg(false); }, [id]);
  const opLeeg = useCallback(() => setBeeldWeg(true), []);
  const beeld = !verborgen && fotoUrls.length > 0 && !beeldWeg;
  const tekstHero = !!hero && !beeld && !verborgen;
  const heroInhoud = tekstHero ? heroTekstInhoud(item) : null;
  // Zoekresultaat (rij): toon waar de treffer staat als die niet in de kop zit, en de datum van een ouder bericht.
  const fragment = rij && query.trim() ? zoekFragment(item, query, [item.kop], undefined, heleWoorden) : null;
  const ouder = rij && query && item.t && ams(item.t).iso !== dag ? ams(item.t).iso : "";
  return <article className={tekstHero ? `verhaal nc held-tekst${heroInhoud?.kort ? " held-kort" : ""}` : `verhaal nc ${hero ? "held" : "kaart"} ${rij ? "rij" : ""} ${compact ? "kort" : ""} ${herhaal ? "besproken-herhaal" : ""} ${beeld ? "" : "geenbeeld"}`} data-id={id}>
    <a className="verhaal-link" href={item.alleenLink && !verborgen ? veiligeBronlink(item.bronnen) : bewaard ? `#/bericht/${id}` : berichtHref(id)} onClick={item.alleenLink && !verborgen ? undefined : click} onPointerDown={item.alleenLink ? undefined : laadDetail} onFocus={item.alleenLink ? undefined : laadDetail}>
      {beeld ? hero ? <Beelden urls={fotoUrls.slice(0, 1)} eager className="held-beeld" onLeeg={opLeeg} /> : <Thumb urls={fotos(item)} /> : null}
      <div className="verhaal-tekst">
        {rij ? <>
          {(gemengd || item.ruw) && <div className="verhaal-meta">{gemengd && <span className="rij-rubriek">{CAT_LABEL[item.cat] ?? item.cat}</span>}{item.ruw && <span>nog niet samengevat</span>}</div>}
          <h2 className="kop"><ZoekTekst tekst={item.kop} query={query} heleWoorden={heleWoorden} /></h2>
          {fragment && <p className="nc-zoek"><span className="nc-zoek-l">Gevonden in {fragment.label.toLowerCase()}: </span>{fragment.delen.map((d, k) => d.markeer ? <mark key={k}>{d.tekst}</mark> : d.tekst)}</p>}
          <div className="rij-onder"><BronChips item={item} />{item.tijd && <time>{ouder ? `${datumTekst(ouder)}, ` : ""}{item.tijd}</time>}</div>
        </> : <>
          <div className="verhaal-meta">{!bewaard?.ontbreekt && <span>{CAT_LABEL[item.cat] ?? item.cat}</span>}{bewaard?.dag && <time dateTime={bewaard.dag}>{datumTekst(bewaard.dag)}</time>}{item.tijd && <time>{item.tijd}</time>}{item.ruw && <span>nog niet samengevat</span>}</div>
          <h2 className="kop"><ZoekTekst tekst={item.kop} query={query} heleWoorden={heleWoorden} /></h2>
          {bewaard?.status === "ingetrokken" ? <p className="verhaal-som">Dit bericht is ingetrokken en niet meer beschikbaar.</p>
            : bewaard?.ontbreekt ? <p className="verhaal-som">De inhoud van dit eerder bewaarde bericht is niet meer beschikbaar.</p>
            : tekstHero ? <>{heroInhoud!.tekst && <p className="verhaal-som"><ZoekTekst tekst={heroInhoud!.tekst} query={query} heleWoorden={heleWoorden} bionic={bionic} /></p>}{heroInhoud!.punten.length > 0 && <ul className="held-punten">{heroInhoud!.punten.map((punt, i) => <li key={i}><ZoekTekst tekst={punt} query={query} heleWoorden={heleWoorden} bionic={bionic} /></li>)}</ul>}</> : !compact && (item.ai || item.samenvatting) && <p className="verhaal-som"><ZoekTekst tekst={item.ai || item.samenvatting} query={query} heleWoorden={heleWoorden} bionic={bionic} /></p>}
          {bewaard?.status === "gecorrigeerd" && <p className="bewaard-status">Dit bericht is gecorrigeerd. Je ziet de nieuwe versie.</p>}
          {!verborgen && <BronChips item={item} />}
        </>}
      </div>
    </a>
    <BewaarKnop item={item} dag={dag} />
  </article>;
}

// Eigen chunk; laadStijlen wacht op de uitgestelde CSS (noodstijl bij een fout): de hoofdbundel en kritieke CSS blijven onder budget en #/rubrieken heeft geen ongestileerde flits.
const Rubrieken = lazy(() => Promise.all([import("./rubrieken"), laadStijlen()]).then(([m]) => m));
const LIMIET = 24;
const MEDIUM = 3; // niveau 2: de eerste drie overige verhalen als middelgrote kaart, de rest als compacte regel
const lijstGeheugen = { sleutel: "", limiet: LIMIET };
export default function Redactie({ items, data, view, bionic, onOpen, keepOrder, empty, children, footer, note, zoekterm, heleWoorden = false, rubrieken = false, zoeken = false, terugZoeken, filterBronnen, opZonderRubriek }: { opZonderRubriek?: (verlaat: (() => (() => void)) | null) => void; zoeken?: boolean; terugZoeken?: () => void; filterBronnen?: (item: Item) => Item | null; live?: boolean; items: Item[]; data: Data; view: View; bionic: boolean; onOpen: OpenFn; keepOrder?: boolean; empty?: ReactNode; children: ReactNode; footer: ReactNode; note?: string; zoekterm: string; heleWoorden?: boolean; rubrieken?: boolean }) {
  const opBewaard = () => typeof window !== "undefined" && window.location.hash === "#/bewaard";
  const [pagina, setModus] = useState<"vandaag" | "bewaard" | "rubrieken" | "feed">(rubrieken ? "rubrieken" : opBewaard() ? "bewaard" : feedModus.terug ? "feed" : "vandaag");
  const modus = zoeken ? "vandaag" : pagina;
  const feedVanuit = useRef<"vandaag" | "bewaard">("vandaag");
  useEffect(() => { feedModus.terug = null; }, []);
  useEffect(() => { feedModus.aan = modus === "feed"; return () => { feedModus.aan = false; }; }, [modus]);
  // Een directe hashlink (bijvoorbeeld in een nieuw tabblad) opent ook de lokale kopie als het bericht niet meer in de feed staat.
  const directeLink = () => {
    if (typeof window === "undefined") return null;
    return oudeBerichtIdUitHash(window.location.hash);
  };
  const [direct, setDirect] = useState<string | null>(directeLink);
  const [openBewaard, setOpenBewaard] = useState<string | null>(null);
  // Lijstlimiet blijft bewaard bij een artikel openen en terug (Redactie wordt dan ontkoppeld), zodat de geopende kaart er na "Meer berichten tonen" nog is (#2612).
  const sleutel = `${view}|${zoekterm}|${zoeken}`;
  const [limiet, zetLimiet] = useState(() => (lijstGeheugen.sleutel === sleutel ? lijstGeheugen.limiet : LIMIET));
  const setLimiet = (n: number) => { lijstGeheugen.sleutel = sleutel; lijstGeheugen.limiet = n; zetLimiet(n); };
  const vorige = useRef(sleutel);
  const bewaardPlek = useRef(0); // scrollY van de bewaardlijst vóór het openen van een bewaard bericht
  const { lijst: opgeslagen } = useBewaard();
  const lijst = useMemo(() => opgeslagen.map(toonBewaard).filter((b) => !officieleKaart(b.item) || !filterBronnen || filterBronnen(b.item)), [opgeslagen, filterBronnen]);
  const kop = useRef<HTMLHeadingElement>(null);
  const sorted = useMemo(() => {
    const s = keepOrder ? items : view === "alles" ? sortBelang(items) : sortItems(items); // Home: belangrijkste eerst, tenzij de gebruiker zelf sorteert of zoekt
    const i = keepOrder ? 0 : pickLead(s);
    return i > 0 ? [s[i], ...s.filter((_, n) => n !== i)] : s;
  }, [items, keepOrder, view]);
  useEffect(() => {
    let vorigeHash = window.location.hash;
    const volg = () => {
      if (vorigeHash === window.location.hash) return;
      vorigeHash = window.location.hash;
      setDirect(directeLink());
      if (opBewaard()) { setModus("bewaard"); setOpenBewaard(null); window.scrollTo(0, 0); requestAnimationFrame(() => kop.current?.focus()); }
      else setModus((m) => m === "bewaard" || (m === "feed" && feedVanuit.current === "bewaard") ? (rubrieken ? "rubrieken" : "vandaag") : m);
    };
    window.addEventListener("popstate", volg);
    window.addEventListener("hashchange", volg);
    return () => {
      window.removeEventListener("popstate", volg);
      window.removeEventListener("hashchange", volg);
    };
  }, [rubrieken]);
  useEffect(() => {
    if (vorige.current === sleutel) return;
    vorige.current = sleutel;
    setModus(rubrieken ? "rubrieken" : opBewaard() ? "bewaard" : "vandaag");
    setLimiet(LIMIET); setOpenBewaard(null);
  }, [sleutel]); // niet bij het (her)monteren
  // #/rubrieken is een echte route (deeplink, terugknop); de modus volgt de route.
  useEffect(() => { setModus((m) => rubrieken ? "rubrieken" : m === "rubrieken" ? "vandaag" : m); setOpenBewaard(null); }, [rubrieken]);
  const kies = (m: typeof modus) => {
    setDirect(null);
    if (m === "feed") feedVanuit.current = modus === "bewaard" ? "bewaard" : "vandaag";
    else if (m !== "bewaard" && opBewaard()) window.location.hash = "#/";
    setModus(m); setOpenBewaard(null); window.scrollTo(0, 0); requestAnimationFrame(() => kop.current?.focus());
  };
  const directBewaard = direct && !data.items.some((i) => bewaarId(i) === direct || itemKey(i) === direct)
    ? lijst.find((b) => bewaardSleutel(b) === direct || bewaarId(b.item) === direct || itemKey(b.item) === direct)
    : undefined;
  const gekozenBewaard = directBewaard ?? (!zoeken ? lijst.find((b) => bewaardSleutel(b) === openBewaard) : undefined);
  const bewaard = gekozenBewaard?.item.alleenLink && gekozenBewaard.status !== "ingetrokken" && !gekozenBewaard.ontbreekt ? undefined : gekozenBewaard;
  // Bewaard (lijst, leesstand of bericht) hoort bij geen rubriek; ook de ondernavigatie opent het zonder de hash te wijzigen (#1667).
  const zonderRubriek = modus === "bewaard" || (modus === "feed" && feedVanuit.current === "bewaard") || !!(direct && bewaard);
  useLayoutEffect(() => {
    if (!zonderRubriek) return;
    const verlaat = () => { setDirect(null); setModus("vandaag"); setOpenBewaard(null); window.scrollTo(0, 0); };
    // Het logo op /#/ wijzigt de URL niet en meldt zich alleen via nf-top.
    window.addEventListener("nf-top", verlaat);
    // Een state-setter voert een functie uit, dus verpakt doorgeven.
    opZonderRubriek?.(() => verlaat);
    return () => { window.removeEventListener("nf-top", verlaat); opZonderRubriek?.(null); };
  }, [zonderRubriek, opZonderRubriek]);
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
  const terugBewaard = (id: string | null) => {
    herstel.current = id ?? ""; setOpenBewaard(null);
    if (directBewaard) {
      if (window.history.state?.binnen) { window.history.back(); return; }
      if (terugZoeken) { terugZoeken(); return; }
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#/bewaard`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  };
  useLayoutEffect(() => {
    if (bewaard || herstel.current === null) return;
    const id = herstel.current; herstel.current = null;
    window.scrollTo(0, bewaardPlek.current);
    const n = id ? [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)].find((el) => el.getClientRects().length > 0) : null;
    (n?.querySelector<HTMLElement>("a[href]") ?? n ?? kop.current)?.focus({ preventScroll: true });
  }, [bewaard]);
  const kiesNav = (m: NavKeuze) => {
    // De hash volgt de pagina: #/rubrieken voor Rubrieken, anders terug naar de voorpagina (als je daar niet al bent).
    if (m === "rubrieken") window.location.hash = "#/rubrieken";
    else if (view !== "alles" ? m === "vandaag" : rubrieken) window.location.hash = "#/";
    kies(m);
  };
  const titel = modus === "bewaard" ? "Bewaard voor later" : modus === "rubrieken" ? "Jouw rubrieken" : view === "alles" ? "Vandaag" : CAT_LABEL[view as keyof typeof CAT_LABEL];
  const startKnop = !zoeken && <button className="textbtn leesknop" type="button" onClick={() => kies("feed")}><Icon name="layers" />Eén voor één lezen</button>;
  const voorpagina = modus === "vandaag" && !zoeken && !zoekterm.trim() && !!lead;
  const raster = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!raster.current || typeof ResizeObserver === "undefined" || !globalThis.CSS?.supports?.("content-visibility", "auto")) return;
    // Reserveer de gemeten hoogte voordat de browser een hele kaart buiten beeld mag overslaan.
    const hoogtes = new Map<HTMLElement, number>();
    let frame = 0;
    const maten = new ResizeObserver((kaarten) => {
      for (const { target, contentRect } of kaarten) {
        if (!contentRect.height || !(target instanceof HTMLElement)) continue;
        hoogtes.set(target, contentRect.height);
      }
      if (!frame && hoogtes.size) frame = requestAnimationFrame(() => {
        frame = 0;
        for (const [kaart, hoogte] of hoogtes) {
          kaart.style.containIntrinsicBlockSize = `auto ${hoogte}px`;
          kaart.style.contentVisibility = "auto";
          maten.unobserve(kaart);
        }
        hoogtes.clear();
      });
    });
    for (const kaart of raster.current.children) {
      if (kaart instanceof HTMLElement && !kaart.style.contentVisibility) maten.observe(kaart);
    }
    return () => { maten.disconnect(); cancelAnimationFrame(frame); };
  }, [voorpagina, sorted, limiet]);
  const feedTitel = feedVanuit.current === "bewaard" ? "Bewaard voor later" : zoekterm.trim() ? "Zoekresultaten" : view === "alles" ? "Verder vandaag" : CAT_LABEL[view as keyof typeof CAT_LABEL];
  return <>
    {modus === "feed" && !(direct && bewaard) ? <div className="redactie-feed"><div className="redactie-terug"><h1 className="kop" ref={kop} tabIndex={-1}>{feedTitel}</h1><button type="button" className="textbtn leesknop" onClick={() => kies(feedVanuit.current)}><Icon name="grid" />Terug naar overzicht</button></div>{feedVanuit.current === "bewaard" && isValidElement<Record<string, unknown>>(children) ? cloneElement(children, {
      key: "bewaard", tab: "bewaard",
      items: lijst.filter((b) => b.status !== "ingetrokken" && !b.ontbreekt).map((b) => b.item),
      keepOrder: true, zoekterm: "", focusKey: null, kompakt: true, samenvatting: false, verversActief: false,
      head: <div className="wrap nc-head-in" />,
      onOpen: (id: string) => { setModus("bewaard"); openBew(id); },
      empty: <div className="empty"><Icon name="bookmark" /><strong>Nog niets bewaard</strong></div>,
    }) : children}</div> : <div className="redactie">
      {bewaard ? bewaard.status === "ingetrokken" || bewaard.ontbreekt ? <article className="detail">
        <button type="button" className="back" onClick={() => terugBewaard(openBewaard)}><Icon name="back" className="sm" />Terug naar het nieuws</button>
        <h1 className="d-title">{bewaard.item.kop}</h1>
        <p role="status">{bewaard.status === "ingetrokken" ? "Dit bericht is ingetrokken en niet meer beschikbaar." : "De inhoud van dit eerder bewaarde bericht is niet meer beschikbaar."}</p>
        <BewaarKnop item={bewaard.item} dag={bewaard.dag} />
      </article> : <Suspense fallback={<p role="status">Bericht laden…</p>}>{bewaard.status === "gecorrigeerd" && <p className="bewaard-status bewaard-detailstatus" role="status">Dit bericht is gecorrigeerd. Je ziet de nieuwe versie.</p>}<ArtikelDetail item={bewaard.item} filterBronnen={filterBronnen} filmpjes={data.artikelVideos} dag={bewaard.dag} bionic={bionic} bewaard={bewaard} zonderNavigatie onBack={() => terugBewaard(openBewaard)} /></Suspense> : <>
      {modus === "rubrieken" || voorpagina
        ? <h1 className={modus === "vandaag" ? "sr-only" : "kop redactie-kop"} ref={kop} tabIndex={-1}>{titel}</h1>
        : <div className={modus === "vandaag" && (zoeken || zoekterm.trim()) ? "sr-only" : "leesrij"}><h1 className="kop redactie-kop" ref={kop} tabIndex={-1}>{zoeken ? "Zoekresultaten" : titel}</h1>{modus === "bewaard" && terugZoeken ? <button className="textbtn leesknop" type="button" onClick={terugZoeken}><Icon name="back" />Terug naar zoeken</button> : startKnop}</div>}
      {modus === "bewaard" && <p className="bewaard-info">Je bewaarde berichten staan alleen in deze browser. Wis je je browsergegevens, dan verdwijnen ze.</p>}
      {note && <p className="redactie-melding" role="status">{note}</p>}
      {modus === "rubrieken" ? <Suspense fallback={<p className="redactie-laden" role="status">Rubrieken laden…</p>}><Rubrieken data={data} view={view} onKies={() => kies("vandaag")} /></Suspense> : <>
      {voorpagina && lead ? <>
        <div className="bento"><Verhaal item={lead} hero bionic={bionic} dag={dag} onOpen={onOpen} /><section className="besproken" aria-label="Meest besproken"><h2>Meest besproken</h2>{besproken.map((it) => <Verhaal key={bewaarId(it)} item={it} compact bionic={bionic} dag={dag} onOpen={onOpen} />)}</section></div>
        <div className="leesrij leesrij-sectie"><h2 className="kop sectiekop">Verder vandaag</h2>{startKnop}</div>
        <div className="redactie-raster" ref={raster}>{verder.slice(0, MEDIUM).map((it) => <Verhaal key={bewaarId(it)} item={it} bionic={bionic} dag={dag} onOpen={onOpen} />)}{[...besproken, ...verder.slice(MEDIUM)].slice(0, limiet).map((it) => <Verhaal key={bewaarId(it)} item={it} rij gemengd={view === "alles"} herhaal={besproken.includes(it)} bionic={bionic} dag={dag} onOpen={onOpen} />)}</div>
        {rest.length > limiet + MEDIUM && <button className="btn redactie-meer" type="button" onClick={() => setLimiet(limiet + 24)}>Meer berichten tonen</button>}
      </> : <div className="redactie-raster" id={resultatenId} tabIndex={-1}>{modus === "bewaard" && lijst.length ? lijst.map((b) => <Verhaal key={bewaardSleutel(b)} item={b.item} bionic={bionic} dag={b.dag} onOpen={open} query={zoekterm} heleWoorden={heleWoorden} bewaard={b} />) : lijstItems.length ? lijstItems.map((it) => <Verhaal key={bewaarId(it)} item={it} bionic={bionic} dag={dag} onOpen={open} query={zoekterm} heleWoorden={heleWoorden} rij={zoeken} gemengd={zoeken} />) : modus === "bewaard" ? <div className="empty"><Icon name="bookmark" /><strong>Nog niets bewaard</strong><p>Tik op het bladwijzericoon bij een bericht om het hier terug te lezen.</p><button type="button" className="textbtn" onClick={() => kies("vandaag")}>Naar het nieuws van vandaag</button></div> : empty}</div>}
      </>}
      </>}
      {footer}
    </div>}
    <OnderNavigatie actief={modus === "feed" ? feedVanuit.current : modus} onKies={kiesNav} />
  </>;
}
