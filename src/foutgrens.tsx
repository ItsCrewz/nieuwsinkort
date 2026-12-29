import { Component, createElement, lazy, type ComponentType, type ReactNode } from "react";

type Props = { children: ReactNode; code: string; herstel?: () => void; ruimte?: string };

// React onthoudt een afgewezen lazy-import; een verse lazy probeert de chunk opnieuw.
export function lazyHerstel<C extends ComponentType<any>>(laad: () => Promise<{ default: C }>) {
  let L = lazy(laad);
  const Comp = ((props: object) => createElement(L as ComponentType<any>, props)) as unknown as C;
  return Object.assign(Comp, { herstel: () => { L = lazy(laad); } });
}

// Ook "Unable to preload CSS": Vite gooit dat vóór de import als de CSS-dependency na een deploy weg is.
const CHUNK_FOUT = /dynamically imported module|module script failed|Unable to preload CSS/i;

// Eén keer per tabsessie (#1613). De guard wordt nooit gewist, anders kan een blijvend kapotte chunk eindeloos herladen.
function magHerladen(fout: Error | null) {
  if (fout?.name !== "ChunkLoadError" && !CHUNK_FOUT.test(fout?.message ?? "")) return false;
  try {
    const s = window.sessionStorage, k = "nik-herladen";
    // Offline zou herladen de werkende app vervangen door de foutpagina van de browser.
    if (navigator.onLine === false || s.getItem(k)) return false;
    s.setItem(k, "1");
    return s.getItem(k) === "1";
  } catch { return false; }
}

export class Foutgrens extends Component<Props, { fout: boolean; poging: number }> {
  state = { fout: false, poging: 0 };

  static getDerivedStateFromError() {
    return { fout: true };
  }

  componentDidCatch(fout: Error) {
    console.error(this.props.code);
    if (magHerladen(fout)) window.location.reload();
  }

  render() {
    if (this.state.fout) return (
      <div className={this.props.ruimte ?? "empty"} role="alert">
        Dit onderdeel kon niet worden weergegeven.
        <button type="button" className="linkbtn" onClick={() => { this.props.herstel?.(); this.setState((s) => ({ fout: false, poging: s.poging + 1 })); }}>
          Opnieuw proberen
        </button>
        {this.state.poging > 0 && this.props.herstel ? (
          // Handmatig herstel; reload behoudt route en query.
          <button type="button" className="linkbtn" onClick={() => window.location.reload()}>
            Pagina herladen
          </button>
        ) : null}
      </div>
    );
    return this.props.children;
  }
}

export function registreerClientfouten(win: Window) {
  win.addEventListener("error", () => console.error("CLIENT_ONERROR"));
  win.addEventListener("unhandledrejection", () => console.error("CLIENT_UNHANDLED_REJECTION"));
}
