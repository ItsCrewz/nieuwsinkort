// Houd optionele caches klein en geef het uurnieuws voorrang bij KV-schrijfproblemen.
export const begrensOg = (links: string[]) => [...new Set(links)].slice(0, 30);

export async function schrijfRun(kv: { put(key: string, value: string): Promise<unknown> }, uur: unknown, state: unknown, meer: unknown, alarm: () => Promise<void>) {
  const schrijf = async (key: string, value: unknown) => {
    try { await kv.put(key, JSON.stringify(value)); return true; }
    catch (e) { console.error(`KV-schrijffout ${key}`, e); return false; }
  };
  // H2 (#2712): `meer` eerst. `uur` en `data-vooraf` verwijzen naar sleutels daarin; mislukt die write, dan publiceren we niets nieuws
  // (de vorige uur/data-vooraf blijven staan en de volgende run probeert het opnieuw) i.p.v. verwijzingen naar ontbrekende tekst.
  const meerGelukt = await schrijf("meer", meer);
  const uurGelukt = meerGelukt && await schrijf("uur", uur);
  await schrijf("state", state);
  // Video-voorbereiding is optioneel: een planningsfout mag de afhandeling van de al gepubliceerde run niet afbreken.
  // Elke volgende run roept alarm() opnieuw aan, dus herstel gaat vanzelf.
  try { await alarm(); }
  catch (e) { console.error("Video-alarm plannen mislukt", e); }
  return uurGelukt; // false ook als `meer` mislukte: de aanroeper schrijft dan ook data-vooraf niet
}

/** Een gewenste `uur`-write die mislukte telt als een mislukte run (anders ziet bewaakteRun een geslaagde run). */
export const uurFout = (schrijfUur: boolean, uurGelukt: boolean) => schrijfUur && !uurGelukt ? new Error("KV-schrijffout uur") : null;
