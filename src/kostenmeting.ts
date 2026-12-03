/** Verbruik uit één UTC-dagteller ten opzichte van een apart geteld aantal berichten. */
export function meetKosten(data: unknown, berichten: number) {
  if (!Number.isSafeInteger(berichten) || berichten <= 0) throw new RangeError("Ongeldig aantal berichten");
  const meta = (data as { meta?: { budgetDag?: unknown; dag?: { neuronen?: unknown; calls?: unknown; geschat?: unknown } } } | null)?.meta;
  const dag = meta?.dag;
  const { neuronen, calls, geschat } = dag ?? {};
  const datum = typeof meta?.budgetDag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(meta.budgetDag) ? new Date(`${meta.budgetDag}T00:00:00.000Z`) : null;
  if (!datum || !Number.isFinite(datum.getTime()) || datum.toISOString().slice(0, 10) !== meta?.budgetDag ||
      typeof neuronen !== "number" || !Number.isFinite(neuronen) || neuronen < 0 ||
      typeof calls !== "number" || !Number.isSafeInteger(calls) || calls < 0 ||
      typeof geschat !== "number" || !Number.isSafeInteger(geschat) || geschat < 0 || geschat > calls) {
    throw new TypeError("Ongeldige dagteller");
  }
  const neuronenPerDuizend = neuronen / berichten * 1000;
  const callsPerDuizend = calls / berichten * 1000;
  if (!Number.isFinite(neuronenPerDuizend) || !Number.isFinite(callsPerDuizend)) throw new RangeError("Ongeldig meetresultaat");
  return { budgetDag: meta!.budgetDag, berichten, neuronen, calls, geschat, neuronenPerDuizend, callsPerDuizend };
}
