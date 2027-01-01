import { useCallback, useEffect, useRef, useState } from "react";
import type { ZoekTijd } from "./zoek-tijdvenster";
import { isBerichtPad } from "./berichtnavigatie";
import { leesZoekterm, schrijfZoekterm, type Zoekmodus } from "./zoek";

export type Zoekfilters = {
  zoekTijd: ZoekTijd;
  zoekBron: string;
  zoekmodus: Zoekmodus;
  alleenKoppen: boolean;
  heleWoorden: boolean;
  zoekRubriek: string;
  zoekPeriode: string;
};
const standaard: Zoekfilters = {
  zoekTijd: {}, zoekBron: "", zoekmodus: "alle", alleenKoppen: false,
  heleWoorden: false, zoekRubriek: "", zoekPeriode: "",
};
const onderbreektZoeken = (hash: string) => hash === "#/bewaard" || hash.startsWith("#/bericht/");

export function useAppZoeken() {
  const [filters, setFilters] = useState(standaard);
  const wijzigFilter = useCallback(<K extends keyof Zoekfilters>(sleutel: K, waarde: Zoekfilters[K]) =>
    setFilters((vorige) => ({ ...vorige, [sleutel]: waarde })), []);
  const zoekBronNaam = useRef("");
  const [zoekBronGewist, setZoekBronGewist] = useState("");
  const [zoekterm, setZoekterm] = useState(() => leesZoekterm(window.location.search));
  const [zoekbalkSleutel, setZoekbalkSleutel] = useState(0);
  // Het tijdvenster bevat een functie. Bewaar de filters in het geheugen en zet alleen de index in de geschiedenis.
  const zoekgeschiedenis = useRef<Zoekfilters[]>([]);
  const zoekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schrijfZoekUrl = useCallback((term: string) => {
    clearTimeout(zoekTimer.current);
    window.history.replaceState(window.history.state, "", schrijfZoekterm(window.location.href, term));
  }, []);
  const wijzigZoekterm = useCallback((term: string) => {
    setZoekterm(term);
    clearTimeout(zoekTimer.current);
    if (!term) schrijfZoekUrl(term);
    else zoekTimer.current = setTimeout(() => schrijfZoekUrl(term), 300);
  }, [schrijfZoekUrl]);
  const bewaarZoekopdracht = useCallback(() => {
    schrijfZoekUrl(zoekterm);
    const zoekfilters = zoekgeschiedenis.current.push(filters) - 1;
    window.history.replaceState({ ...window.history.state, zoekfilters }, "");
    return zoekfilters;
  }, [filters, schrijfZoekUrl, zoekterm]);
  // De filters die bij terugkeer naar die geschiedenisregel terugkomen; na herladen zijn ze weg.
  const opgeslagenZoek = useCallback((index: number): Zoekfilters | undefined => zoekgeschiedenis.current[index], []);
  const volgZoekroute = useCallback((vorigeHash: string, vorigeBerichtpad = false) => {
    const terug = opgeslagenZoek(window.history.state?.zoekfilters);
    if (terug) setFilters(terug);
    else if ((onderbreektZoeken(vorigeHash) || vorigeBerichtpad) && !onderbreektZoeken(window.location.hash) && !isBerichtPad()) {
      wijzigZoekterm("");
      setFilters(standaard);
      setZoekBronGewist("");
      setZoekbalkSleutel((sleutel) => sleutel + 1);
    }
  }, [opgeslagenZoek, wijzigZoekterm]);
  useEffect(() => {
    const herstel = () => { clearTimeout(zoekTimer.current); setZoekterm(leesZoekterm(window.location.search)); };
    window.addEventListener("popstate", herstel);
    return () => {
      clearTimeout(zoekTimer.current);
      window.removeEventListener("popstate", herstel);
    };
  }, []);
  const zoekInvoer = useRef<HTMLInputElement>(null);
  return { ...filters, wijzigFilter, zoekBronNaam, zoekBronGewist, setZoekBronGewist, zoekterm, wijzigZoekterm, bewaarZoekopdracht, opgeslagenZoek, volgZoekroute, zoekInvoer, zoekbalkSleutel };
}
