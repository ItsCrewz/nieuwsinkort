// ------------------------------------------------------------- voorrang voor het actieve filmpje
// Voorladen begint pas als het filmpje dat je nu kijkt genoeg buffer heeft (of na 1,5 s), zodat de buren
// de bandbreedte niet afsnoepen bij een koude start. Daarna: eerst +1, even later +2 en -1.
let activeReady = false;
let readyTimer = 0;
const waiters = new Set<() => void>();
export function signalReady() {
  if (activeReady) return;
  activeReady = true;
  window.clearTimeout(readyTimer);
  const ws = [...waiters];
  waiters.clear();
  ws.forEach((f) => f());
}
export function resetReady() {
  activeReady = false;
  window.clearTimeout(readyTimer);
  readyTimer = window.setTimeout(signalReady, 1500);
}
export function whenReady(fn: () => void, delay = 0) {
  let t = 0;
  const run = () => {
    t = window.setTimeout(fn, delay);
  };
  if (activeReady) run();
  else waiters.add(run);
  return () => {
    waiters.delete(run);
    window.clearTimeout(t);
  };
}
