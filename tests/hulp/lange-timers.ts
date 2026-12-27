// Importeer bovenaan een test: timers van 5 s of langer (zoals de 8 s-deadline van de beeldproxy) houden het proces
// niet meer open. De test wacht dan niet op een timer die hij zelf niet afwacht; kortere timers en de logica blijven echt.
const echt = globalThis.setTimeout;
globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
  const timer = echt(fn, ms, ...rest);
  if ((ms ?? 0) >= 5000) (timer as unknown as { unref?: () => void }).unref?.();
  return timer;
}) as typeof setTimeout;
