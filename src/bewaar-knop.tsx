import { useState, useSyncExternalStore } from "react";
import { toonMelding } from "./melding";
import { Icon } from "./icons";
import type { Item } from "./types";
import { BEWAARD_SLEUTEL, bewaarId, leesBewaard, wisselBewaard, type BewaardBericht } from "./bewaard";

function lees() {
  try { return leesBewaard(window.localStorage); } catch { return []; }
}
const leeg: BewaardBericht[] = [];
let geheugen: BewaardBericht[] | undefined;
const luisteraars = new Set<() => void>();
const snapshot = () => geheugen ??= lees();
const meld = () => luisteraars.forEach((f) => f());
const sync = (e: StorageEvent) => {
  if (e.key !== BEWAARD_SLEUTEL && e.key !== null) return;
  geheugen = lees();
  meld();
};
// Eén browserluisteraar voor alle kaarten; de laatste kaart ruimt hem op.
function volg(f: () => void) {
  luisteraars.add(f);
  if (luisteraars.size === 1) window.addEventListener("storage", sync);
  return () => {
    luisteraars.delete(f);
    if (!luisteraars.size) window.removeEventListener("storage", sync);
  };
}
export function useBewaard() {
  const lijst = useSyncExternalStore(volg, snapshot, () => leeg);
  const wissel = (item: Item, dag: string) => {
    geheugen = wisselBewaard(snapshot(), item, dag);
    try { window.localStorage.setItem(BEWAARD_SLEUTEL, JSON.stringify(geheugen)); } catch { /* In deze sessie blijft de keuze in het geheugen. */ }
    meld();
  };
  return { lijst, wissel };
}

export function BewaarKnop({ item, dag }: { item: Item; dag: string }) {
  const { lijst, wissel } = useBewaard();
  const [pop, setPop] = useState(false);
  const aan = lijst.some((b) => bewaarId(b.item) === bewaarId(item));
  // De pop speelt alleen na een klik, niet bij elke al bewaarde kaart die in beeld komt.
  const klik = () => { wissel(item, dag); setPop(!aan); toonMelding(aan ? "Verwijderd uit bewaard" : "Bewaard voor later"); };
  return <button type="button" className={`bewaar${pop ? " pop" : ""}`} aria-pressed={aan} aria-label={`${aan ? "Verwijder bewaard bericht" : "Bewaar bericht"}: ${item.kop}`} onClick={klik} onAnimationEnd={() => setPop(false)}><Icon name="bookmark" /></button>;
}
