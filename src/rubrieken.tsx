// Rubriekenpagina (#2612 fase 5): Mijn rubrieken (eigen volgorde), Alle rubrieken (ontdekken, gegroepeerd) en Favorieten.
// Eigen lazy chunk; de stijlen staan in uitgesteld.css; redactie.tsx wacht erop via laadStijlen (met noodstijl bij een laadfout).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Data, View } from "./types";
import { CATS, tabToets } from "./tabs";
import { viewHash } from "./route";
import { Icon } from "./icons";
import { leesGezien, leesRubriekPrefs, markeerGezien, rubriekVolgorde, schrijfRubriekPrefs, verplaatsBewaard, wissel, type RubriekPrefs } from "./rubriekprefs";
import { animeerRijen, meetRijen, sleepRubriek } from "./rubrieksleep";

// Lijniconen (24x24, stroke currentColor, naar Lucide); kleuren = ingetogen accent per rubriek, licht en donker.
const PADEN: Record<string, ReactNode> = {
  nl: <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" />,
  buitenland: <><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>,
  politiek: <path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z" />,
  voetbal: <><circle cx="12" cy="12" r="10" /><path d="m12 8 3.5 2.5-1.3 4.1H9.8l-1.3-4.1zM12 2v6M15.5 10.5 21 9M14.2 14.6l3.3 4.6M9.8 14.6l-3.3 4.6M8.5 10.5 3 9" /></>,
  f1: <path d="m12 14 4-4M3.34 19a10 10 0 1 1 17.32 0" />,
  auto: <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><path d="M9 17h6" /><circle cx="17" cy="17" r="2" /></>,
  sport: <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z" />,
  tech: <><rect x="4" y="4" width="16" height="16" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2" /></>,
  haarlem: <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>,
  showbizz: <path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" />,
  filmpjes: <><rect x="2" y="2" width="20" height="20" rx="2.18" /><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5" /></>,
};
// [licht, donker]
const KLEUR: Record<string, [string, string]> = {
  nl: ["#c2410c", "#fb923c"], buitenland: ["#0e7490", "#22d3ee"], politiek: ["#7c3aed", "#a78bfa"], voetbal: ["#15803d", "#4ade80"],
  f1: ["#b91c1c", "#f87171"], auto: ["#475569", "#94a3b8"], sport: ["#b45309", "#fbbf24"], tech: ["#1d4ed8", "#60a5fa"],
  haarlem: ["#be185d", "#f472b6"], showbizz: ["#a21caf", "#e879f9"], filmpjes: ["#0f766e", "#2dd4bf"],
};
const GROEPEN: { titel: string; ids: string[] }[] = [
  { titel: "Nieuws", ids: ["nl", "buitenland", "politiek", "haarlem"] },
  { titel: "Sport en auto", ids: ["voetbal", "f1", "sport", "auto"] },
  { titel: "Tech en cultuur", ids: ["tech", "showbizz"] },
  { titel: "Video", ids: ["filmpjes"] },
];

type Rub = { id: string; label: string; aantal: number; nieuw: number };
const Ster = ({ vol }: { vol: boolean }) => <svg className="ic" width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill={vol ? "currentColor" : "none"}><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1z" /></svg>;
const Pictogram = ({ id }: { id: string }) => <span className="rub-pict" aria-hidden="true" style={{ "--rc": KLEUR[id]?.[0], "--rcd": KLEUR[id]?.[1] } as React.CSSProperties}><svg viewBox="0 0 24 24" width="22" height="22">{PADEN[id]}</svg></span>;

const video = (id: string) => id === "filmpjes";
const eenheid = (r: Rub) => r.aantal === 0 ? (video(r.id) ? "Nu geen video's" : "Nog geen berichten") : `${r.aantal} ${video(r.id) ? (r.aantal === 1 ? "video" : "video's") : r.aantal === 1 ? "bericht" : "berichten"}`;
function Tekst({ r }: { r: Rub }) {
  return <span className="rub-tekst"><span className="rub-naam">{r.label}</span><span className="rub-aantal"><span className="tnum">{eenheid(r)}</span>{r.nieuw > 0 ? <span className="rub-nieuw tnum">{r.nieuw} nieuw</span> : null}</span></span>;
}

export default function Rubrieken({ data, view, onKies }: { data: Data; view: View; onKies: () => void }) {
  const [prefs, setPrefs] = useState<RubriekPrefs>(leesRubriekPrefs);
  const [gezien] = useState(() => leesGezien()); // stand bij openen: "nieuw" verdwijnt niet midden in het lezen
  const [tab, setTab] = useState<"mijn" | "alle" | "fav">("mijn");
  const [aanpassen, setAanpassen] = useState(false);
  const [melding, setMelding] = useState("");
  const mijnLijst = useRef<HTMLUListElement>(null);
  const stopSlepen = useRef<(() => void) | null>(null);
  const zet = (p: RubriekPrefs) => { setPrefs(p); schrijfRubriekPrefs(p); };

  const rubs = useMemo(() => {
    const tel = new Map<string, { n: number; nieuw: number }>();
    for (const i of data.items) { const t = tel.get(i.cat) ?? { n: 0, nieuw: 0 }; t.n++; if (gezien[i.cat] && (i.t ?? 0) > gezien[i.cat]) t.nieuw++; tel.set(i.cat, t); }
    const alle: Rub[] = [
      ...CATS.filter((c) => tel.has(c.id) || c.id === view).map((c) => ({ id: c.id as string, label: c.label, aantal: tel.get(c.id)?.n ?? 0, nieuw: tel.get(c.id)?.nieuw ?? 0 })),
      { id: "filmpjes", label: "Filmpjes", aantal: data.filmpjes.length, nieuw: 0 },
    ];
    return alle;
  }, [data, gezien, view]);
  const perId = new Map(rubs.map((r) => [r.id, r]));
  const volgorde = rubriekVolgorde(rubs.map((r) => r.id), prefs.volgorde);
  const favs = volgorde.filter((id) => prefs.fav.includes(id));
  const volgordeSleutel = volgorde.join(",");
  useEffect(() => { if (!aanpassen) setMelding(""); }, [aanpassen]);
  useLayoutEffect(() => () => stopSlepen.current?.(), [aanpassen, tab, volgordeSleutel, prefs]);

  const zetVolgorde = (id: string, d: number, posities?: ReturnType<typeof meetRijen>) => {
    const volgordeBewaard = verplaatsBewaard(prefs.volgorde, volgorde, id, d);
    if (volgordeBewaard === prefs.volgorde) return false;
    const lijst = mijnLijst.current;
    const voor = posities ?? (lijst ? meetRijen(lijst) : undefined);
    flushSync(() => {
      zet({ ...prefs, volgorde: volgordeBewaard });
      setMelding(`${perId.get(id)?.label} staat nu op plaats ${volgorde.indexOf(id) + d + 1} van ${volgorde.length}`);
    });
    if (lijst) animeerRijen(lijst, voor);
    return true;
  };

  const beweeg = (id: string, d: -1 | 1) => {
    if (stopSlepen.current || !zetVolgorde(id, d)) return;
    requestAnimationFrame(() => {
      // Alleen de focus herstellen als die nog in deze rij (of nergens) staat: een gebruiker die al verder is gegaan, wordt niet teruggezet.
      const nu = document.activeElement, rij = document.querySelector(`[data-rub="${id}"]`);
      if (nu && nu !== document.body && !rij?.contains(nu)) return;
      rij?.querySelector<HTMLElement>(`.rub-${d < 0 ? "omhoog" : "omlaag"}:not(:disabled), .rub-ster`)?.focus();
    });
  };
  const ster = (id: string) => zet({ ...prefs, fav: wissel(prefs.fav, id) });

  const link = (r: Rub, kaart = false) => {
    const hash = viewHash(r.id as View);
    const href = video(r.id) ? `/${hash}` : hash.slice(1);
    return <a className="rub-link" href={href} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      markeerGezien(r.id);
      onKies();
      window.location.hash = hash;
    }} aria-label={`${r.label}, ${eenheid(r)}${r.nieuw ? `, ${r.nieuw} nieuw` : ""}`}>
      <Pictogram id={r.id} /><Tekst r={r} />{kaart ? null : <Icon name="next" className="rub-pijl" />}
    </a>;
  };
  const sterKnop = (r: Rub) => { const aan = prefs.fav.includes(r.id); return <button type="button" className="rub-ster" aria-pressed={aan} aria-label={`${r.label} als favoriet`} onClick={() => ster(r.id)}><Ster vol={aan} /></button>; };

  const rij = (id: string, n: number, lijst: string[]) => { const r = perId.get(id); if (!r) return null; return <li className="rub-rij" key={id} data-rub={id} onKeyDown={(e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); beweeg(id, e.key === "ArrowUp" ? -1 : 1); } }}>
    {link(r)}
    {aanpassen && tab === "mijn" ? <span className="rub-volgorde">
      <span className="rub-greep" aria-hidden="true" onPointerDown={(e) => {
        const element = mijnLijst.current;
        if (!element || lijst.length < 2 || !e.isPrimary || e.button !== 0 || stopSlepen.current) return;
        e.preventDefault();
        stopSlepen.current = sleepRubriek(e.currentTarget, element, n, e.nativeEvent, (naar, posities) => {
          stopSlepen.current = null;
          if (naar === undefined || naar === n) return;
          const focus = document.activeElement;
          zetVolgorde(id, naar - n, posities);
          if (!(focus instanceof HTMLElement) || !element.contains(focus)) return;
          const huidig = document.activeElement;
          if (huidig !== document.body && huidig !== focus) return;
          const doel = focus.matches(":disabled")
            ? focus.closest(".rub-rij")?.querySelector<HTMLButtonElement>(".rub-volgorde button:enabled")
            : focus;
          if (doel !== huidig) doel?.focus({ preventScroll: true });
        });
      }}><svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
        <circle cx="7" cy="5" r="1.5" /><circle cx="13" cy="5" r="1.5" />
        <circle cx="7" cy="10" r="1.5" /><circle cx="13" cy="10" r="1.5" />
        <circle cx="7" cy="15" r="1.5" /><circle cx="13" cy="15" r="1.5" />
      </svg></span>
      <button type="button" className="rub-omhoog" disabled={n === 0} aria-label={`${r.label} omhoog verplaatsen`} onClick={() => beweeg(id, -1)}><Icon name="chevup" /></button><button type="button" className="rub-omlaag" disabled={n === lijst.length - 1} aria-label={`${r.label} omlaag verplaatsen`} onClick={() => beweeg(id, 1)}><Icon name="chevdown" /></button>
    </span> : null}
    {sterKnop(r)}
  </li>; };

  const tabs: [typeof tab, string][] = [["mijn", "Mijn rubrieken"], ["alle", "Alle rubrieken"], ["fav", "Favorieten"]];
  return <div className={`rub-pagina${aanpassen && tab === "mijn" ? " bewerk" : ""}`}>
    <p className="rub-intro">Zet favorieten vast en bepaal zelf de volgorde. De aantallen komen uit het nieuws van vandaag.</p>
    <div className="rub-seg" role="tablist" aria-label="Rubrieken indelen">
      {tabs.map(([k, l]) => <button key={k} type="button" role="tab" id={`rub-tab-${k}`} aria-selected={tab === k} aria-controls="rub-paneel" tabIndex={tab === k ? 0 : -1} onKeyDown={tabToets} onClick={() => setTab(k)}>{l}{k === "fav" && favs.length ? <span className="rub-teller tnum">{favs.length}</span> : null}</button>)}
    </div>
    <div id="rub-paneel" role="tabpanel" aria-labelledby={`rub-tab-${tab}`}>
      {tab === "mijn" ? <>
        <div className="rub-kop"><h2>Jouw volgorde</h2><button type="button" className="textbtn" aria-pressed={aanpassen} onClick={() => setAanpassen(!aanpassen)}>{aanpassen ? "Klaar" : "Volgorde aanpassen"}</button></div>
        <ul className="rub-lijst" ref={mijnLijst}>{volgorde.map((id, n) => rij(id, n, volgorde))}</ul>
        {aanpassen ? <p className="rub-hint">Gebruik de pijlen of Alt + pijl omhoog of omlaag. Je volgorde blijft op dit apparaat bewaard.</p> : null}
        <p className="sr-only" role="status" aria-live="polite">{melding}</p>
      </> : null}
      {tab === "alle" ? GROEPEN.map((g) => { const ids = g.ids.filter((id) => perId.has(id)); return ids.length ? <section key={g.titel} className="rub-groep" aria-label={g.titel}><h2>{g.titel}</h2><ul className="rub-raster">{ids.map((id) => <li className="rub-kaart" key={id} data-rub={id}>{link(perId.get(id)!, true)}{sterKnop(perId.get(id)!)}</li>)}</ul></section> : null; }) : null}
      {tab === "fav" ? (favs.length ? <ul className="rub-lijst">{favs.map((id, n) => rij(id, n, favs))}</ul> : <div className="rub-leeg"><Ster vol={false} /><p><strong>Nog geen favorieten</strong></p><p>Tik op de ster bij een rubriek om hem hier vast te zetten. Je favorieten staan dan altijd binnen één tik bereikbaar.</p><button type="button" className="textbtn" onClick={() => setTab("alle")}>Bekijk alle rubrieken</button></div>) : null}
    </div>
  </div>;
}
