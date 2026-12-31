import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type MouseEventHandler } from "react";
import { createPortal } from "react-dom";
import { toonMelding } from "./melding";
import { Icon } from "./icons";
import type { Data, Item, Meer } from "./types";
import { BEWAARD_SLEUTEL, bewaarId, bewaardSleutel, leesBewaard, onleesbareBewaarde, schoonUitgebreid, werkBewaardBij, wisselBewaard, toonBewaard, type BewaardBericht } from "./bewaard";
import { prefetchMeer } from "./meer";
import { corrigeerMeer } from "./correcties";
import { tijdstip } from "./filters";
import { amsTijdstip } from "./tijd";

function lees() {
  try { return leesBewaard(window.localStorage); } catch { return []; }
}
const leeg: BewaardBericht[] = [];
let geheugen: BewaardBericht[] | undefined;
let nietOpgeslagen = false;
let achtergrondGemeld = false;
const luisteraars = new Set<() => void>();
const snapshot = () => geheugen ??= lees();
const meld = () => luisteraars.forEach((f) => f());
const sync = (e: StorageEvent) => {
  if (e.key !== BEWAARD_SLEUTEL && e.key !== null) return;
  geheugen = lees();
  nietOpgeslagen = false;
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

function actueel(): BewaardBericht[] {
  if (nietOpgeslagen) return snapshot();
  try {
    const opslag = window.localStorage;
    const ruw = opslag.getItem(BEWAARD_SLEUTEL);
    if (ruw !== laatsteRuw) {
      if (laatsteRuw !== undefined || geheugen === undefined) geheugen = leesBewaard(opslag);
      else {
        const vers = leesBewaard(opslag);
        if (JSON.stringify(vers) !== JSON.stringify(geheugen)) geheugen = vers;
      }
      laatsteRuw = ruw;
    }
  } catch { /* De schrijfpoging meldt de fout. */ }
  return snapshot();
}
let laatsteRuw: string | null | undefined;

function schrijf(lijst: BewaardBericht[]): boolean {
  try {
    const overig = onleesbareBewaarde(window.localStorage.getItem(BEWAARD_SLEUTEL));
    const tekst = JSON.stringify(overig.length ? [...lijst, ...overig] : lijst);
    window.localStorage.setItem(BEWAARD_SLEUTEL, tekst);
    laatsteRuw = tekst;
    nietOpgeslagen = false;
    achtergrondGemeld = false;
    return true;
  } catch {
    return false;
  }
}

export const OPSLAGFOUT = "Opslaan is niet gelukt. De opslag van deze browser is vol of geblokkeerd (bijvoorbeeld in een privévenster). Verwijder een bewaard bericht of sta websitegegevens toe en probeer het opnieuw.";

function achtergrond(lijst: BewaardBericht[]) {
  geheugen = lijst;
  if (!schrijf(lijst)) {
    nietOpgeslagen = true;
    if (!achtergrondGemeld) {
      achtergrondGemeld = true;
      toonMelding("Je bewaarde berichten konden niet in deze browser worden bijgewerkt. De opslag is vol of geblokkeerd.", 8000);
    }
  }
  meld();
}

const lopend = new Set<string>();
export function bewaarUitgebreid(item: Item, meer: Meer | null) {
  const m = schoonUitgebreid(meer);
  if (!m) return;
  const lijst = actueel();
  const id = bewaarId(item);
  let veranderd = false;
  const uit = lijst.map((b) => {
    if (bewaardSleutel(b) !== id || b.status === "ingetrokken" || b.ontbreekt || b.item.meer !== item.meer) return b;
    // Een laat antwoord voor een eerdere versie mag een correctie niet overschrijven.
    if (b.item.kop !== item.kop || b.item.ai !== item.ai || b.item.samenvatting !== item.samenvatting) return b;
    const gecorrigeerd = corrigeerMeer(b.item, m);
    if (JSON.stringify(b.uitgebreid) === JSON.stringify(gecorrigeerd)) return b;
    veranderd = true;
    return { ...b, uitgebreid: gecorrigeerd };
  });
  if (veranderd) achtergrond(uit);
}

function haalUitgebreid(b: BewaardBericht) {
  if (!b.item.meer || b.uitgebreid || b.ontbreekt || b.status === "ingetrokken") return;
  const k = `${bewaardSleutel(b)}|${b.item.meer}|${b.item.kop}|${b.item.ai}`;
  if (lopend.has(k)) return;
  lopend.add(k);
  void prefetchMeer(b.item).then((m) => bewaarUitgebreid(b.item, m)).catch(() => {}).finally(() => lopend.delete(k));
}

export function synchroniseerBewaard(data: Data | null, live: boolean) {
  const lijst = actueel();
  if (!lijst.length) return;
  const nieuw = werkBewaardBij(lijst, data, live);
  let opslagAnders = false;
  try {
    const ruw = window.localStorage.getItem(BEWAARD_SLEUTEL);
    const overig = onleesbareBewaarde(ruw);
    opslagAnders = ruw !== null && ruw !== JSON.stringify(overig.length ? [...nieuw, ...overig] : nieuw);
  } catch { /* Lezen meldt geen blokkade; schrijven wel. */ }
  if (nieuw !== lijst || opslagAnders) achtergrond(nieuw);
  if (live && data) {
    const ids = new Set(data.items.map(bewaarId));
    for (const b of nieuw) if (ids.has(bewaardSleutel(b))) haalUitgebreid(b);
  }
}

export function useBewaard() {
  const lijst = useSyncExternalStore(volg, snapshot, () => leeg);
  const wissel = (item: Item, dag: string): boolean => {
    const vorige = actueel();
    const nieuw = wisselBewaard(vorige, item, dag);
    if (!schrijf(nieuw)) {
      toonMelding(OPSLAGFOUT, 8000);
      return false;
    }
    geheugen = nieuw;
    meld();
    const toegevoegd = nieuw[0];
    if (toegevoegd && nieuw.some((b) => bewaardSleutel(b) === bewaarId(item)) && bewaardSleutel(toegevoegd) === bewaarId(item)) haalUitgebreid(toegevoegd);
    return true;
  };
  return { lijst, wissel };
}

export function BewaarKnop({ item, dag }: { item: Item; dag: string }) {
  const { lijst, wissel } = useBewaard();
  const [pop, setPop] = useState(false);
  const id = item.oudBewaardId || bewaarId(item);
  const aan = lijst.some((b) => bewaardSleutel(b) === id);
  // De pop speelt alleen na een klik, niet bij elke al bewaarde kaart die in beeld komt.
  const klik = () => {
    if (!wissel(item, dag)) { setPop(false); return; }
    setPop(!aan);
    toonMelding(aan ? "Verwijderd uit bewaard" : "Bewaard voor later");
  };
  return <button type="button" className={`bewaar${pop ? " pop" : ""}`} aria-pressed={aan} aria-label={`${aan ? "Verwijder bewaard bericht" : "Bewaar bericht"}: ${item.kop}`} onClick={klik} onAnimationEnd={() => setPop(false)}><Icon name="bookmark" /></button>;
}

export function KopBewaard({ data, live, onLijst, onOpen }: { data?: Data | null; live?: boolean; onLijst?: (items: Item[]) => void; onOpen?: MouseEventHandler<HTMLAnchorElement> }) {
  useEffect(() => { if (data) synchroniseerBewaard(data, !!live); }, [data, live]);
  const lijst = useSyncExternalStore(volg, snapshot, () => leeg);
  const [doel, setDoel] = useState<Element | null>(null);
  // Zoeken doorzoekt ook leesbare bewaarde berichten van eerdere dagen (#1629).
  useEffect(() => {
    onLijst?.(lijst.filter((b) => b.status !== "ingetrokken" && !b.ontbreekt).map((b) => {
      const { item } = toonBewaard(b);
      if (item.t) return item;
      const dag = Date.parse(`${b.dag}T12:00:00Z`);
      const einde = amsTijdstip(dag, 23, 59) ?? dag;
      return { ...item, t: tijdstip(item.tijd, einde) ?? dag };
    }));
  }, [lijst, onLijst]);
  const gebruikLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;
  gebruikLayout(() => {
    const ctrls = document.querySelector(".topbar .ctrls");
    if (!ctrls) return;
    const el = document.createElement("span");
    el.className = "kop-bewaard-plek";
    ctrls.insertBefore(el, ctrls.querySelector(".zoek-container"));
    setDoel(el);
    return () => el.remove();
  }, []);
  const n = lijst.length;
  const label = "Bewaard: " + n + (n === 1 ? " bewaard bericht" : " bewaarde berichten");
  const href = typeof window !== "undefined" && /^\/(?:over|contact)(?:\/|\.html)?$/.test(window.location.pathname) ? "/#/bewaard" : "#/bewaard";
  return doel ? createPortal(<a className="kop-bewaard" href={href} onClick={onOpen} aria-label={label} title={label}>
    <Icon name="bookmark" />
    {n > 0 && <span className="kop-bewaard-aantal tnum" aria-hidden="true">{n}</span>}
  </a>, doel) : null;
}
