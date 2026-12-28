import { BewaarKnop } from "./bewaar-knop";
import { Foutgrens } from "./foutgrens";
// Detailscherm van één bericht (#/bericht/...); lui geladen, het hoofdscherm toont alleen de lijst.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Bron, Item } from "./types";
import { BionicText, host } from "./ui";
import { createPortal, flushSync } from "react-dom";
import { Icon } from "./icons";
import { toonBekendmaking } from "./bekendmaking";
import { relevantePunten, verzamelUrl } from "./puntenrelevantie";
import { Beelden } from "./beelden";
import { veiligeUrl } from "./url";
import { bronnenTekst, detailInhoud, fotos } from "./leesverder";
import { uitgebreidOntdubbeld, filterMeer } from "./uitgebreid";
import { nieuwePunten, zelfdeRuweTekst } from "./dubbel";
import { stripBronvermelding } from "./bronvermelding";
import { CAT_LABEL } from "./tabs";
import { useMeer } from "./meer";
import { artikelUrl, deel } from "./delen";
import { useTerugvegen } from "./terugvegen";
import { useKopFocus } from "./kopfocus";
import { bronVolgnummers } from "./bronnaam";

function publicatieIso(t: number | undefined): string | undefined {
  if (typeof t !== "number" || !Number.isFinite(t) || Math.abs(t) > 8.64e15) return undefined;
  return new Date(t).toISOString();
}

function monoOf(site: string) {
  return site.replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || "•";
}
function SourceRow({ b, nr }: { b: Bron; nr?: string | null }) {
  const h = host(b.href);
  return (
    <li>
      <a className="srcrow" href={veiligeUrl(b.href)} target="_blank" rel="noopener noreferrer">
        {/* M2 (#2712): alleen een lokaal monogram; geen externe favicon-verzoeken (privacy, 404's, rate limits) vanuit de browser */}
        <span className="mono m" data-m={monoOf(b.site)} aria-hidden="true" />
        <span className="s-title">{b.site}</span>
        <span className="s-out">{h}</span>
        <Icon name="ext" className="sm" />
        {nr ? <span className="sr-only">, verwijzing {nr}</span> : null}
        <span className="sr-only"> (opent in nieuw tabblad)</span>
      </a>
    </li>
  );
}

// Bron (nieuwssite) nooit als verkoper of kanaal tonen (#488): de teksten van het bericht zonder "via <bron>"-vermeldingen.
function zonderBronvermelding(item: Item): Item {
  const sites = (item.bronnen ?? []).map((b) => b.site);
  const schoon = (t: string) => item.ruw && /^(?:null|undefined)$/i.test(t.trim()) ? "" : stripBronvermelding(t, sites);
  return { ...item, ai: schoon(item.ai || ""), samenvatting: schoon(item.samenvatting || ""), punten: item.bronnen?.some((b) => verzamelUrl(b.href)) ? relevantePunten((item.punten ?? []).map(schoon), item.kop, item.ai, item.samenvatting) : (item.punten ?? []).map(schoon) };
}

function MeerTekst({ item, bionic, meerBronnen }: { item: Item; bionic: boolean; meerBronnen?: Bron[] }) {
  const { meer: opgehaald, laden, fout, opnieuw } = useMeer(item);
  const meer = filterMeer(opgehaald, meerBronnen);
  if (laden) return <div className="d-meer-laden" aria-busy="true" aria-label="Meer tekst laden"><span /><span /><span /></div>;
  const sites = (item.bronnen ?? []).map((b) => b.site);
  const o = uitgebreidOntdubbeld(zonderBronvermelding(item), meer && { ...meer, uitleg: meer.uitleg?.map((p) => stripBronvermelding(p, sites)) });
  const uitleg = item.ruw ? o.uitgebreid.filter((p) => !zelfdeRuweTekst(p, item.kop)) : o.uitgebreid;
  const per = (meer?.perBron ?? []).filter((b) => b.punten?.length);
  // Zonder AI-uitleg: alleen een neutrale melding en de bronlinks; nooit letterlijke artikeltekst van de uitgever.
  const heeftUitleg = o.uitleg && uitleg.length > 0;
  const toegestaan = meerBronnen ? new Set(meerBronnen.map((b) => b.href)) : null;
  const uit = heeftUitleg ? [] : (item.bronnen ?? []).filter((b) => b.href && !verzamelUrl(b.href) && veiligeUrl(b.href) && (!toegestaan || toegestaan.has(b.href)));
  const uitNr = bronVolgnummers(uit);
  return (
    <>
      {fout ? (
        <p className="d-meer-fout" role="status">
          De extra uitleg kon niet worden geladen.{" "}
          <button type="button" onClick={opnieuw}>Opnieuw proberen</button>
        </p>
      ) : null}
      {uitleg.length ? (
        <section className="d-sec d-meer" aria-label="Uitgebreid">
          <h2 className="d-h">Uitgebreid</h2>
          <div className="d-body bn">
            {uitleg.map((p, n) => (
              <p key={n}>
                <BionicText text={p} on={bionic} />
              </p>
            ))}
          </div>
        </section>
      ) : null}
      {per.length ? (
        <section className="d-sec" aria-label="Wat elke bron meldt">
          <h2 className="d-h">Wat elke bron meldt</h2>
          <div className="perbron">
            {per.map((b, n) => (
              <div className="pb" key={b.site + n}>
                <a className="pb-site" href={veiligeUrl(b.href)} target="_blank" rel="noopener noreferrer">
                  {b.site}
                  <Icon name="ext" className="sm" />
                  <span className="sr-only"> (opent in nieuw tabblad)</span>
                </a>
                <ul className="bn">
                  {b.punten.map((p, k) => (
                    <li key={k}>
                      <BionicText text={p} on={bionic} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {uit.length ? <p className="d-meer-melding" role="status">Een uitgebreide uitleg is hier nog niet beschikbaar. Lees het hele artikel bij de uitgever.</p> : null}
      {uit.map((b, n) => (
        <div className="d-sec d-meer" key={b.href + n} role="group" aria-label={uitNr[n] ? `Bron: ${b.site}, verwijzing ${uitNr[n]}` : `Bron: ${b.site}`}>
          <a className="btn ghost d-more" href={veiligeUrl(b.href)} target="_blank" rel="noopener noreferrer">
            Lees het hele artikel bij {b.site}
            <Icon name="ext" />
            {uitNr[n] ? <span className="sr-only">, verwijzing {uitNr[n]}</span> : null}
            <span className="sr-only"> (opent in nieuw tabblad)</span>
          </a>
        </div>
      ))}
    </>
  );
}

export function DeelBlok({ item, url }: { item: Item; url: string }) {
  const [deelStatus, setDeelStatus] = useState("");
  const [deelTeller, setDeelTeller] = useState(0);
  const actie = useRef(0);
  const geselecteerd = useRef(false);
  const focusInvoer = useCallback((el: HTMLInputElement | null) => {
    // Eenmaal per verschijning; een herhaalde ref-aanroep steelt de focus niet terug
    if (!el) { geselecteerd.current = false; return; }
    if (geselecteerd.current) return;
    geselecteerd.current = true;
    el.focus(); el.select();
  }, []);
  useEffect(() => {
    return () => { actie.current++; };
  }, []);
  useEffect(() => {
    if (deelStatus !== "gekopieerd" && deelStatus !== "gedeeld") return;
    const t = setTimeout(() => setDeelStatus(""), deelStatus === "gekopieerd" ? 2000 : 3000);
    return () => clearTimeout(t);
  }, [deelStatus, deelTeller]);
  const melding = deelStatus === "gekopieerd" || deelStatus === "gedeeld" || deelStatus === "handmatig" ? `${deelStatus === "gekopieerd" ? "Link gekopieerd. " : deelStatus === "handmatig" ? "Kopieer handmatig met Ctrl+C of Command+C. " : ""}De link werkt tot 06.00 uur Nederlandse tijd op de dag na de nieuwsdag. Daarna opent de homepage.` : !url ? "Dit bericht heeft geen eigen link om te delen" : "";
  const laatsteMelding = useRef("");
  if (melding) laatsteMelding.current = melding;
  return (
    <>
      <button type="button" className={`deel-knop${deelStatus === "gekopieerd" ? " ok" : ""}`} aria-label="Deel dit bericht" aria-describedby={deelStatus === "gekopieerd" || deelStatus === "gedeeld" || deelStatus === "handmatig" ? "deel-instructie" : undefined} disabled={!url} title={url ? undefined : "Dit bericht heeft geen eigen link"} onClick={async () => {
        const huidig = ++actie.current;
        flushSync(() => setDeelStatus("")); // live region eerst echt leeg committen, zodat de herbevestiging een DOM-wijziging is
        if (!url) return;
        const status = await deel(navigator, item.kop, url);
        if (actie.current !== huidig) return;
        setDeelStatus(status);
        if (status === "gekopieerd" || status === "gedeeld") setDeelTeller((n) => n + 1); // elke geslaagde actie start de timer opnieuw
      }}>
        <Icon name="share" className="ic-deel" />
        <Icon name="check" className="ic-ok" />
      </button>
      <span className={`deel-melding${melding ? " toon" : ""}`} aria-hidden="true">{melding || laatsteMelding.current}</span>
      <span id="deel-instructie" className="sr-only deel-status" role="status" aria-live="polite">{melding}</span>
      {deelStatus === "handmatig" ? <input className="deel-invoer" aria-label="Link om handmatig te kopiëren" aria-describedby="deel-instructie" readOnly value={url} ref={focusInvoer} /> : null}
    </>
  );
}

export { escapeSluit } from "./kopfocus";

// Bronbalk weg bij omlaag scrollen (lezen), terug bij omhoog, bovenaan, onderaan en bij focus erin; alleen een attribuut (transform in CSS, geen layout-sprong).
function useBalkVerberg(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const b = ref.current;
    if (!b) return;
    let y0 = window.scrollY, wacht = 0;
    const loop = () => {
      wacht = 0;
      const y = Math.max(0, window.scrollY), d = y - y0;
      const einde = y + window.innerHeight >= document.documentElement.scrollHeight - 8;
      if (y < 80 || d < -6 || einde || b.contains(document.activeElement)) delete b.dataset.weg;
      else if (d > 6) b.dataset.weg = "";
      if (Math.abs(d) > 6) y0 = y;
    };
    const scroll = () => { wacht ||= requestAnimationFrame(loop); };
    const toon = () => delete b.dataset.weg;
    window.addEventListener("scroll", scroll, { passive: true });
    b.addEventListener("focusin", toon);
    return () => { window.removeEventListener("scroll", scroll); b.removeEventListener("focusin", toon); if (wacht) cancelAnimationFrame(wacht); };
  }, [ref]);
}

// Zwevende balk onderaan: context (bron of aantal bronnen), één hoofdactie en delen in dezelfde balk.
// Buiten .shell renderen: container-type:inline-size maakt daar het blok voor position:fixed van, dan scrolt de balk mee.
function BronBalk({ item, url, bronnen }: { item: Item; url: string; bronnen: Bron[] }) {
  const ref = useRef<HTMLElement>(null);
  useBalkVerberg(ref);
  const een = bronnen.length === 1 ? bronnen[0] : null;
  const namen = bronnen.slice(0, 3).map((b) => b.site).join(" · ") + (bronnen.length > 3 ? ` +${bronnen.length - 3}` : "");
  const balk = (
    <nav ref={ref} className={`bronnen-balk bronbalk app modal-root${bronnen.length ? "" : " alleen-delen"}`} aria-label={bronnen.length ? "Bron en delen" : "Delen"}>
      {bronnen.length ? <span className="bb-tekst"><strong>{een ? een.site : bronnenTekst(bronnen.length)}</strong><small>{een ? "Bron" : namen}</small></span> : null}
      {een ? <a className="btn bb-actie" href={veiligeUrl(een.href)} target="_blank" rel="noopener noreferrer">Lees origineel<Icon name="ext" className="sm" /><span className="sr-only"> bij {een.site}</span><span className="sr-only"> (opent in nieuw tabblad)</span></a> : null}
      {bronnen.length > 1 ? <button type="button" className="btn bb-actie" aria-controls="artikel-bronnen" onClick={() => { const el = document.getElementById("artikel-bronnen"); el?.scrollIntoView({ block: "start" }); el?.focus({ preventScroll: true }); }}>Vergelijk bronnen</button> : null}
      <DeelBlok key={url} item={item} url={url} />
    </nav>
  );
  // Serverrender (tests, geen document): inline, zodat de deelknop er is; in de browser buiten .shell, zie hierboven.
  return typeof document === "undefined" ? balk : createPortal(balk, document.body);
}

export function DetailView({ item, onBack, bionic, dag, meerBronnen }: { item: Item; onBack: (opties?: { geveegd?: boolean }) => void; bionic: boolean; dag: string; meerBronnen?: Bron[] }) {
  const url = artikelUrl(item, dag);
  const kopRef = useRef<HTMLHeadingElement>(null);
  const artRef = useRef<HTMLElement>(null);
  useTerugvegen(artRef, onBack);
  // Focus naar de kop bij openen (scrollpositie blijft bovenaan); Escape = terug
  useKopFocus(kopRef, item.id ?? url, onBack);
  // documenttitel zet App (zelfde vorm als de serverpagina, #622)
  // punten alleen als ze iets nieuws zeggen (#488)
  const tekst = zonderBronvermelding(toonBekendmaking(item));
  const { paragraphs: alleAlineas, bronnen } = detailInhoud(tekst);
  const bronNr = bronVolgnummers(bronnen);
  const intro = item.ruw && zelfdeRuweTekst(tekst.ai, item.kop) ? "" : tekst.ai;
  const paragraphs = item.ruw && (zelfdeRuweTekst(tekst.samenvatting, tekst.ai) || zelfdeRuweTekst(tekst.samenvatting, item.kop)) ? [] : alleAlineas;
  const punten = nieuwePunten(tekst.punten, tekst.ai, tekst.samenvatting);
  const videobron = bronnen.find((b) => {
    try {
      const url = new URL(b.href);
      return /^https?:$/.test(url.protocol) && /^\/video\/[^/]+/.test(url.pathname);
    } catch { return false; }
  });
  return (
    <article className={`detail cat-${item.cat}`} ref={artRef}>
      <BronBalk item={item} url={url} bronnen={bronnen} />
      <button type="button" className="back" onClick={() => onBack()}>
        <Icon name="back" className="sm" />
        Terug naar het nieuws
      </button>
      <header className="d-head">
        <div className="meta">
          <span className="d-cat">{CAT_LABEL[item.cat] ?? item.cat}</span>
          {item.tijd ? <time className="tnum" dateTime={publicatieIso(item.t)}>{item.tijd}</time> : null}
          {item.ruw ? <span>nog niet samengevat</span> : null}
          {bronnen.length ? <span>{bronnenTekst(bronnen.length)}</span> : null}
        </div>
        <h1 className="d-title" ref={kopRef} tabIndex={-1}>{item.kop}</h1>
        {fotos(item).length ? <Beelden urls={fotos(item)} eager className="d-img" /> : null}
        {videobron ? <a className="btn ghost d-more" href={veiligeUrl(videobron.href)} target="_blank" rel="noopener noreferrer">Bekijk video bij {videobron.site}<span className="sr-only"> (opent in nieuw tabblad)</span></a> : null}
      </header>
      <BewaarKnop item={item} dag={dag} />
      {intro || punten.length ? <section className="d-kort" aria-label={punten.length ? "Belangrijkste punten" : "In het kort"}>
        <h2 className="d-h">In het kort</h2>
        {intro ? <p className="d-lead bn"><BionicText text={intro} on={bionic} /></p> : null}
        {punten.length ? <ol className="points bn">{punten.map((p, i) => <li key={i}><BionicText text={p} on={bionic} /></li>)}</ol> : null}
      </section> : null}
      {paragraphs.length ? <div className="d-body bn">{paragraphs.map((p, n) => <p key={n}><BionicText text={p} on={bionic} /></p>)}</div> : null}
      <Foutgrens code="CLIENT_UITGEBREID"><MeerTekst item={item} bionic={bionic} meerBronnen={meerBronnen} /></Foutgrens>
      <section className="d-sec d-bronnen" id="artikel-bronnen" tabIndex={-1} aria-label="Bronnen">
        <h2 className="d-h">Bronnen vergelijken</h2>
        {bronnen.length ? (
          <ul className="srclist">
            {bronnen.map((b, i) => (
              <SourceRow key={b.href + i} b={b} nr={bronNr[i]} />
            ))}
          </ul>
        ) : (
          <p className="muted">Geen bronnen bij dit bericht.</p>
        )}
      </section>
    </article>
  );
}

