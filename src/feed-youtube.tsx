import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerProps, SeekApi } from "./feed-bar";
import { debugEvent } from "./debug";
import { ytBufferVast, ytStartBesluit, ytEchteFout, autoplayGeblokkeerd, ytEmbedUrl, ytBericht, ytLuister, ytOpdracht } from "./ytstart";

export function YouTubePlayer({ v, id, active, paused, muted, bar, seek, onBeeld, onAutoplayBlocked, vangnet, setVangnet, onYtFout, onYtSpeelt, onTap }: PlayerProps & { id: string; vangnet: boolean; setVangnet: (aan: boolean) => void; onYtFout: (code: unknown) => void; onYtSpeelt: () => void; onTap: () => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const klaar = useRef(false);
  const start = useRef({ status: null as number | null, pogingen: 0, sinds: performance.now() });
  const gespeeld = useRef(false);
  const echteFout = useRef(false);
  const foutCode = useRef<unknown>(null);
  const laatsteOpdracht = useRef("-");
  const blokkade = useRef("-");
  const handdruk = useRef(0);
  const geladen = useRef(false);
  // Bewaking voor blijvend bufferen (#1243): sinds wanneer status 3 zonder voortgang duurt.
  const bufferSinds = useRef<number | null>(null);
  const laatsteTijd = useRef(0);
  const [vast, setVast] = useState(false);
  const bufferReset = useCallback(() => { bufferSinds.current = null; setVast(false); }, []);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    onBeeld(shown);
  }, [shown, onBeeld]);
  useEffect(() => () => onBeeld(false), [onBeeld]);
  // src staat vast bij het mounten; daarna stuurt alles via postMessage (geen herladen).
  const [src] = useState(
    () => ytEmbedUrl(id, active, window.location.origin)
  );
  const post = useCallback((func: string, args: unknown[] = []) => {
    laatsteOpdracht.current = func;
    if (ref.current) ref.current.dataset.ytOpdracht = func;
    ytOpdracht(ref.current?.contentWindow, func, args);
  }, []);
  const state = useRef({ active, paused, muted });
  state.current = { active, paused, muted };
  const apply = useCallback(() => {
    if (!klaar.current) return;
    const s = state.current;
    if (s.active && !s.paused) {
      post(s.muted ? "mute" : "unMute");
      post("playVideo");
    } else post("pauseVideo");
  }, [post]);
  const listening = useCallback(() => {
    ytLuister(ref.current?.contentWindow, id);
  }, [id]);
  const diagnose = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.dataset.ytReady = String(klaar.current);
    el.dataset.ytStatus = start.current.status === null ? "" : String(start.current.status);
    el.dataset.ytPogingen = String(start.current.pogingen);
    el.dataset.ytSinds = String(start.current.sinds);
    el.dataset.ytOpdracht = laatsteOpdracht.current;
    el.dataset.ytBlokkade = blokkade.current;
  }, []);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = ytBericht(e, ref.current);
      if (!d) return;
      const infoId = d.info && typeof d.info === "object" ? (d.info as { videoData?: { video_id?: string }; video_id?: string }).videoData?.video_id ?? (d.info as { video_id?: string }).video_id : undefined;
      if ((d.videoId && d.videoId !== id) || (infoId && infoId !== id)) return;
      if (d.event === "onReady" && !klaar.current) {
        klaar.current = true;
        post("addEventListener", ["onStateChange"]);
        post("addEventListener", ["onError"]);
        post("addEventListener", ["onAutoplayBlocked"]);
        debugEvent(`YouTube ${id} onReady`);
        diagnose();
        if (state.current.active && !state.current.paused) { start.current.pogingen++; apply(); }
        else apply();
        diagnose();
      }
      if (d.event === "onError" || d.event === "onAutoplayBlocked") {
        debugEvent(`YouTube ${id} ${d.event} ${typeof d.info === "number" ? d.info : ""}`);
        if (d.event === "onError") {
          echteFout.current = true; foutCode.current = d.info; setVangnet(false); bufferReset();
          if (ytEchteFout(d.info)) setShown(true);
          onYtFout(d.info);
        } else if (!echteFout.current && state.current.active && !state.current.paused && autoplayGeblokkeerd(d.event, d.info)) {
          blokkade.current = d.event; diagnose();
          if (!state.current.muted) { onAutoplayBlocked(); post("mute"); post("playVideo"); }
        }
      }
      const info = d.info;
      const status = d.event === "onStateChange" && typeof info === "number" ? info :
        info && typeof info === "object" && typeof (info as { playerState?: unknown }).playerState === "number" ? (info as { playerState: number }).playerState : null;
      if (d.event === "onStateChange") debugEvent(`YouTube ${id} onStateChange ${status ?? "?"}`);
      if (status !== null) {
        if (!state.current.active) { if (status === 1 || status === 3) post("pauseVideo"); return; }
        start.current.status = status;
        if (status === 1 || status === 3) { gespeeld.current = true; setVangnet(false); setShown(true); }
        if (status === 1) onYtSpeelt();
        if (status === 3) { if (bufferSinds.current === null) bufferSinds.current = performance.now(); }
        else bufferReset();
        diagnose();
      }
      if (info && typeof info === "object") {
        const t = info as { playerState?: number; currentTime?: number; duration?: number };
        if (typeof t.duration === "number") dur.current = t.duration;
        if (typeof t.currentTime === "number") {
          // Voortgang tijdens bufferen telt als levend: de bewaking begint opnieuw.
          if (bufferSinds.current !== null && Math.abs(t.currentTime - laatsteTijd.current) > 0.05) bufferSinds.current = performance.now();
          laatsteTijd.current = t.currentTime;
          cur.current = t.currentTime;
        }
      }
      if (status !== null) {
        const playing = status === 1;
        if (status !== ps.current || (playing && typeof (info as { currentTime?: number })?.currentTime === "number" && Math.abs(cur.current - expect()) > 1)) {
          ps.current = status;
          since.current = performance.now();
          base.current = cur.current;
          bar.set(cur.current, dur.current, playing);
        }
      }
    };
    const dur = { current: 0 };
    const cur = { current: 0 };
    const ps = { current: -2 };
    const since = { current: 0 };
    const base = { current: 0 };
    const expect = () => base.current + (ps.current === 1 ? (performance.now() - since.current) / 1000 : 0);
    const api: SeekApi = {
      dur: () => dur.current,
      cur: () => expect(),
      seek: (t) => {
        if (!(dur.current > 0)) return;
        const to = Math.min(Math.max(0, dur.current - 0.5), Math.max(0, t));
        post("seekTo", [to, true]);
        cur.current = to;
        base.current = to;
        since.current = performance.now();
        bar.set(to, dur.current, ps.current === 1);
      },
    };
    seek.current = api;
    window.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      if (seek.current === api) seek.current = null;
    };
  }, [apply, bar.set, bufferReset, diagnose, id, post, seek, setVangnet, onYtFout, onYtSpeelt, onAutoplayBlocked]);

  useEffect(() => {
    start.current = { status: null, pogingen: 0, sinds: performance.now() };
    gespeeld.current = false;
    blokkade.current = "-";
    setVangnet(false);
    bufferReset();
    if (active && echteFout.current) onYtFout(foutCode.current);
    if (!active) setShown(false);
    else if (klaar.current && !state.current.paused) { start.current.pogingen++; apply(); }
    if (!active && klaar.current) { apply(); post("seekTo", [0, true]); }
    diagnose();
  }, [active, apply, bufferReset, diagnose, post, setVangnet, onYtFout]);

  useEffect(() => { apply(); bufferReset(); }, [muted, paused, apply, bufferReset]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (geladen.current && !klaar.current && handdruk.current < 10) { listening(); handdruk.current++; }
      const s = state.current;
      if (ytBufferVast({ actief: s.active, gepauzeerd: s.paused, fout: echteFout.current, status: start.current.status, bufferSinds: bufferSinds.current, nu: performance.now() })) setVast(true);
      const besluit = ytStartBesluit({ actief: s.active, gepauzeerd: s.paused, klaar: klaar.current, ...start.current, gespeeld: gespeeld.current, fout: echteFout.current, nu: performance.now() });
      if (besluit === "probeer") { start.current.pogingen++; apply(); diagnose(); }
      else if (besluit === "vangnet") {
        if (blokkade.current === "-") {
          blokkade.current = "timeout"; // alleen de hint; geen echte weigering, dus niet dempen
          diagnose();
        }
        setVangnet(true);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [apply, diagnose, listening, post, setVangnet]);

  const isShort = /\/shorts\//.test(v.href);
  return (
    <>
    {!shown ? <img className={`f-yt-poster f-yt${isShort ? " short" : ""}`} src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" /> : null}
    <iframe
      ref={ref}
      className={`f-media f-yt ${isShort ? "short" : ""}`}
      src={src}
      title={v.titel}
      data-yt-vangnet={vangnet ? "ja" : "nee"}
      allow="autoplay; encrypted-media; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
      onLoad={() => {
        if (klaar.current) return;
        geladen.current = true;
        handdruk.current = 1;
        diagnose();
        listening();
      }}
    />
    {active && !paused && vast ? (
      <button type="button" className="f-yt-start f-yt-herstel" onClick={() => {
        post("seekTo", [laatsteTijd.current, true]);
        post("playVideo");
        bufferSinds.current = performance.now(); // geen herstartlus: pas na weer 12 s zonder voortgang opnieuw
        setVast(false);
      }}>Video haperkt. Tik om opnieuw te proberen</button>
    ) : active && !paused && vangnet ? <div className="f-yt-start">Tik om af te spelen</div> : null}
    {/* De veegstrook reist mee met de uitgesteld geladen speler en houdt de YouTube-bediening aan beide randen vrij. */}
    {active && (
      <div className="f-veeg" aria-hidden="true" onClick={onTap} style={{
        position: "absolute",
        width: 72,
        inset: "64px auto 64px 0",
        insetBlock: isShort ? undefined : "calc(50% - 28.125cqw + 64px)",
        zIndex: 1,
        touchAction: "pan-y pinch-zoom",
      }} />
    )}
    </>
  );
}

