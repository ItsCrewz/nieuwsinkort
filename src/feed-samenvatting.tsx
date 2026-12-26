import { useEffect, useRef, useState } from "react";
import { puntKlaar } from "./afkap";
import { createPortal } from "react-dom";
import type { Video } from "./types";
import { Icon } from "./icons";
import { videoSlug } from "./slug";
import { svCache } from "./samenvattingcache";
import { useSamenvatting } from "./usesamenvatting";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();
export function SamenvattingKnop({ v }: { v: Video }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const klaar = (svCache.get(videoSlug(v)) as any)?.ok === true;
  return (
    <>
      <button ref={opener} type="button" className={`f-btn${klaar ? " sv-klaar" : ""}`} onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-haspopup="dialog">
        Samenvatting{klaar ? <span className="sv-dot" aria-label="klaar" title="Staat al klaar" /> : null}
      </button>
      {open ? createPortal(<SamenvattingBlad v={v} opener={opener} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}
function SamenvattingBlad({ v, opener, onClose }: { v: Video; opener: React.RefObject<HTMLButtonElement>; onClose: () => void }) {
  const id = videoSlug(v);
  const { res, opnieuw } = useSamenvatting(id);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); opener.current?.focus({ preventScroll: true }); };
  }, [onClose, opener]);
  const toets = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key !== "Tab") return;
    const knoppen = Array.from(sheet.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []).filter((knop) => knop.getClientRects().length > 0);
    const eerste = knoppen[0];
    const laatste = knoppen[knoppen.length - 1];
    if (e.shiftKey && document.activeElement === eerste) { e.preventDefault(); laatste?.focus(); }
    else if (!e.shiftKey && document.activeElement === laatste) { e.preventDefault(); eerste?.focus(); }
  };
  const min = res && res.ok && res.sec ? Math.max(1, Math.round(res.sec / 60)) : 0;
  return (
    <div className="sv-wrap" onClick={(e) => { e.stopPropagation(); onClose(); }} onPointerDown={stop} onTouchStart={stop} onTouchMove={stop} onWheel={stop} onKeyDown={toets}>
      <div ref={sheet} className="sv-sheet" role="dialog" aria-modal="true" aria-labelledby="sv-kop" onClick={stop}>
        <div className="sv-head">
          <h2 id="sv-kop" className="sv-kop">Samenvatting</h2>
          <button ref={closeBtn} type="button" className="sv-x" onClick={onClose} aria-label="Sluit samenvatting">
            <Icon name="x" />
          </button>
        </div>
        <p className="sv-titel">{v.titel}</p>
        <div className="sv-body" aria-live="polite" aria-busy={!res}>
          {!res ? (
            <p className="sv-laden"><span className="sv-dot" aria-hidden="true" />Even kijken en luisteren…</p>
          ) : res.ok ? (
            <>
              <ul className="sv-punten">{res.punten.map((p) => puntKlaar(p)).filter(Boolean).map((p, k) => <li key={k}>{p}</li>)}</ul>
              <p className="sv-bron">
                {res.bron === "spraak" ? `Uit wat er gezegd wordt${min ? ` (eerste ${min} min)` : ""}` : "Uit de ondertiteling"} · samengevat door AI, kan foutjes bevatten
              </p>
            </>
          ) : (
            <>
              <p className="sv-fout">{res.fout}</p>
              {["fout", "net", "bezig", "geblokkeerd"].includes(res.code) ? (
                <button type="button" className="f-btn" onClick={() => { closeBtn.current?.focus({ preventScroll: true }); opnieuw(); }}>Probeer opnieuw</button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

