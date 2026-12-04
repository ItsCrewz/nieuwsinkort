import type { ReactNode } from "react";
import { Frame } from "./app-frame";
import type { Data } from "./types";
import { amsterdamTime, cap } from "./nieuws-hulp";
import { Icon } from "./icons";

export function Dateline({ raw, error }: { raw: Data | null; error: boolean }) {
  return (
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
}

export function LaadStatus({ error, reload }: { error: boolean; reload: () => void }) {
  return (
    <>{error ? (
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
          )}</>
  );
}

export function FilterNotitie({ aantal, hidden, onAanpassen, onReset }: { aantal: number; hidden: number; onAanpassen: () => void; onReset: () => void }) {
  return aantal ? (
    <div className="filternote" role="status">
      <span>
        {hidden ? `${hidden} ${hidden === 1 ? "bericht" : "berichten"} verborgen` : "Bronnenfilter staat aan"} · {aantal} {aantal === 1 ? "bron" : "bronnen"} uit
      </span>
      <button type="button" className="textbtn" onClick={onAanpassen}>
        Aanpassen
      </button>
      <button type="button" className="textbtn" onClick={onReset}>
        Alles tonen
      </button>
    </div>
  ) : null;
}

export function GedeeldVerlopen({ dag, top, footer }: { dag: string; top: ReactNode; footer: ReactNode }) {
    return (
      <Frame top={top}>
        <main className="wrap" id="top" tabIndex={-1}>
          <div className="empty" role="status">
            Dit bericht van {dag} is niet meer beschikbaar.
            <a className="linkbtn" href="#/">Bekijk het actuele overzicht</a>
          </div>
          {footer}
        </main>
      </Frame>
    );
}
