import { useEffect, useMemo, useRef } from "react";
import type { Data } from "./types";
import { buildSources, migreerBronKeuzes, useCatalog, useFiltered, useSourceFilter } from "./sources";

export function useAppBronnen(raw: Data | null) {
  const { cat: catalog, status: catalogStatus, opnieuw: catalogOpnieuw } = useCatalog();
  const { off, setMany, reset } = useSourceFilter();
  const { groups, index } = useMemo(() => buildSources(catalog, raw), [catalog, raw]);
  const filtered = useFiltered(raw, index, off);
  // Na herstel van de bronnenlijst: keuzes uit de storing (naamsleutels) naar de catalogussleutels vertalen, één keer per catalogus.
  const gemigreerd = useRef<unknown>(null);
  useEffect(() => {
    if (catalogStatus !== "klaar" || !catalog || !raw || gemigreerd.current === catalog) return;
    gemigreerd.current = catalog;
    const { uit, weg } = migreerBronKeuzes(off, raw, catalog);
    if (weg.length) { setMany(weg, true); if (uit.length) setMany(uit, false); }
  }, [catalogStatus, catalog, raw, off, setMany]);
  const data = filtered?.data ?? null;
  return { catalogStatus, catalogOpnieuw, off, setMany, reset, groups, index, filtered, data };
}
