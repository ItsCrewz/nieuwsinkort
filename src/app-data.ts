import { useCallback, useEffect, useRef, useState } from "react";
import { bewaarOffline, leesOffline } from "./offline-data";
import type { Data } from "./types";
import { soortVan } from "./videosoort";
import { sorteerOpGroep } from "./filmgroep";
import { zaaiSamenvattingen } from "./samenvattingcache";
import { schoon } from "./schoon";
import { valideer } from "./valideer";
import { herindeel } from "./regio";
import { dataVerouderd, isTerugval, laadData, neemVroegeData } from "./vroeg";
import { bewaakGrens, heeftGisteren, kiesNieuweData, verwijderGisteren } from "./vandaag";

export let afgewezenBerichten = 0;
// Minimale tijd tussen twee verversingen door terugkeren naar het tabblad (H3, #2712); de 15-minutentimer en de knop "Opnieuw" blijven los daarvan werken.
export const VIS_COOLDOWN_MS = 3 * 60e3;
// ---------------------------------------------------------------- data + thema
export function useData() {
  const volgnummer = useRef(0);
  const generatie = useRef<string | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [offlineTijd, setOfflineTijd] = useState<number | null>(null);
  const heeftData = useRef(false);
  const laatsteLoad = useRef(0);
  const load = useCallback(async () => {
    const aanvraag = ++volgnummer.current;
    laatsteLoad.current = Date.now();
    try {
      let antwoord: unknown;
      let offline: number | null = null;
      try {
        antwoord = await laadData(neemVroegeData());
        // C2 (#2712): een verouderde terugval (statische data van weken geleden) is geen "gelukt". Liever recentere offline data; anders de
        // oude data tonen mét waarschuwing; met al zichtbare data blijft die staan.
        if (isTerugval(antwoord) && dataVerouderd(antwoord)) {
          if (heeftData.current) throw new Error("Verouderde data");
          const bewaard = leesOffline();
          const g = (d: unknown) => Date.parse((d as { gegenereerd?: string } | null)?.gegenereerd || "");
          if (bewaard && !(g(bewaard.data) <= g(antwoord))) { antwoord = bewaard.data; offline = bewaard.tijd; }
          else offline = Number.isFinite(g(antwoord)) ? g(antwoord) : Date.now();
        }
      } catch (fout) {
        const bewaard = !heeftData.current && leesOffline();
        if (!bewaard) throw fout;
        antwoord = bewaard.data;
        offline = bewaard.tijd;
      }
      if (aanvraag !== volgnummer.current) return;
      const gevalideerd = valideer(antwoord);
      if (offline === null) bewaarOffline(antwoord);
      afgewezenBerichten = gevalideerd.afgewezen;
      const d = schoon(gevalideerd.data as Data); // ook hier ontdubbelen: statische data zonder Pages Function
      d.items ??= [];
      d.items = d.items.map(herindeel); // ook statische/oude data: buitenland uit "nl" halen
      d.filmpjes ??= [];
      zaaiSamenvattingen(d.samenvattingen);
      d.dumpert ??= [];
      d.filmpjes = sorteerOpGroep(d.filmpjes.map((v) => ({ ...v, soort: soortVan(v) }))); // Shorts of Journaals; op onderwerpgroep (#459): Sport onderaan, ook voor de volgorde van doorlopend kijken
      const nieuw = !!generatie.current && Date.parse(d.gegenereerd || "") > Date.parse(generatie.current);
      if (!generatie.current || nieuw) generatie.current = d.gegenereerd;
      setData((prev) => kiesNieuweData(prev, verwijderGisteren(d, Date.now())));
      heeftData.current = true;
      setOfflineTijd(offline);
      setError(offline !== null);
      return nieuw;
    } catch {
      if (aanvraag === volgnummer.current) setError(true);
    }
  }, []);
  useEffect(() => {
    load();
    // ververs als je terugkomt op het tabblad, en elk kwartier
    const onVis = () => { if (document.visibilityState === "visible" && Date.now() - laatsteLoad.current >= VIS_COOLDOWN_MS) void load(); };
    document.addEventListener("visibilitychange", onVis);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 15 * 60 * 1000);
    return () => {
      volgnummer.current++;
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(t);
    };
  }, [load]);
  // Gisteren-video's weg rond de eerstvolgende 10:00 (één timer, geen controle per seconde); een nieuwe `data` herplant, zonder gisteren-items stopt het (#1125)
  const metGisteren = heeftGisteren(data);
  useEffect(() => (metGisteren ? bewaakGrens(() => setData((d) => d && verwijderGisteren(d, Date.now()))) : undefined), [metGisteren, data]);
  return { data, error, offlineTijd, reload: load };
}

