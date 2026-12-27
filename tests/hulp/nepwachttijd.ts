// Vervangt setTimeout voor exact de opgegeven wachttijden (bijv. de vaste retry-backoff van 1500 ms) door een
// directe uitvoering en onthoudt welke wachttijden gevraagd zijn, zodat een test die kan nakijken. Andere timers
// (time-outs, deadlines) blijven echt. De retry zelf wordt dus gewoon uitgevoerd, alleen de pauze kost geen tijd.
export function nepWachttijd(...exact: number[]) {
  const echt = globalThis.setTimeout;
  const gevraagd: number[] = [];
  globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
    if (ms !== undefined && exact.includes(ms)) { gevraagd.push(ms); return echt(fn, 0, ...rest); }
    return echt(fn, ms, ...rest);
  }) as typeof setTimeout;
  return { gevraagd, herstel: () => { globalThis.setTimeout = echt; } };
}
