import { useCallback, useEffect, useRef, useState } from "react";
import type { ZoekTijd } from "./zoek-tijdvenster";
import { leesZoekterm, schrijfZoekterm, type Zoekmodus } from "./zoek";

export function useAppZoeken() {
  const [zoekTijd, setZoekTijd] = useState<ZoekTijd>({});
  const [zoekBron, setZoekBron] = useState("");
  const zoekBronNaam = useRef("");
  const [zoekBronGewist, setZoekBronGewist] = useState("");
  const [zoekmodus, setZoekmodus] = useState<Zoekmodus>("alle");
  const [zoekterm, setZoekterm] = useState(() => leesZoekterm(window.location.search));
  const [alleenKoppen, setAlleenKoppen] = useState(false);
  const [heleWoorden, setHeleWoorden] = useState(false);
  // Alleen zelfgekozen beperkingen (#1629): leeg = alle rubrieken en alle dagen.
  const [zoekRubriek, setZoekRubriek] = useState("");
  const [zoekPeriode, setZoekPeriode] = useState("");
  const zoekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schrijfZoekUrl = useCallback((term: string) => {
    clearTimeout(zoekTimer.current);
    history.replaceState(history.state, "", schrijfZoekterm(window.location.href, term));
  }, []);
  const wijzigZoekterm = useCallback((term: string) => {
    setZoekterm(term);
    clearTimeout(zoekTimer.current);
    if (!term) schrijfZoekUrl(term);
    else zoekTimer.current = setTimeout(() => schrijfZoekUrl(term), 300);
  }, [schrijfZoekUrl]);
  useEffect(() => {
    const herstel = () => { clearTimeout(zoekTimer.current); setZoekterm(leesZoekterm(window.location.search)); };
    window.addEventListener("popstate", herstel);
    return () => { clearTimeout(zoekTimer.current); window.removeEventListener("popstate", herstel); };
  }, []);
  const zoekInvoer = useRef<HTMLInputElement>(null);
  return { zoekTijd, setZoekTijd, zoekBron, setZoekBron, zoekBronNaam, zoekBronGewist, setZoekBronGewist, zoekmodus, setZoekmodus, zoekterm, alleenKoppen, setAlleenKoppen, heleWoorden, setHeleWoorden, zoekRubriek, setZoekRubriek, zoekPeriode, setZoekPeriode, wijzigZoekterm, schrijfZoekUrl, zoekInvoer };
}
