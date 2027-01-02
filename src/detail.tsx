import { officieleKaart } from "./aparte-kaart";
import { BewaarKnop, bewaarUitgebreid } from "./bewaar-knop";
import { bewaarId, toonBewaard, type BewaardBericht } from "./bewaard";
import OnderNavigatie from "./ondernavigatie";
import { Foutgrens } from "./foutgrens";
// Detailscherm van één bericht (/bericht/...); lui geladen, het hoofdscherm toont alleen de lijst.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArtikelVideo } from "./artikelvideo-ui";
import type { ArtikelYoutube } from "./youtube-api";
import type { Bron, Item } from "./types";
import { BionicText, host } from "./ui";
import { flushSync } from "react-dom";
import { Icon } from "./icons";
import { toonBekendmaking } from "./bekendmaking";
import { relevantePunten, verzamelUrl } from "./puntenrelevantie";
import { Beelden } from "./beelden";
import { veiligeUrl } from "./url";
import { bronnenTekst, detailInhoud, fotos, LINKKAART_MELDING } from "./leesverder";
import { uitgebreidOntdubbeld, filterMeer } from "./uitgebreid";
import { nieuwePunten, zelfdeRuweTekst } from "./dubbel";
import { stripBronvermelding } from "./bronvermelding";
import { CAT_LABEL } from "./tabs";
import { useMeer } from "./meer";
import { corrigeerMeer } from "./correcties";
import { artikelUrl, deel } from "./delen";
import { parsePad } from "./artikelid";
import { artikelRobots } from "./indexeerbaar";
import { useTerugvegen } from "./terugvegen";
import { useKopFocus } from "./kopfocus";
import { bronVolgnummers } from "./bronnaam";
import { bronpuntenKop, filterBronpunten } from "./bronpunten";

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

export function MeerTekst({ item, bionic, meerBronnen, zichtbaar, bewaard }: { item: Item; bionic: boolean; meerBronnen?: Bron[]; zichtbaar: string[]; bewaard?: BewaardBericht }) {
  const { meer: opgehaald, laden, fout, opnieuw } = useMeer(item);
  useEffect(() => {
    if (opgehaald && !laden) bewaarUitgebreid(item, opgehaald);
  }, [item, opgehaald, laden]);
  const lokaal = bewaard?.uitgebreid ?? null;
  const meer = filterMeer(corrigeerMeer(item, opgehaald ?? lokaal), meerBronnen);
  if (lokaal && laden) return <MeerInhoud item={item} bionic={bionic} zichtbaar={zichtbaar} meer={filterMeer(lokaal, meerBronnen)} fout={false} opnieuw={opnieuw} />;
  if (laden) return <div className="d-meer-laden" aria-busy="true" aria-label="Meer tekst laden"><span /><span /><span /></div>;
  return <MeerInhoud item={item} bionic={bionic} zichtbaar={zichtbaar} meer={meer} fout={fout && !lokaal} opnieuw={opnieuw} />;
}

function MeerInhoud({ item, bionic, zichtbaar, meer, fout, opnieuw }: { item: Item; bionic: boolean; zichtbaar: string[]; meer: import("./types").Meer | null; fout: boolean; opnieuw: () => void }) {
  const sites = (item.bronnen ?? []).map((b) => b.site);
  const o = uitgebreidOntdubbeld(zonderBronvermelding(item), meer && { ...meer, uitleg: meer.uitleg?.map((p) => stripBronvermelding(p, sites)) });
  const uitleg = item.ruw ? o.uitgebreid.filter((p) => !zelfdeRuweTekst(p, item.kop)) : o.uitgebreid;
  const per = filterBronpunten(meer, item, [...zichtbaar, ...uitleg]);
  const perKop = bronpuntenKop(per);
  // Zonder AI-uitleg: alleen de Bronnen-lijst; nooit letterlijke artikeltekst van de uitgever.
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
        <section className="d-sec" aria-label={perKop}>
          <h2 className="d-h">{perKop}</h2>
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
export { kaartReis } from "./kaartreis";

function useArtikelMeta(kop: string, robotsInhoud: string, bewaard: boolean) {
  const pad = !bewaard && typeof window !== "undefined" ? window.location.pathname : "";
  useEffect(() => {
    if (bewaard) return;
    document.title = `${kop} – Nieuws in Kort`;
    if (!parsePad(pad)) return;
    const canonical = document.querySelector('link[rel="canonical"]');
    canonical?.setAttribute("href", `https://nieuwsinkort.nl${pad}`);
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", robotsInhoud);
    return () => {
      canonical?.setAttribute("href", "https://nieuwsinkort.nl/");
      robots.remove();
    };
  }, [pad, kop, robotsInhoud, bewaard]);
}

export function DetailView({ item, onBack, bionic, dag, meerBronnen, bewaard, filterBronnen, zonderNavigatie, filmpjes }: { filmpjes?: ArtikelYoutube[]; zonderNavigatie?: boolean; bewaard?: BewaardBericht; filterBronnen?: (item: Item) => Item | null; item: Item; onBack: (opties?: { geveegd?: boolean }) => void; bionic: boolean; dag: string; meerBronnen?: Bron[] }) {
  if (bewaard) {
    bewaard = toonBewaard(bewaard);
    item = bewaard.item;
    if (filterBronnen) {
      const actief = filterBronnen(item);
      if (actief !== item) {
        item = actief ?? { ...item, id: bewaarId(item), bronnen: [] };
        meerBronnen = item.bronnen;
      }
    }
  }
  useArtikelMeta(item.kop, artikelRobots(item), !!bewaard);
  const url = bewaard?.adres ? "https://nieuwsinkort.nl" + bewaard.adres : artikelUrl(item, dag);
  const kopRef = useRef<HTMLHeadingElement>(null);
  const artRef = useRef<HTMLElement>(null);
  useTerugvegen(artRef, onBack);
  // Focus naar de kop bij openen (scrollpositie blijft bovenaan); Escape = terug
  useKopFocus(kopRef, item.id ?? url, onBack);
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
  const Weergave = item.alleenLink ? "section" : "article";
  return (
    <Weergave className={`detail cat-${item.cat}`} ref={artRef}>
      <div className="d-top">
        <button type="button" className="back" onClick={() => onBack()}>
          <Icon name="back" className="sm" />
          Terug naar het nieuws
        </button>
        <div className="d-acties"><DeelBlok key={url} item={item} url={url} /></div>
      </div>
      <header className="d-head">
        <div className="meta">
          <span className="d-cat">{CAT_LABEL[item.cat] ?? item.cat}</span>
          {bewaard?.dag ? <time dateTime={bewaard.dag}>{new Date(bewaard.dag + "T12:00:00Z").toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" })}</time> : null}
          {item.tijd ? <time className="tnum" dateTime={publicatieIso(item.t)}>{item.tijd}</time> : null}
          {item.bijgewerkt ? <span className="tnum">Bijgewerkt om {item.bijgewerkt}</span> : null}
          {item.ruw ? <span>nog niet samengevat</span> : null}
          {bronnen.length ? <span>{bronnenTekst(bronnen.length)}</span> : null}
        </div>
        <h1 className="d-title" ref={kopRef} tabIndex={-1}>{item.kop}</h1>
        {fotos(item).length ? <Beelden urls={fotos(item)} eager className="d-img" /> : null}
        {videobron ? <a className="btn ghost d-more" href={veiligeUrl(videobron.href)} target="_blank" rel="noopener noreferrer">Bekijk video bij {videobron.site}<span className="sr-only"> (opent in nieuw tabblad)</span></a> : null}
      </header>
      <ArtikelVideo item={item} filmpjes={filmpjes} />
      <BewaarKnop item={item} dag={dag} />
      {item.alleenLink ? <p className="muted">{LINKKAART_MELDING}</p> : <>
      {intro || punten.length ? <section className="d-kort" aria-label={punten.length ? "Belangrijkste punten" : "In het kort"}>
        <h2 className="d-h">In het kort</h2>
        {intro ? <p className="d-lead bn"><BionicText text={intro} on={bionic} /></p> : null}
        {punten.length ? <ol className="points bn">{punten.map((p, i) => <li key={i}><BionicText text={p} on={bionic} /></li>)}</ol> : null}
      </section> : null}
      {paragraphs.length ? <div className="d-body bn">{paragraphs.map((p, n) => <p key={n}><BionicText text={p} on={bionic} /></p>)}</div> : null}
      {Array.isArray(item.aanvulling) && item.aanvulling.length ? (
        <section className="d-sec" aria-label="Belangrijke details van de bron">
          <h2 className="d-h">Belangrijke details van de bron</h2>
          <ul className="d-body">{item.aanvulling.map((p, n) => <li key={n}>{p}</li>)}</ul>
        </section>
      ) : null}
      {!officieleKaart(bewaard?.item || item) && !officieleKaart(item) && <Foutgrens code="CLIENT_UITGEBREID"><MeerTekst item={item} bionic={bionic} meerBronnen={meerBronnen} zichtbaar={[item.kop, intro, ...punten, ...paragraphs]} bewaard={bewaard} /></Foutgrens>}
      </>}
      <section className="d-sec d-bronnen" id="artikel-bronnen" tabIndex={-1} aria-label="Bronnen">
        <h2 className="d-h">Bronnen</h2>
        {bronnen.length ? (
          <ul className="srclist">
            {bronnen.map((b, i) => (
              <SourceRow key={b.href + i} b={b} nr={bronNr[i]} />
            ))}
          </ul>
        ) : (
          <p className="muted">Geen bronnen bij dit bericht.</p>
        )}
        {bronnen.filter((b) => b.vermelding).map((b, i) => (
          <p className="muted" key={"licentie" + i}>
            {b.vermelding}{" "}
            {b.licentieUrl ? <a href={veiligeUrl(b.licentieUrl)} target="_blank" rel="license noopener noreferrer">{b.licentie}</a> : null}
          </p>
        ))}
      </section>
      {!zonderNavigatie && <OnderNavigatie />}
    </Weergave>
  );
}

