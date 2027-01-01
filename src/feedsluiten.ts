// Sluiten van de videofeed (#648): onClose precies één keer, ook bij dubbel tikken, herhaald Escape, timer + animationend.
// Pure logica (zonder React/DOM) zodat tests de timers en de twee sluitroutes (intern geopend of directe link) kunnen aansturen.
export type Sluiter = { sluit: (naNavigatie?: () => void) => void; rondAf: () => void; opruimen: () => void; ontkoppel: () => void };
export type SluitVideoBijTerug = (klaar: () => void) => () => void;
type Opties = {
  rustig: () => boolean;
  onClose: () => void;
  start: () => void | false | Promise<unknown>; // false zonder animatie, een belofte bij een miniatuurreis
  zet?: (f: () => void, ms: number) => number;
  wis?: (id: number) => void;
  ms?: number;
};

export function maakSluiter(o: Opties): Sluiter {
  const zet = o.zet ?? ((f, ms) => window.setTimeout(f, ms));
  const wis = o.wis ?? ((id) => window.clearTimeout(id));
  let timer: number | null = null;
  let animatie: Promise<unknown> | undefined;
  let klaar = false;
  let naTerug: (() => void) | undefined;
  const opruimen = () => {
    if (timer !== null) { wis(timer); timer = null; }
    animatie = undefined;
    naTerug = undefined;
  };
  const rondAf = () => {
    if (klaar) return;
    klaar = true;
    const vervolg = naTerug ?? o.onClose;
    opruimen();
    vervolg();
  };
  const sluit = (naNavigatie?: () => void) => {
    if (klaar) { naNavigatie?.(); return; }
    // Browserterug heeft de geschiedenis al gewijzigd, ook tijdens een lopende sluitanimatie.
    if (naNavigatie) naTerug = naNavigatie;
    if (timer !== null || animatie) return;
    if (o.rustig()) return rondAf();
    const gestart = o.start();
    if (gestart === false) return rondAf();
    if (gestart) {
      animatie = gestart;
      const einde = () => { if (animatie === gestart) rondAf(); };
      void gestart.then(einde, einde);
    } else timer = zet(rondAf, o.ms ?? 220);
  };
  const ontkoppel = () => {
    const vervolg = naTerug;
    opruimen();
    // Een spelerwissel kapt de animatie af. Werk de route bij buiten de React-cleanup.
    if (vervolg) queueMicrotask(vervolg);
  };
  return { sluit, rondAf, opruimen, ontkoppel };
}

type Venster = { location: { pathname: string; search: string; replace(u: string): void }; history: { back(): void } };

// Sluiten van een intern geopende feed (history.back) of een directe videolink (replace naar het overzicht); één navigatie per open.
export function maakFeedNavigatie(w: Venster) {
  let intern = false;
  return {
    geopend: (vanuitOverzicht: boolean) => { intern = vanuitOverzicht; },
    sluit: (cat: "filmpjes") => {
      if (intern) { intern = false; w.history.back(); }
      else w.location.replace(`${w.location.pathname}${w.location.search}#/${cat}`);
    },
  };
}
