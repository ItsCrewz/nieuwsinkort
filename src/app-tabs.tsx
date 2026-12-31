import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { rustig } from "./beweging";
import { rubriekTabId, tabOpties, tabToets } from "./tabs";
import type { Data, View } from "./types";

export function Tabs({ data, view, onChange, geen = false }: { data: Data; view: View; onChange: (v: View) => void; geen?: boolean }) {
  const listRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => tabOpties(data.items, view), [data.items, view]);

  // Horizontale balk: actieve rubriek in het midden (alleen de balk scrolt, nooit de pagina) en een fade waar nog meer staat.
  const fade = useCallback(() => {
    const r = listRef.current;
    if (!r) return;
    const links = r.scrollLeft, max = r.scrollWidth - r.clientWidth;
    r.parentElement?.toggleAttribute("data-l", links > 4);
    r.parentElement?.toggleAttribute("data-r", links < max - 4);
  }, []);
  const centreer = useCallback((gedrag: ScrollBehavior) => {
    const r = listRef.current;
    const sel = r?.querySelector<HTMLElement>('[aria-selected="true"]');
    const doel = r && sel ? Math.max(0, sel.offsetLeft - (r.clientWidth - sel.offsetWidth) / 2) : null;
    fade();
    if (doel !== null) r?.scrollTo({ left: doel, behavior: gedrag });
  }, [fade]);
  useLayoutEffect(() => centreer(rustig() ? "auto" : "smooth"), [view, centreer]);
  useEffect(() => {
    const r = listRef.current;
    // Bij resize/draaien (desktop naar mobiel) blijft de actieve rubriek in beeld; direct, alleen de balk scrolt.
    const na = () => centreer("auto");
    window.addEventListener("resize", na);
    window.addEventListener("orientationchange", na);
    let frame = 0;
    const scrol = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fade(); }); };
    r?.addEventListener("scroll", scrol, { passive: true });
    const ro = r && window.ResizeObserver ? new ResizeObserver(na) : null;
    if (r) ro?.observe(r);
    return () => {
      window.removeEventListener("resize", na);
      window.removeEventListener("orientationchange", na);
      ro?.disconnect();
      r?.removeEventListener("scroll", scrol);
      cancelAnimationFrame(frame);
    };
  }, [centreer, fade]);

  return (
    <nav className="tabs horizontaal" aria-label="Rubrieken">
      <div className="tabs-in">
        <div className="seg">
          <div className="seg-tabs" ref={listRef} role="tablist" aria-label="Rubrieken">
            {options.map((o) => (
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
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}
