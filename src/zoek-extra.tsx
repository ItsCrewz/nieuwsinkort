import { useEffect, useState, type ComponentProps } from "react";
import { navTekst, naarResultaat, resultatenId } from "./zoekbalk";
import { normaliseer } from "./zoek";
import { filterZoekTijd, valideerZoekTijd, type ZoekTijd } from "./zoek-tijdvenster";

const MELDING = { ongeldig: "Vul een geldige begin- en eindtijd in.", omgekeerd: "De begintijd moet vóór of gelijk aan de eindtijd zijn." };

// Los geladen onderdelen van het zoekformulier (houdt de hoofdbundel klein, #1461).
function ZoekTijdVeld({ begin = "", einde = "", wijzig }: { begin?: string; einde?: string; wijzig: (t: ZoekTijd) => void }) {
  const zet = (b: string, e: string) => wijzig({ begin: b, einde: e, pas: (items, gegenereerd) => filterZoekTijd(items, b, e, Date.parse(gegenereerd || "") || Date.now(), Date.now()) });
  const fout = valideerZoekTijd(begin, einde);
  return <fieldset className="zoek-scope">
    <legend>Publicatietijd begrenzen</legend>
    <label>Vanaf <input type="datetime-local" value={begin} onChange={(e) => zet(e.target.value, einde)} aria-describedby="zoek-tijd-hulp" aria-invalid={!!fout || undefined} /></label>{" "}
    <label>Tot en met <input type="datetime-local" value={einde} onChange={(e) => zet(begin, e.target.value)} aria-describedby="zoek-tijd-hulp" aria-invalid={!!fout || undefined} /></label>{" "}
    <button type="button" className="zoek-wis-filters" onClick={() => wijzig({})}>Wis tijdvenster</button>
    <span id="zoek-tijd-hulp"> Tijden zijn in uw lokale tijdzone. Bij een geldig tijdvenster vallen berichten zonder betrouwbare tijd weg.</span>
    <span role="status" aria-live="polite">{fout && MELDING[fout]}</span>
  </fieldset>;
}

// Eigen component: de hooks staan los van het formulier. Alleen een klik/Enter op een knop verplaatst de focus, nooit tijdens typen.
export function ResultaatNav({ query, aantal, reset }: { query: string; aantal: number; reset: string }) {
  // focusin op een kaart houdt de teller gelijk.
  const [huidig, setHuidig] = useState<number | null>(null);
  const [navMelding, setNavMelding] = useState("");
  useEffect(() => { setHuidig(null); setNavMelding(""); }, [reset, aantal]);
  useEffect(() => {
    if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    const inFocus = (e: Event) => {
      const kaart = (e.target as HTMLElement | null)?.closest?.(`#${resultatenId} .nc`) as HTMLElement | null | undefined;
      const i = kaart ? Number(kaart.dataset.i) : NaN;
      if (Number.isInteger(i)) { setHuidig(i); setNavMelding(""); }
    };
    document.addEventListener("focusin", inFocus);
    return () => document.removeEventListener("focusin", inFocus);
  }, []);
  const spring = (richting: -1 | 1) => {
    const doel = (huidig ?? -1) + richting;
    if (doel < 0) { setNavMelding(navTekst(0, aantal, "eerste")); if (huidig === null) { setHuidig(0); naarResultaat(document, 0); } return; }
    if (doel >= aantal) { setNavMelding(navTekst(aantal - 1, aantal, "laatste")); return; }
    setHuidig(doel);
    setNavMelding(navTekst(doel, aantal));
    naarResultaat(document, doel);
  };
  if (aantal < 2 || !normaliseer(query)) return null;
  return <span className="zoek-nav" role="group" aria-label="Navigeren door zoekresultaten">
    <button type="button" className="zoek-wis-filters" aria-disabled={huidig === null || huidig <= 0} onClick={() => spring(-1)}>Vorig resultaat</button>
    <button type="button" className="zoek-wis-filters" aria-disabled={huidig !== null && huidig >= aantal - 1} onClick={() => spring(1)}>Volgend resultaat</button>
    <span className="zoek-scope" aria-live="polite">{navMelding}</span>
  </span>;
}

export default function ZoekExtra({ query, aantal, reset, tijdvenster }: { query: string; aantal: number; reset: string; tijdvenster?: ComponentProps<typeof ZoekTijdVeld> }) {
  return <><ResultaatNav query={query} aantal={aantal} reset={reset} />{tijdvenster && <ZoekTijdVeld {...tijdvenster} />}</>;
}
