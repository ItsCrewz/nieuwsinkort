import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { rustig } from "./beweging";
import { Icon } from "./icons";
import { rubriekTabId, tabOpties, tabToets, type TabOpt } from "./tabs";
import type { Data, View } from "./types";

export // ---------------------------------------------------------------- tabs
// Gesegmenteerde rubriekkeuze. Past alles niet op één regel, dan gaan de laatste rubrieken in "Meer"
// (er scrollt dus niets zijwaarts in de header). De actieve rubriek staat altijd zichtbaar.
function Tabs({ data, view, onChange, horizontaal = false, geen = false }: { data: Data; view: View; onChange: (v: View) => void; horizontaal?: boolean; geen?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const focusKeuze = useRef<View | null>(null);
  const [fit, setFit] = useState<{ short: boolean; count: number }>({ short: false, count: 99 });
  const [open, setOpen] = useState(false);
  const options: TabOpt[] = useMemo(() => tabOpties(data.items, view), [data.items, view]);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === view));

  // Welke tabs passen? Meten in een onzichtbare kopie (vaste breedtes, geen layout-sprongen in beeld).
  const compute = useCallback(() => {
    const wrap = wrapRef.current;
    const m = measureRef.current;
    if (!wrap || !m) return;
    const avail = wrap.clientWidth;
    const pick = (short: boolean) => {
      const row = m.querySelector<HTMLElement>(short ? ".m-short" : ".m-long");
      if (!row) return null;
      const kids = [...row.children] as HTMLElement[];
      const pad = 6; // binnenrand van de track
      const ws = kids.slice(0, options.length).map((k) => k.offsetWidth);
      const meer = kids[options.length]?.offsetWidth ?? 70;
      const total = ws.reduce((a, b) => a + b, 0) + pad;
      if (total <= avail) return options.length;
      let k = options.length - 1;
      const need = (n: number) => {
        let sum = ws.slice(0, n).reduce((a, b) => a + b, 0);
        if (activeIdx >= n) sum += ws[activeIdx];
        return sum + meer + pad;
      };
      while (k > 1 && need(k) > avail) k--;
      return k;
    };
    const long = avail >= 560 ? pick(false) : null;
    if (long !== null && long === options.length) setFit((f) => (f.short || f.count !== long ? { short: false, count: long } : f));
    else {
      const k = pick(true) ?? options.length;
      setFit((f) => (!f.short || f.count !== k ? { short: true, count: k } : f));
    }
  }, [options, activeIdx]);
  useLayoutEffect(() => compute(), [compute]);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || horizontaal || !window.ResizeObserver) return;
    const ro = new ResizeObserver(() => compute());
    ro.observe(wrap);
    document.fonts?.ready.then(() => compute()).catch(() => {});
    return () => ro.disconnect();
  }, [compute, horizontaal]);

  const shown = horizontaal ? options : options.filter((_, i) => i < fit.count || i === activeIdx);
  const rest = options.filter((o) => !shown.includes(o));

  useLayoutEffect(() => {
    if (open) moreRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);
  useLayoutEffect(() => {
    if (focusKeuze.current !== view) return;
    listRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    focusKeuze.current = null;
  }, [view, fit]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      moreRef.current?.querySelector<HTMLButtonElement>(".more-btn")?.focus();
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  // Horizontale balk: actieve rubriek in het midden (alleen de balk scrolt, nooit de pagina) en een fade waar nog meer staat.
  const fade = useCallback(() => {
    const r = listRef.current?.querySelector<HTMLElement>(".seg-tabs");
    if (!r || !horizontaal) return;
    const links = r.scrollLeft, max = r.scrollWidth - r.clientWidth;
    r.parentElement?.toggleAttribute("data-l", links > 4);
    r.parentElement?.toggleAttribute("data-r", links < max - 4);
  }, [horizontaal]);
  const centreer = useCallback((gedrag: ScrollBehavior) => {
    const r = listRef.current?.querySelector<HTMLElement>(".seg-tabs");
    const sel = r?.querySelector<HTMLElement>('[aria-selected="true"]');
    const doel = r && sel && horizontaal ? Math.max(0, sel.offsetLeft - (r.clientWidth - sel.offsetWidth) / 2) : null;
    fade();
    if (doel !== null) r?.scrollTo({ left: doel, behavior: gedrag });
  }, [horizontaal, fade]);
  useLayoutEffect(() => centreer(rustig() ? "auto" : "smooth"), [view, centreer]);
  useEffect(() => {
    const r = listRef.current?.querySelector<HTMLElement>(".seg-tabs");
    // Bij resize/draaien (desktop naar mobiel) blijft de actieve rubriek in beeld; direct, alleen de balk scrolt.
    const na = () => centreer("auto");
    window.addEventListener("resize", na);
    window.addEventListener("orientationchange", na);
    let frame = 0;
    const scrol = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fade(); }); };
    if (horizontaal) r?.addEventListener("scroll", scrol, { passive: true });
    const ro = r && window.ResizeObserver ? new ResizeObserver(na) : null;
    if (r) ro?.observe(r);
    return () => {
      window.removeEventListener("resize", na);
      window.removeEventListener("orientationchange", na);
      ro?.disconnect();
      r?.removeEventListener("scroll", scrol);
      cancelAnimationFrame(frame);
    };
  }, [centreer, fade, horizontaal]);

  const label = (o: TabOpt) => horizontaal ? o.label : (fit.short ? o.short : o.label);
  return (
    <nav className={`tabs${horizontaal ? " horizontaal" : ""}`} aria-label="Rubrieken">
      <div className="tabs-in" ref={wrapRef}>
        <div className="seg" ref={listRef}>
          <div className="seg-tabs" role="tablist" aria-label="Rubrieken">
          {shown.map((o) => (
            <button
              key={o.value}
              type="button"
              className={`tab cat-${o.id}`}
              role="tab"
              id={rubriekTabId(o.value)}
              data-video-tab={o.value === "filmpjes" ? "" : undefined}
              aria-controls="rubriek-paneel"
              aria-selected={!geen && view === o.value}
              tabIndex={view === o.value ? 0 : -1}
              onKeyDown={tabToets}
              onClick={() => onChange(o.value)}
            >
              {label(o)}
            </button>
          ))}
          </div>
          {rest.length ? (
            <div className="more-wrap" ref={moreRef}>
              <button type="button" className={`tab more-btn ${open ? "open" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                Meer <Icon name="chevdown" className="sm" />
              </button>
              {open ? (
                <div className="menu" role="menu" onKeyDown={(e) => {
                  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
                  const index = items.indexOf(document.activeElement as HTMLElement);
                  let volgende = index;
                  if (e.key === "ArrowDown") volgende = (index + 1) % items.length;
                  else if (e.key === "ArrowUp") volgende = (index - 1 + items.length) % items.length;
                  else if (e.key === "Home") volgende = 0;
                  else if (e.key === "End") volgende = items.length - 1;
                  else return;
                  e.preventDefault();
                  items[volgende]?.focus();
                }}>
                  {rest.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      data-video-tab={o.value === "filmpjes" ? "" : undefined}
                      onClick={() => {
                        focusKeuze.current = o.value;
                        setOpen(false);
                        onChange(o.value);
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        {!horizontaal && <div className="seg-measure" ref={measureRef} aria-hidden="true">
          {[false, true].map((short) => (
            <div key={String(short)} className={`seg ${short ? "m-short" : "m-long"}`}>
              {options.map((o) => (
                <span key={o.value} className="tab-m">
                  {short ? o.short : o.label}
                </span>
              ))}
              <span className="tab-m">
                Meer <Icon name="chevdown" className="sm" />
              </span>
            </div>
          ))}
        </div>}
      </div>
    </nav>
  );
}
