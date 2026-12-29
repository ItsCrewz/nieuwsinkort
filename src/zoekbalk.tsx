import { Icon } from "./icons";
import { createPortal, flushSync } from "react-dom";
import { type ComponentType, useCallback, useEffect, useId, useRef, useState } from "react";
import { staatFocusInInvoer } from "./zoekfocus";
import { heeftZoekinvoer, begrensZoekterm, type BronOptie, MAX_ZOEKTEKENS, normaliseer, resultaatTekst, type Zoekmodus } from "./zoek";
import type { ZoekTijd } from "./zoek-tijdvenster";
import { touchNu } from "./invoer";

// Resultaatnavigatie en tijdvenster staan in een eigen chunk (houdt de hoofdbundel klein, #1461); bij een mislukte laadpoging blijft het formulier zonder deze onderdelen werken.
type ExtraProps = { query: string; aantal: number; reset: string; tijdvenster?: ZoekScope["tijdvenster"] };
function ZoekExtra(props: ExtraProps) {
  const [C, setC] = useState<ComponentType<ExtraProps> | null>(null);
  useEffect(() => { import("./zoek-extra").then((m) => setC(() => m.default), () => {}); }, []);
  return C && <C {...props} />;
}
const zoekAanwijzing = "Voer letters of cijfers in om te zoeken.";

// scope: waarin gezocht wordt. `wis` (alleen nieuws) wist alle zelfgekozen beperkingen; die staan als chips in het formulier.
export type ZoekBron = { opties: BronOptie[]; gekozen: string; label?: string; onKies: (sleutel: string) => void; gewist?: string };
export type ZoekKeuze = { waarde: string; naam?: string; opties: string[][]; onKies: (waarde: string) => void };
export type ZoekScope = { tekst: string; wis?: () => void; rubriek?: ZoekKeuze; periode?: ZoekKeuze; bron?: ZoekBron; tijdvenster?: { begin?: string; einde?: string; wijzig: (t: ZoekTijd) => void } };
const scopeId = "zoek-scope";
const hintId = "zoek-hint";
const uitsluitTip = "Tip: zet een minteken voor een woord om het uit te sluiten, bijv. verkiezing -amerika.";
// Het feedgebied in App.tsx; de link "Ga naar resultaten" focust daarbinnen de eerste kaartlink.
export const resultatenId = "zoek-resultaten";
type FocusDoel = Pick<HTMLElement, "focus" | "scrollIntoView"> & { style: Pick<CSSStyleDeclaration, "setProperty"> };
type FocusDoc = { getElementById(id: string): (FocusDoel & { querySelector(s: string): { querySelector(s: string): FocusDoel | null } | null }) | null };
// Focus op de eerste link van de eerste kaart, zodat de weerlinks in .nc-head niet voor de resultaten komen; zonder gemounte kaart op het gebied zelf.
export function focusResultaten(doc: FocusDoc, balk?: HTMLElement | null) {
  const gebied = doc.getElementById(resultatenId);
  const doel = gebied?.querySelector(".nc")?.querySelector("a[href]") ?? gebied;
  if (!doel) return;
  const hoogte = balk && getComputedStyle(balk).position === "sticky" ? balk.offsetHeight : 0;
  doel.style.setProperty("--zoek-balk-hoogte", `${hoogte}px`);
  doel.focus({ preventScroll: true });
  doel.scrollIntoView({ block: "start" });
}

type KaartEl = { querySelector(s: string): { focus(): void } | null; scrollIntoView?(o?: { block: "start" }): void };
type NavDoc = { getElementById(id: string): { querySelectorAll(s: string): ArrayLike<KaartEl> } | null };
// Focus op de link van kaart k. Kaarten buiten het venster met inhoud hebben nog geen link: scroll er eerst heen en probeer het opnieuw (de feed mount dan de inhoud).
export function naarResultaat(doc: NavDoc, k: number, wacht: (f: () => void) => void = (f) => { window.setTimeout(f, 120); }, pogingen = 5): boolean {
  const kaart = doc.getElementById(resultatenId)?.querySelectorAll(".nc")[k];
  if (!kaart) return false;
  const link = kaart.querySelector("a[href]");
  if (link) { link.focus(); return true; }
  if (pogingen > 0) { kaart.scrollIntoView?.({ block: "start" }); wacht(() => { naarResultaat(doc, k, wacht, pogingen - 1); }); }
  return false;
}
// Tekst voor de aria-live-regel van de resultaatnavigatie (k is 0-gebaseerd).
export function navTekst(k: number, aantal: number, poging?: "eerste" | "laatste") {
  return poging === "eerste" ? "Eerste resultaat" : poging === "laatste" ? "Laatste resultaat" : `Resultaat ${k + 1} van ${aantal}`;
}

// Mobiel is de kopknop verborgen (display:none): de focus keert dan terug naar Zoek in de onderste navigatie, nooit naar een onzichtbare knop.
function terugFocus(k: HTMLButtonElement | null) {
  const zichtbaar = !k?.getClientRects || k.getClientRects().length > 0;
  (zichtbaar ? k : document.querySelector<HTMLElement>("[data-zoek]") ?? k)?.focus();
}

export function Zoekbalk({ openZoekroute, filtert, query, onChange, aantal, invoer, scope, alleenKoppen = false, onAlleenKoppen, modus = "alle", onModus = () => {}, heleWoorden = false, onHeleWoorden }: { openZoekroute?: () => void; filtert?: boolean; heleWoorden?: boolean; onHeleWoorden?: (waarde: boolean) => void; alleenKoppen?: boolean; onAlleenKoppen?: (waarde: boolean) => void; modus?: Zoekmodus; onModus?: (modus: Zoekmodus) => void; query: string; onChange: (query: string) => void; aantal: number; invoer: React.RefObject<HTMLInputElement>; scope?: ZoekScope }) {
  const [open, setOpen] = useState(!!query || !!filtert);
  const formId = useId();
  useEffect(() => { if (query || filtert) setOpen(true); }, [query, filtert]);
  const [melding, setMelding] = useState<{ query: string; aantal: number } | null>(null);
  // Op een artikel en in Bewaard blijft de zoekterm in de URL. Het formulier staat bij de zoekresultaten.
  const toon = open && !openZoekroute;
  const scopeMelding = scope ? `. ${scope.tekst}${scope.bron?.gewist ? `. Bron ${scope.bron.gewist} is uitgezet; er wordt nu in alle bronnen gezocht` : ""}` : "";
  // Openen verbergt de pagina eronder; bij sluiten terug naar dezelfde plek.
  const plek = useRef(0);
  const openen = useCallback(() => {
    plek.current = openZoekroute ? 0 : window.scrollY;
    focusBijOpenen.current = true;
    setOpen(true);
    openZoekroute?.();
  }, [openZoekroute]);
  useEffect(() => {
    if (!toon || !query.trim()) return;
    const timer = window.setTimeout(() => setMelding({ query, aantal }), 400);
    return () => { window.clearTimeout(timer); setMelding(null); };
  }, [toon, query, aantal, scope?.tekst, modus, alleenKoppen, heleWoorden]);
  // "Terug naar zoekveld" zweeft over de resultaten: alleen tonen als het veld zelf uit beeld is (anders overlapt hij kaarttekst zonder nut). Zonder IntersectionObserver blijft hij zichtbaar.
  const [veldZichtbaar, setVeldZichtbaar] = useState(false);
  useEffect(() => {
    const el = toon ? invoer.current : null;
    if (!el || typeof IntersectionObserver === "undefined") { setVeldZichtbaar(false); return; }
    const io = new IntersectionObserver((l) => setVeldZichtbaar(l[l.length - 1].isIntersecting));
    io.observe(el);
    return () => { io.disconnect(); setVeldZichtbaar(false); };
  }, [toon, invoer]);
  const knop = useRef<HTMLButtonElement>(null);
  const focusBijOpenen = useRef(false);
  const sluit = useCallback(() => {
    flushSync(() => { onChange(""); scope?.wis?.(); setOpen(false); }); // eerst renderen: de onderste navigatie is verborgen zolang het formulier staat
    terugFocus(knop.current);
    if (plek.current) window.scrollTo(0, plek.current);
  }, [onChange, scope]);
  useEffect(() => { if (toon && focusBijOpenen.current) { focusBijOpenen.current = false; invoer.current?.focus(); } }, [toon, invoer]);
  useEffect(() => {
    const toets = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key === "Escape" && toon && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        sluit();
      } else if (((e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !e.ctrlKey && !e.metaKey)) && !toon && !e.altKey && !e.isComposing &&
        window.matchMedia("(hover: hover) and (pointer: fine)").matches && !staatFocusInInvoer(document.activeElement as HTMLElement | null)) {
        e.preventDefault();
        openen();
      }
    };
    document.addEventListener("keydown", toets);
    return () => document.removeEventListener("keydown", toets);
  }, [toon, sluit, openen]);
  // Buiten .shell renderen (container-type:inline-size), anders scrolt de vaste knop mee, net als de deelknop.
  const knopEl = <><button ref={knop} type="button" className="zoek-knop" aria-expanded={toon} {...(toon ? { "aria-controls": formId } : {})} aria-label="Zoeken" title="Zoeken" onClick={() => { if (toon) sluit(); else openen(); }}><Icon name="search" /></button>{toon && !!query.trim() && !veldZichtbaar && <button type="button" className="zoek-terug" onClick={() => invoer.current?.focus()}>Terug naar zoekveld</button>}</>;
  return (
    <div className="zoek-container">
      {typeof document === "undefined" ? knopEl : createPortal(knopEl, document.body)}
      {toon && <ZoekFormulier filtert={filtert} alleenKoppen={alleenKoppen} onAlleenKoppen={onAlleenKoppen} id={formId} query={query} onChange={onChange} sluit={sluit} invoer={invoer} scope={scope} aantal={aantal} modus={modus} onModus={onModus} heleWoorden={heleWoorden} onHeleWoorden={onHeleWoorden} />}
      <span className="zoek-status" aria-live="polite">{toon && (heeftZoekinvoer(query) && !normaliseer(query) ? zoekAanwijzing : query.trim() && melding?.query === query && melding.aantal === aantal ? resultaatTekst(aantal) + (modus === "of" ? " · één van de zoektermen (OF)" : " · alle zoektermen") + (heleWoorden ? " · hele woorden" : "") + scopeMelding : "")}</span>
    </div>
  );
}

export function ZoekFormulier({ filtert, id, query, onChange, sluit, invoer, scope, aantal = 0, alleenKoppen = false, onAlleenKoppen, modus = "alle", onModus = () => {}, heleWoorden = false, onHeleWoorden }: { filtert?: boolean; heleWoorden?: boolean; onHeleWoorden?: (waarde: boolean) => void; alleenKoppen?: boolean; onAlleenKoppen?: (waarde: boolean) => void; modus?: Zoekmodus; onModus?: (modus: Zoekmodus) => void; id?: string; query: string; onChange: (query: string) => void; sluit: () => void; invoer: React.RefObject<HTMLInputElement>; scope?: ZoekScope; aantal?: number }) {
  const compositie = useRef(false);
  // Geen maxLength: dat kapt plakken stil af en kan IME-invoer storen; hier melden we het wel, alleen als er echt tekst is weggegooid.
  const [ingekort, setIngekort] = useState(false);
  const wijzig = (tekst: string) => { const begrensd = begrensZoekterm(tekst); setIngekort(begrensd !== tekst); onChange(begrensd); };
  const zoekt = !!normaliseer(query) || !!filtert;
  const tijd = scope?.tijdvenster;
  const chips = ([
    [scope?.rubriek?.naam, () => scope!.rubriek!.onKies("")],
    [scope?.periode?.naam, () => scope!.periode!.onKies("")],
    [scope?.bron?.label && `Bron: ${scope.bron.label}`, () => scope!.bron!.onKies("")],
    [(tijd?.begin || tijd?.einde) && "Tijdvenster", () => tijd!.wijzig({})],
  ] as [string | undefined | false, () => void][]).filter(([naam]) => naam);
  const keuze = (label: string, alle: string, k?: ZoekKeuze) => k && <label className="zoek-scope">{label} <select value={k.waarde} onChange={(e) => k.onKies(e.target.value)}><option value="">{alle}</option>{k.opties.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select></label>;
  return <form id={id} className={`zoek-formulier${zoekt ? "" : " leeg"}`} role="search" onSubmit={(e) => { e.preventDefault(); if (!compositie.current && touchNu()) invoer.current?.blur(); }}>
        <input ref={invoer} className="zoek-invoer" type="search" enterKeyHint="search" aria-label="Zoek in het nieuws" aria-describedby={scope ? scopeId : hintId} value={query} onChange={(e) => wijzig(e.target.value)} onCompositionStart={() => { compositie.current = true; }} onCompositionEnd={() => { compositie.current = false; }} onBlur={() => { compositie.current = false; }} onKeyDown={(e) => {
          if (e.key === "Enter" && (compositie.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)) { e.preventDefault(); return; }
          if (e.key === "Escape") {
            e.stopPropagation();
            if (compositie.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            e.preventDefault(); sluit();
          }
        }} />
        <button type="button" className="zoek-sluit" onClick={sluit}>Sluiten</button>
        <span className="zoek-scope" role="status">{ingekort && query ? `Zoekopdracht ingekort tot ${MAX_ZOEKTEKENS} tekens` : ""}</span>
        {zoekt && <span className="zoek-scope zoek-telling">{resultaatTekst(aantal)}{modus === "of" ? " · één van de zoektermen (OF)" : ""}{heleWoorden ? " · hele woorden" : ""}</span>}
        {aantal > 0 && zoekt && <a href={`#${resultatenId}`} className="zoek-wis-filters zoek-naar-resultaten" onClick={(e) => { e.preventDefault(); focusResultaten(document, e.currentTarget.closest<HTMLElement>(".topbar")); }}>Ga naar resultaten ({aantal})</a>}
        <details className="zoek-filters"><summary className="zoek-filters-knop">Filters</summary>
        {keuze("Rubriek", "Alle rubrieken", scope?.rubriek)}
        {keuze("Periode", "Alle dagen", scope?.periode)}
        <label className="zoek-scope"><input type="checkbox" checked={modus === "of"} onChange={(e) => onModus(e.target.checked ? "of" : "alle")} /> Vind één van de zoektermen (OF)</label>
        <label className="zoek-scope"><input type="checkbox" checked={heleWoorden} onChange={(e) => onHeleWoorden?.(e.target.checked)} /> Alleen hele woorden</label>
        <ZoekExtra query={query} aantal={aantal} reset={`${modus}|${alleenKoppen}|${heleWoorden}`} tijdvenster={scope?.tijdvenster} />
        <label className="zoek-scope">Zoeken in <select value={alleenKoppen ? "koppen" : "alles"} onChange={(e) => onAlleenKoppen?.(e.target.value === "koppen")}><option value="alles">Alle velden</option><option value="koppen">Alleen koppen</option></select></label>
        {scope?.bron && (scope.bron.opties.length > 0 || scope.bron.gekozen) && <label className="zoek-scope">Bron <select value={scope.bron.gekozen} onChange={(e) => scope.bron!.onKies(e.target.value)}><option value="">Alle bronnen</option>{scope.bron.opties.map((o) => <option key={o.sleutel} value={o.sleutel}>{o.label} ({o.aantal})</option>)}</select></label>}
        {scope && <span className="zoek-scope">{uitsluitTip}</span>}
        </details>
        {chips.length > 0 && <div className="zoek-scope">{chips.map(([naam, wis]) => <button type="button" className="zoek-chip" key={naam as string} aria-label={`Wis filter ${naam}`} onClick={wis}>{naam} <span aria-hidden="true">×</span></button>)}</div>}
        {scope?.bron?.gewist && <span className="zoek-scope" role="status">Bron {scope.bron.gewist} is uitgezet; er wordt nu in alle bronnen gezocht</span>}
        {scope ? <span id={scopeId} className={scope.wis && zoekt ? "sr-only" : "zoek-scope"}>{scope.tekst}</span> : <span id={hintId} className="zoek-scope">{uitsluitTip}</span>}
      </form>;
}

export function ZoekLeeg({ query, bron, onWis, onWisFilters, suggesties = [], onSuggestie }: { query: string; bron?: string; onWis: () => void; onWisFilters?: () => void; suggesties?: string[]; onSuggestie?: (term: string) => void }) {
  const zoekbaar = !!normaliseer(query);
  return <div className="zoek-leeg">{zoekbaar ? <><strong>Niets gevonden voor “{query}”{bron ? ` in bron ${bron}` : ""}</strong><span>Controleer de spelling of probeer een ander woord.</span></> : query ? zoekAanwijzing : "Geen berichten met deze filters."}{suggesties.length > 0 && <div role="group" aria-label="Zoeksuggesties">Zoeksuggesties: {suggesties.map((term) => <button type="button" className="zoek-wis" key={term} onClick={() => onSuggestie?.(term)}>{term}</button>)}</div>}<button type="button" className="zoek-wis" onClick={onWis}>Wis zoekopdracht</button>{onWisFilters && <button type="button" className="zoek-wis" onClick={onWisFilters}>Wis filters en zoek opnieuw</button>}</div>;
}
