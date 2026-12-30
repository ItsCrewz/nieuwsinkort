import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Bron } from "./types";
import type { CatalogStatus, SourceGroup, SourceRow } from "./sources";
import { telling } from "./sources";

const hhmm = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(+d)) return "";
  const opt: Intl.DateTimeFormatOptions = { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" };
  const day = (x: Date) => x.toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" });
  return day(d) === day(new Date()) ? d.toLocaleTimeString("nl-NL", opt) : d.toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "short", day: "numeric", month: "short", ...(Date.now() - +d > 300 * 864e5 ? { weekday: undefined, year: "numeric" } : {}) });
};

/** Label met tijd, alleen als de tijd werkelijk weergegeven kan worden. */
const met = (label: string, iso?: string) => {
  const t = hhmm(iso);
  return t ? `${label} ${t}` : "";
};

/** Tekst per bron. "Vandaag niets" alleen als de feed zelf vandaag echt niets publiceerde. */
export function sourceLine(s: SourceRow): string {
  const inOverzicht = s.count ? `${s.count} in overzicht` : "";
  const st = s.stat;
  if (!st) return inOverzicht || "Niet in overzicht"; // oude data.json zonder bronstats: niets beweren over 'vandaag'
  // Ophalen mislukt is iets anders dan "vandaag niets": zeg het eerlijk, met wanneer het voor het laatst wél lukte.
  if (telling(st.vandaag) == null) return ["Ophalen mislukt", met("laatst gelukt", st.ok) || met("laatste bericht", st.laatste), inOverzicht].filter(Boolean).join(" · ");
  const bij = met("bijgewerkt", st.ok); // laatste gelukte ophaalronde (elk kwartier)
  const gestoord = !!(st.fout || st.storing);
  const deels = gestoord ? "deels mislukt" : "";
  // Nul gevonden bij een deels mislukte ophaling: stand onvolledig, niet beweren dat de bron niets publiceerde.
  if (st.vandaag === 0 && gestoord) return [["Stand onvolledig", met("laatste", st.laatste)].filter(Boolean).join(" · "), bij, deels].filter(Boolean).join(" · ");
  if (st.vandaag === 0) return [["Vandaag niets", met("laatste", st.laatste)].filter(Boolean).join(" · "), bij, deels].filter(Boolean).join(" · ");
  return [`${st.vandaag} vandaag`, inOverzicht, bij, deels].filter(Boolean).join(" · ");
}
import { Icon } from "./icons";
import { animeer, rustig } from "./beweging";
import { GroupToggle, Switch } from "./ui";
import { veiligeUrl } from "./url";
import { vergrendelScroll } from "./scrollslot";

/** Groepsregel: een onvolledige telling wordt nooit als volledig dagtotaal getoond. */
function groupLine(g: SourceGroup): string {
  if (g.published == null) return `${g.total} in overzicht · dagtelling onbekend`;
  return g.onvolledig ? `minstens ${g.published} berichten vandaag (onvolledig)` : `${g.published} berichten vandaag`;
}

/** Paneel met alle bronnen; rechts op desktop, onderaan (bottom sheet) op mobiel. */
export function SourcesSheet({
  catalogStatus = "klaar",
  onOpnieuw,
  groups,
  weer,
  off,
  setMany,
  reset,
  onClose,
}: {
  catalogStatus?: CatalogStatus;
  onOpnieuw?: () => void;
  groups: SourceGroup[];
  weer: Bron[];
  off: Set<string>;
  setMany: (keys: string[], on: boolean) => void;
  reset: () => void;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const sluiting = useRef<{ bezig: boolean; klaar: boolean; timer?: number }>({ bezig: false, klaar: false });
  const trek = useRef<{ id: number; begin: number; start: number; afstand: number; getoond: number; frame: number } | null>(null);
  const terugveer = useRef<Animation | null>(null);
  const pakAnimatie = (el: HTMLElement, animatie = terugveer.current) => {
    if (!animatie) return 0;
    const transform = getComputedStyle(el).transform;
    animatie.cancel();
    terugveer.current = null;
    return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
  };
  const afronden = () => {
    if (sluiting.current.klaar) return;
    sluiting.current.klaar = true;
    window.clearTimeout(sluiting.current.timer);
    onClose();
  };
  const close = () => {
    if (sluiting.current.bezig || sluiting.current.klaar) return;
    sluiting.current.bezig = true;
    const t = trek.current, el = panel.current;
    if (el && (t || terugveer.current)) {
      const getoond = t?.getoond ?? pakAnimatie(el);
      trek.current = null;
      if (t?.frame) cancelAnimationFrame(t.frame);
      el.style.removeProperty("transform");
      el.style.setProperty("--sh-trek", `${getoond}px`);
    }
    if (rustig()) return afronden();
    setClosing(true);
    sluiting.current.timer = window.setTimeout(afronden, 360); // vangnet als animationend niet komt
  };
  const beginTrek = (e: PointerEvent<HTMLSpanElement>) => {
    const el = panel.current;
    if (!el || trek.current || !e.isPrimary || e.button !== 0 || sluiting.current.bezig) return;
    const start = pakAnimatie(el, terugveer.current ?? el.getAnimations?.()[0]);
    if (start) el.style.transform = `translateY(${start}px)`;
    e.currentTarget.setPointerCapture(e.pointerId);
    trek.current = { id: e.pointerId, begin: e.clientY, start, afstand: start, getoond: start, frame: 0 };
  };
  const volgTrek = (e: PointerEvent<HTMLSpanElement>) => {
    const t = trek.current;
    if (!t || t.id !== e.pointerId) return;
    t.afstand = Math.max(0, t.start + e.clientY - t.begin);
    if (!t.frame && !rustig()) t.frame = requestAnimationFrame(() => {
      t.frame = 0;
      t.getoond = t.afstand;
      panel.current?.style.setProperty("transform", `translateY(${t.getoond}px)`);
    });
  };
  const eindTrek = (e: PointerEvent<HTMLSpanElement>) => {
    const t = trek.current, el = panel.current;
    if (!t || t.id !== e.pointerId) return;
    if (e.type === "pointerup" && e.clientY - t.begin >= 80) { close(); return; }
    trek.current = null;
    if (t.frame) cancelAnimationFrame(t.frame);
    if (!el) return;
    el.style.removeProperty("transform");
    if (t.getoond) terugveer.current = animeer(el, [{ transform: `translateY(${t.getoond}px)` }, { transform: "none" }]);
  };
  useEffect(() => {
    sluiting.current.klaar = false;
    const prevFocus = document.activeElement as HTMLElement | null;
    // Tab blijft in het venster: alleen zichtbare, ingeschakelde bediening (knoppen, Weer-links) telt mee.
    const bedien = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])") ?? []).filter((el) => el.getClientRects().length > 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close();
      if (e.key !== "Tab") return;
      const lijst = bedien();
      const eerste = lijst[0], laatste = lijst[lijst.length - 1];
      const nu = document.activeElement as HTMLElement | null;
      if (!eerste || !nu || !panel.current?.contains(nu)) {
        e.preventDefault();
        (eerste ?? closeBtn.current)?.focus({ preventScroll: true });
      } else if (e.shiftKey && nu === eerste) {
        e.preventDefault();
        laatste.focus({ preventScroll: true });
      } else if (!e.shiftKey && nu === laatste) {
        e.preventDefault();
        eerste.focus({ preventScroll: true });
      }
    };
    // Focus die toch buiten het venster belandt (muis, schermlezer) gaat terug naar de sluitknop.
    const onIn = (e: FocusEvent) => {
      if (panel.current && e.target instanceof Node && !panel.current.contains(e.target)) closeBtn.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener?.("focusin", onIn);
    const ontgrendel = vergrendelScroll();
    closeBtn.current?.focus({ preventScroll: true });
    return () => {
      sluiting.current.klaar = true;
      if (trek.current?.frame) cancelAnimationFrame(trek.current.frame);
      terugveer.current?.cancel();
      terugveer.current = null;
      window.clearTimeout(sluiting.current.timer);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener?.("focusin", onIn);
      ontgrendel();
      const leesmenu = prevFocus?.closest?.(".leesinstellingen:not([open])");
      const herstel = leesmenu?.querySelector("summary") ?? prevFocus;
      herstel?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const nOff = off.size;
  return createPortal(
    <div className="app modal-root">
      <div className={`sheet-root ${closing ? "out" : ""}`} role="dialog" aria-modal="true" aria-labelledby="bronnen-titel">
        <button className="scrim" aria-label="Sluit bronnen" tabIndex={-1} onClick={close} />
        <div
          className="sheet"
          ref={panel}
          onAnimationEnd={(e) => {
            if (closing && e.target === panel.current) afronden();
          }}
        >
          <div className="sh-head">
            <span className="grab" aria-hidden="true" onPointerDown={beginTrek} onPointerMove={volgTrek}
              onPointerUp={eindTrek} onPointerCancel={eindTrek} onLostPointerCapture={eindTrek} />
            <div className="sh-row">
              <h2 id="bronnen-titel" className="sh-title">Bronnen</h2>
              <button ref={closeBtn} type="button" className="iconbtn" aria-label="Sluit bronnen" onClick={close}>
                <Icon name="x" />
              </button>
            </div>
            <p className="sh-intro">
              Alles wat deze site leest, per rubriek. Zet een bron uit om de berichten ervan te verbergen. Een bericht verdwijnt pas als
              al zijn bronnen uit staan.
            </p>
            <div className="sh-bar">
              <span className="sh-state">{nOff ? `${nOff} ${nOff === 1 ? "bron" : "bronnen"} uit` : "Alle bronnen staan aan"}</span>
              <button type="button" className="textbtn" onClick={reset} disabled={!nOff}>
                Alles weer aan
              </button>
            </div>
            {catalogStatus !== "klaar" && onOpnieuw && (
              <div className="sh-bar" role={catalogStatus === "fout" ? "alert" : "status"}>
                <span className="sh-state">{catalogStatus === "fout" ? "De bronnenlijst kon niet worden geladen; mogelijk ontbreken bronnen." : "Bronnenlijst laden…"}</span>
                <button type="button" className="textbtn" onClick={onOpnieuw} disabled={catalogStatus === "laden"}>
                  Opnieuw proberen
                </button>
              </div>
            )}
          </div>
          <div className="sh-body">
            {groups.map((g) => {
              const keys = g.sources.map((s) => s.key);
              const nOn = keys.filter((k) => !off.has(k)).length;
              const state: boolean | "mixed" = nOn === keys.length ? true : nOn === 0 ? false : "mixed";
              return (
                <section key={g.id} className={`sh-group cat-${g.id}`} aria-labelledby={`grp-${g.id}`}>
                  <div className="sh-ghead">
                    <div>
                      <h3 id={`grp-${g.id}`} className="kicker">
                                                {g.label}
                      </h3>
                      <span className="sh-gmeta">
                        {g.sources.length} {g.sources.length === 1 ? "bron" : "bronnen"} ·{" "}
                        {groupLine(g)}
                      </span>
                    </div>
                    <label className="sh-all">
                      <span>Alles</span>
                      <GroupToggle checked={state} label={`Alle bronnen in ${g.label}`} onChange={(on) => setMany(keys, on)} />
                    </label>
                  </div>
                  <ul className="sh-list">
                    {g.sources.map((s) => {
                      const on = !off.has(s.key);
                      return (
                        <li key={s.key} className={on ? "" : "is-off"}>
                          <div className="sh-name">
                            <span>{s.naam}</span>
                            <small>
                              <span className="tnum">{sourceLine(s)}</span>
                              {s.info ? ` · ${s.info}` : ""}
                            </small>
                          </div>
                          <Switch checked={on} label={`${s.naam} (${g.label})`} onChange={(v) => setMany([s.key], v)} />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {weer.length ? (
              <section className="sh-group" aria-labelledby="grp-weer">
                <div className="sh-ghead">
                  <div>
                    <h3 id="grp-weer" className="kicker">
                                            Weer
                    </h3>
                    <span className="sh-gmeta">Altijd aan</span>
                  </div>
                </div>
                <ul className="sh-list">
                  {weer.map((b) => (
                    <li key={b.href}>
                      <a className="sh-name" href={veiligeUrl(b.href)} target="_blank" rel="noreferrer">
                        <span>{b.site}</span>
                        <span className="sr-only"> (opent in nieuw tabblad)</span>
                      </a>
                      <Icon name="ext" className="sm muted" />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
