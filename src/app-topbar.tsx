import { useEffect, useRef, type ReactNode } from "react";
import type { Theme } from "./app-thema";
import { FocusSwitch } from "./ui";
import { Icon } from "./icons";

export function TopBar({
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

