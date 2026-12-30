import { officieleKaart } from "./aparte-kaart";
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { Item } from "./types";
import { artikelId } from "./artikelid";
import { berichtHref } from "./berichtnavigatie";
import { itemKey, bronLabel } from "./nieuws-hulp";
import { fitCard } from "./kaart-passen";
import { toonBekendmaking } from "./bekendmaking";
import { relevantePunten, verzamelUrl } from "./puntenrelevantie";
import { Beelden } from "./beelden";
import { BionicText } from "./ui";
import { CAT_LABEL } from "./tabs";
import { Icon } from "./icons";
import { fotos, heeftLeesVerder, leesVerderNaam } from "./leesverder";
import { veiligeBronlink, veiligeUrl } from "./url";
import { voorlaadMeer, prefetchMeer } from "./meer";
import { markeerDelen, zoekFragment } from "./zoek";
import { laadDetail } from "./app-detail";
import type { KaartVariant } from "./kaartdoel";

export type OpenFn = (k: string, variant?: KaartVariant) => void;
export function useOpen(key: string, onOpen: OpenFn, variant?: KaartVariant) {
  return (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onOpen(key, variant);
  };
}

export const NewsCard = memo(function NewsCard({ item, i, total, bionic, onOpen, leeg, zoekterm, heleWoorden = false }: { item: Item; i: number; total: number; bionic: boolean; onOpen: OpenFn; leeg?: boolean; zoekterm: string; heleWoorden?: boolean }) {
  const pad = artikelId(item) || itemKey(item);
  return (
    <div className={`nc cat-${item.cat}`} data-id={pad} data-i={i} role="group" aria-label={`${i + 1} van ${total}: ${item.kop}`}>
      {leeg ? null : <KaartInhoud item={item} i={i} bionic={bionic} onOpen={onOpen} zoekterm={zoekterm} heleWoorden={heleWoorden} />}
    </div>
  );
});

export function KaartInhoud({ item, i, bionic, onOpen, zoekterm, heleWoorden = false }: { item: Item; i: number; bionic: boolean; onOpen: OpenFn; zoekterm: string; heleWoorden?: boolean }) {
  const key = itemKey(item);
  const cardRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    // Alleen kaarten in/naast beeld passend maken: 150+ kaarten tegelijk meten blokkeert een iPhone seconden lang.
    let raf = 0, near = false, dirty = true;
    const meetNabij = () => { const r = el.getBoundingClientRect(); return r.top < innerHeight * 3 && r.bottom > -innerHeight * 2; };
    let io: IntersectionObserver | null = null;
    const run = () => {
      dirty = true;
      if (!io) near = meetNabij(); // zonder IO is near anders mogelijk verouderd
      if (!near) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { dirty = false; fitCard(el); });
    };
    if (meetNabij()) { near = true; dirty = false; fitCard(el); }
    io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; if (near && dirty) run(); }, { rootMargin: "200% 0px" });
    io?.observe(el);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(run);
    ro?.observe(el);
    // Zonder IO: alleen meten als de kaart nog gepast moet worden, hooguit één keer per frame.
    let scrollRaf = 0;
    const controleerNabij = () => {
      if (!dirty || scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; if (dirty) run(); });
    };
    const bijResize = run;
    if (!io) window.addEventListener("scroll", controleerNabij, { capture: true, passive: true });
    if (!ro || !io) window.addEventListener("resize", bijResize);
    el.addEventListener("nc-dirty", run);
    document.fonts?.ready.then(run).catch(() => {});
    return () => {
      ro?.disconnect();
      io?.disconnect();
      if (!io) window.removeEventListener("scroll", controleerNabij, true);
      cancelAnimationFrame(scrollRaf);
      if (!ro || !io) window.removeEventListener("resize", bijResize);
      el.removeEventListener("nc-dirty", run);
      cancelAnimationFrame(raf);
    };
  }, [bionic, item, zoekterm, heleWoorden]);
  const pad = artikelId(item) || key; // #1278: eigen id i.p.v. kopsleutel, zodat dubbele koppen het eigen bericht openen
  const click = useOpen(pad, onOpen);
  const beelden = useMemo(() => fotos(item), [item]);
  const refit = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 3 && r.bottom > -innerHeight * 2) requestAnimationFrame(() => fitCard(el));
    else el.dispatchEvent(new Event("nc-dirty")); // wordt bij in-beeld-komen alsnog gepast (ResizeObserver/IO)
  }, []);
  const bronnen = item.bronnen ?? [];
  const first = bronnen[0];
  const tekst = toonBekendmaking(item);
  const sum = tekst.ai || tekst.samenvatting;
  const punten = (item.bronnen?.some((b) => verzamelUrl(b.href)) ? relevantePunten(item.punten ?? [], item.kop, item.ai, item.samenvatting) : item.punten ?? []).slice(0, 3);
  const meer = heeftLeesVerder(item);
  // Hover en toetsenbordfocus zijn dezelfde (begrensde) intentie; focus opent of verplaatst niets.
  const intentie = () => { laadDetail().catch(() => {}); voorlaadMeer(item); };
  const fragment = zoekterm.trim() ? zoekFragment(item, zoekterm, [item.kop, sum, ...punten], undefined, heleWoorden) : null;
  return (
    <article ref={cardRef} className={`nc-in ${beelden.length ? "has-img" : "no-img"}`}>
      <div className="nc-body">
      {beelden.length ? <Beelden urls={beelden} eager={i < 2} voorrang={false} /* eerste kaart ligt onder de kop, niet boven de vouw: geen hoge prioriteit */ className="nc-img" onChange={refit} /> : <span className="nc-rule" aria-hidden="true" />}
      <div className="nc-meta">
        <span className="nc-cat">{CAT_LABEL[item.cat] ?? item.cat}</span>
        {item.tijd ? <time className="tnum">{item.tijd}</time> : null}
        {item.bijgewerkt ? <span className="tnum">Bijgewerkt om {item.bijgewerkt}</span> : null}
        {item.ruw ? <span>nog niet samengevat</span> : null}
        <span className={officieleKaart(item) ? "nc-src nc-src-wrap" : "nc-src"} title={bronLabel(bronnen)}>
          {bronnen.length ? bronLabel(bronnen) : "Geen bron"}
        </span>
      </div>
      <h2 className="nc-title">
        <a href={item.alleenLink ? veiligeBronlink(bronnen) : berichtHref(pad)} onClick={item.alleenLink ? undefined : click} onPointerDown={item.alleenLink ? undefined : laadDetail} onMouseEnter={item.alleenLink ? undefined : laadDetail}>
          <ZoekTekst tekst={item.kop} query={zoekterm} heleWoorden={heleWoorden} />
        </a>
      </h2>
      {sum ? (
        <p className="nc-sum bn">
          <ZoekTekst tekst={sum} query={zoekterm} heleWoorden={heleWoorden} bionic={bionic} />
        </p>
      ) : null}
      {fragment ? (
        <p className="nc-zoek">
          <span className="nc-zoek-l">Gevonden in {fragment.label.toLowerCase()}: </span>
          {fragment.delen.map((d, k) => d.markeer ? <mark key={k}>{d.tekst}</mark> : d.tekst)}
        </p>
      ) : null}
      {punten.length ? (
        <ul className="nc-pts">
          {punten.map((t, k) => (
            <li key={k} className="bn">
              {zoekterm.trim() ? <ZoekTekst tekst={t} query={zoekterm} heleWoorden={heleWoorden} bionic={bionic} /> : <BionicText text={t} on={bionic} />}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="nc-act">
        <div className="nc-act-row">
        {meer ? (
          <a className="btn" href={berichtHref(pad)} aria-label={leesVerderNaam(item.kop)} onClick={click} onPointerDown={() => { void laadDetail(); void prefetchMeer(item); }} onMouseEnter={intentie} onFocus={intentie}>
            Lees verder
          </a>
        ) : null}
        {first ? (
          <a className={`btn${meer ? " ghost" : ""}`} href={veiligeUrl(first.href)} target="_blank" rel="noopener noreferrer">
            <span>Origineel bij {first.site}</span>
            <Icon name="ext" />
          </a>
        ) : null}
        </div>
        {bronnen.length > 1 ? <span className="nc-more">+{bronnen.length - 1} {bronnen.length === 2 ? "bron" : "bronnen"}</span> : null}
      </div>
      </div>
    </article>
  );
}

export function ZoekTekst({ tekst, query, bionic = false, heleWoorden = false }: { tekst: string; query: string; bionic?: boolean; heleWoorden?: boolean }) {
  return <>{markeerDelen(tekst, query, heleWoorden).map((deel, i) => deel.markeer ? <mark key={i}><BionicText text={deel.tekst} on={bionic} /></mark> : <BionicText key={i} text={deel.tekst} on={bionic} />)}</>;
}

