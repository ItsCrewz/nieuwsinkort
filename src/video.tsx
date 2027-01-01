import { Foutgrens, lazyHerstel } from "./foutgrens";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import OnderNavigatie from "./ondernavigatie";
import type { Soort, Video } from "./types";
import { BionicText } from "./ui";
import { Icon } from "./icons";
import { videoSlug, vindSlug } from "./slug";
import { groepeer, heeftGroepen } from "./filmgroep";
import { SOORTEN, playerFor, soortVan, startSoortRoute, viaProxy } from "./videosoort";
import { veiligeUrl } from "./url";
import { tabToets } from "./tabs";
import { bewaarFeed, herstelFeed, leesFeed, wisFeed } from "./feedstatus";
import { touchNu, volgTouch } from "./invoer";
import { ytGereedLijst, ytOndertitelsBijBericht } from "./ytstart";
import { parseHash } from "./route";
import type { SluitVideoBijTerug } from "./feedsluiten";

const FilmpjeSpeler = lazyHerstel(() => import("./filmpje-speler").then((m) => ({ default: m.FilmpjeSpeler })));

// De volledige videofeed (spelers, hls.js-glue, debug-overlay) is een eigen chunk: pas laden op touch + videoroute.
const Feed = lazyHerstel(() => import("./feed").then((m) => ({ default: m.Feed })));

/** Touch (swipe-feed) of muis/trackpad (kopjes en kaarten); volgt wijzigingen van de mediaquery. */
function useTouch(): boolean {
  const [touch, setTouch] = useState(touchNu);
  useEffect(() => {
    setTouch(touchNu());
    return volgTouch(typeof window !== "undefined" ? window.matchMedia?.bind(window) : null, setTouch);
  }, []);
  return touch;
}

function popIcon(p: string) {
  return /weergaven|views/i.test(p) ? "eye" : "up";
}

function VideoThumb({ thumb, bron, i }: { thumb: string | undefined; bron: string; i: number }) {
  const [failed, setFailed] = useState(false);
  return thumb && !failed ? (
    <img src={viaProxy(thumb)} alt="" aria-hidden="true" width={640} height={360} loading={i < 4 ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  ) : <span className="vthumb-name">{bron}</span>;
}

function VideoCard({ v, i, cat, bionic, enter, onPlay }: { v: Video; i: number; cat: string; bionic: boolean; enter: boolean; onPlay: (v: Video, knop: HTMLButtonElement) => void }) {
  const playable = !!playerFor(v);
  const anim = enter && i < 12;
  return (
    <div
      className={`vcard cat-${cat} ${anim ? "enter" : ""}`}
      data-film={videoSlug(v)}
      style={anim ? ({ "--i": i } as React.CSSProperties) : undefined}
    >
      <button type="button" className="vcard-open" aria-label={playable ? `Speel af: ${v.titel}` : `${v.titel} (speelt alleen bij ${v.bron})`} onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); onPlay(v, e.currentTarget); }} />
      <div className={`vthumb ${cat === "filmpjes" && soortVan(v) === "short" ? "tall" : ""}`}>
        {/* Een gewijzigde URL krijgt een nieuwe poging; dezelfde fout blijft staan. */}
        <VideoThumb key={v.thumb} thumb={v.thumb} bron={v.bron} i={i} />
        <span className="playbtn">
          <Icon name={playable ? "play" : "ext"} className={playable ? "fill" : ""} />
        </span>
      </div>
      <div className="vbody">
        <div className="meta">
          {v.bron}
          {v.tijd ? <time className="tnum">{v.tijd}</time> : null}
        </div>
        <h2 className="v-title">{v.titel}</h2>
        {v.ai ? (
          <p className="v-ai bn">
            <BionicText text={v.ai} on={bionic} />
          </p>
        ) : null}
        <div className="v-meta">
          {v.populariteit ? (
            <span className="v-pop tnum"><Icon name={popIcon(v.populariteit)} className="sm" />{v.populariteit}</span>
          ) : <span />}
          <a href={veiligeUrl(v.href)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="v-ext">
            {"Open bij bron (nieuw tabblad)"} <Icon name="ext" className="sm" />
          </a>
        </div>
      </div>
    </div>
  );
}

export function volgFeedHerstel(video: string, cat: "filmpjes", feedVideos: Video[], start: string | null, saved: ReturnType<typeof leesFeed>) {
  let vorigeSlug = "";
  let positie = 0;
  let speelt = true;
  let hervat = false;
  let hersteld = false;
  // Alleen het herstelde filmpje erft de opgeslagen pauzestand (#1419); een herstelde "speelt" wordt pas overschreven
  // nadat de speler echt speelt, anders bewaart de eerste update vóór autoplay een foutieve pauze.
  let erft = !!saved && saved.cat === cat && saved.slug === start;
  let wacht = false;
  const gereed = ytGereedLijst(); // onReady per frame, ook van vooraf geladen buren
  const actief = () => document.querySelector<HTMLElement>('.feed .fslide[aria-current="true"]');
  const frame = () => actief()?.querySelector<HTMLIFrameElement>('iframe.f-yt');
  const stuur = (func: string, args: unknown[] = []) => frame()?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "https://www.youtube-nocookie.com");
  const update = () => {
    const route = parseHash(location.hash);
    const slug = (route.view === cat && route.video) || vorigeSlug || start || video;
    if (slug !== vorigeSlug) {
      vorigeSlug = slug; positie = 0; hersteld = false;
      const erfde = erft && slug === saved?.slug;
      speelt = erfde ? saved!.speelt !== false : true; wacht = erfde && speelt; erft = false;
    }
    const el = actief()?.querySelector<HTMLVideoElement>("video");
    if (!hersteld && slug === saved?.slug && saved.cat === cat) {
      if (el && el.readyState > 0) { try { el.currentTime = saved.positie || 0; } catch { /* nog niet zoekbaar */ } hersteld = true; }
      else if (gereed.is(frame()?.contentWindow)) { stuur("seekTo", [saved.positie || 0, true]); hersteld = true; }
    }
    if (el) { positie = el.currentTime || 0; if (!el.paused) wacht = false; if (document.visibilityState === "visible" && !wacht) speelt = !el.paused; }
    const item = feedVideos.find((v) => videoSlug(v) === slug);
    bewaarFeed({ cat, slug, soort: item ? soortVan(item) : "short", positie, speelt, lijst: feedVideos });
  };
  const bericht = (e: MessageEvent) => {
    if (e.origin !== "https://www.youtube-nocookie.com") return;
    if (gereed.meld(e, document.querySelectorAll<HTMLIFrameElement>(".feed iframe.f-yt"))) { update(); return; }
    if (e.source !== frame()?.contentWindow) return;
    try { const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; if (typeof d?.info?.currentTime === "number") positie = d.info.currentTime; if (document.visibilityState === "visible" && typeof d?.info?.playerState === "number") { if (d.info.playerState === 1) wacht = false; if (!wacht) speelt = d.info.playerState === 1; } } catch { /* onbekend bericht */ }
  };
  let verborgen = false;
  const verberg = () => { if (verborgen) return; verborgen = true; update(); hervat = speelt; actief()?.querySelector<HTMLVideoElement>("video")?.pause(); stuur("pauseVideo"); };
  const toon = () => { if (!verborgen) return; verborgen = false; if (hervat) { actief()?.querySelector<HTMLVideoElement>("video")?.play().catch(() => {}); stuur("playVideo"); } hervat = false; };
  const zicht = () => document.visibilityState === "hidden" ? verberg() : toon();
  document.addEventListener("visibilitychange", zicht);
  window.addEventListener("pagehide", verberg); window.addEventListener("pageshow", toon); window.addEventListener("message", bericht);
  const timer = window.setInterval(update, 500); update();
  return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", zicht); window.removeEventListener("pagehide", verberg); window.removeEventListener("pageshow", toon); window.removeEventListener("message", bericht); };
}

export function VideoGrid({
  list,
  cat,
  bionic,
  bronFilter,
  enter: enterProp,
  video,
  naKlik,
  gedeeldeFilm,
  onOpen,
  onCloseFeed,
  sluitVideoBijTerug,
}: {
  list: Video[];
  cat: "filmpjes";
  bionic: boolean;
  bronFilter: boolean;
  enter: boolean;
  video: string | null;
  naKlik?: boolean;
  gedeeldeFilm?: Video | null;
  onOpen: (slug: string) => void;
  onCloseFeed: () => void;
  sluitVideoBijTerug?: { current: SluitVideoBijTerug | undefined };
}) {
  const touch = useTouch();
  const opener = useRef<HTMLButtonElement | null>(null);
  const paneel = useRef<HTMLDivElement>(null);
  const miniatuur = useCallback((slug: string) =>
    paneel.current?.querySelector<HTMLImageElement>(`[data-film="${CSS.escape(slug)}"] .vthumb img`), []);
  const [geladen, setGeladen] = useState<string | null>(null);
  useEffect(() => {
    if (video) return;
    opener.current = null;
    setGeladen(null);
  }, [video]);
  const gestart = naKlik || (!!video && geladen === video);
  const opgeslagen = useRef(leesFeed());
  if (!video) opgeslagen.current = null;
  const feedVideos = list;
  // Een gedeelde video buiten het actieve filter opent zelf, nooit een ander filmpje.
  const buitenFilter = !!(video && gedeeldeFilm && !vindSlug(feedVideos, video));
  const start = video ? buitenFilter ? videoSlug(gedeeldeFilm!) : touch ? herstelFeed(opgeslagen.current, cat, video, feedVideos).slug : video : null;
  const film = buitenFilter ? gedeeldeFilm! : start ? vindSlug(feedVideos, start) : null;
  const toonFeed = !!(touch && film && gestart && !buitenFilter);
  useEffect(() => {
    if (!toonFeed) return;
    const onReady = (e: MessageEvent) => {
      ytOndertitelsBijBericht(e, document.querySelectorAll<HTMLIFrameElement>(".feed iframe.f-yt"));
    };
    window.addEventListener("message", onReady);
    return () => window.removeEventListener("message", onReady);
  }, [toonFeed]);
  // Bewust gepauzeerd filmpje: alleen hetzelfde filmpje start gepauzeerd (#1419).
  const startGepauzeerd = !!start && opgeslagen.current?.cat === cat && opgeslagen.current.slug === start && opgeslagen.current.speelt === false;
  const ontbreekt = !!video && !film;
  useEffect(() => { if (ontbreekt) onCloseFeed(); }, [ontbreekt, onCloseFeed]);
  useEffect(() => {
    if (touch && !video) wisFeed();
    if (toonFeed && video && start) return volgFeedHerstel(video, cat, feedVideos, start, opgeslagen.current);
  }, [video, cat, feedVideos, start, touch, toonFeed]);
  const speel = (v: Video, knop: HTMLButtonElement) => {
    opener.current = knop;
    onOpen(videoSlug(v));
  };
  const [first] = useState(enterProp); // alleen bij het eerste tonen
  const [touched, setTouched] = useState(false);
  const enter = first && !touched;
  const split = cat === "filmpjes";
  // Filmpjes: Shorts en Journaals apart. Een deep link naar een journaal opent meteen het tabje Journaals.
  const [soort, setSoort] = useState<Soort>(() => film ? soortVan(film) : startSoortRoute(list, start));
  const [bron, setBron] = useState("alle");
  const perSoort = (s: Soort) => (split ? list.filter((v) => soortVan(v) === s) : list);
  const sub = perSoort(soort);
  const bronnen: string[] = [];
  for (const v of sub) if (v.bron && !bronnen.includes(v.bron)) bronnen.push(v.bron);
  const byBron = (l: Video[]) => (bron === "alle" || !bronnen.includes(bron) ? l : l.filter((v) => v.bron === bron));
  const shown = byBron(sub);
  // De feed volgt het bron-chipje als de video daarin zit, anders de hele lijst (deep link).
  const geselecteerd = split ? feedVideos.filter((v) => soortVan(v) === soort) : feedVideos;
  const feedList = geselecteerd.some((v) => videoSlug(v) === start) ? geselecteerd : feedVideos;
  const groups = split
    ? SOORTEN.map((s) => {
        const l = feedVideos.filter((v) => soortVan(v) === s.id);
        const f = s.id === soort ? byBron(l) : l;
        return { id: s.id, label: s.label, list: f.length ? f : l };
      }).filter((g) => g.list.length)
    : undefined;
  if (list.length === 0 && !film) {
    return (
      <>
        <div className="empty">
          <Icon name="film" />
          {"Nog geen filmpjes vandaag."} Kom straks nog eens kijken.
        </div>
        <OnderNavigatie />
      </>
    );
  }
  return (
    <>
      {split ? (
        <div className="vseg" role="tablist" aria-label="Soort filmpjes">
          {SOORTEN.map((s) => (
            <button
              key={s.id}
              type="button"
              id={`video-tab-${s.id}`}
              role="tab"
              aria-selected={soort === s.id}
              aria-controls="video-paneel"
              tabIndex={soort === s.id ? 0 : -1}
              onKeyDown={tabToets}
              onClick={() => {
                if (soort === s.id) return;
                setTouched(true);
                setBron("alle");
                setSoort(s.id);
              }}
            >
              {s.label}
              <span className="tnum">{perSoort(s.id).length}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div id="video-paneel" ref={paneel} {...(split ? { role: "tabpanel", "aria-labelledby": `video-tab-${soort}` } : {})}>
      {bronFilter && bronnen.length > 1 ? (
        <div className="chips" role="group" aria-label="Filter op bron">
          {["alle", ...bronnen].map((b) => (
            <button key={b} type="button" className="chip" aria-pressed={bron === b || (b === "alle" && !bronnen.includes(bron))} onClick={() => {
              setTouched(true);
              setBron(b);
            }}>
              {b === "alle" ? "Alle" : b}
              <span className="tnum">{b === "alle" ? sub.length : sub.filter((v) => v.bron === b).length}</span>
            </button>
          ))}
        </div>
      ) : null}
      {shown.length ? (
        split && heeftGroepen(shown) ? (
          <div key={`${soort}-${bron}`}>
            {groepeer(shown).map((g, k, alle) => {
              const vanaf = alle.slice(0, k).reduce((n, x) => n + x.list.length, 0);
              return (
                <section className="vgroep" key={g.groep} aria-labelledby={`vgroep-${g.groep}`}>
                  <h2 className="kicker" id={`vgroep-${g.groep}`}>{g.groep}</h2>
                  <div className={`vgrid ${enter ? "" : "swap"}`}>
                    {g.list.map((v, i) => (
                      <VideoCard key={v.href + (vanaf + i)} v={v} i={vanaf + i} cat={cat} bionic={bionic} enter={enter} onPlay={speel} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
        <div className={`vgrid ${enter ? "" : "swap"}`} key={`${soort}-${bron}`}>
          {shown.map((v, i) => (
            <VideoCard key={v.href + i} v={v} i={i} cat={cat} bionic={bionic} enter={enter} onPlay={speel} />
          ))}
        </div>
        )
      ) : (
        <div className="empty" key={soort}>
          <Icon name="film" />
          {SOORTEN.find((s) => s.id === soort)?.leeg} Kom straks nog eens kijken.
        </div>
      )}
      </div>
      {!toonFeed && <OnderNavigatie />}
      {film && !toonFeed ? (
        <Foutgrens code="CLIENT_FILMPJES" herstel={FilmpjeSpeler.herstel}><Suspense fallback={null}>
          <FilmpjeSpeler key={videoSlug(film)} v={film} gestart={gestart} opener={opener.current}
            onStart={() => setGeladen(video)} onClose={onCloseFeed} sluitVideoBijTerug={sluitVideoBijTerug} />
        </Suspense></Foutgrens>
      ) : null}
      {toonFeed ? (
        <Foutgrens code="CLIENT_FILMPJES" herstel={Feed.herstel}><Suspense fallback={null}>
          <Feed
            key={cat}
            list={feedList}
            cat={cat}
            start={start}
            startGepauzeerd={startGepauzeerd}
            vanafKaart={!!opener.current}
            miniatuur={miniatuur}
            onClose={onCloseFeed}
            sluitVideoBijTerug={sluitVideoBijTerug}
            groups={groups}
            onGroup={(g) => {
              setBron("alle");
              setSoort(g as Soort);
            }}
          />
        </Suspense></Foutgrens>
      ) : null}
    </>
  );
}
