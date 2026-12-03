import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { viaProxy } from "./videosoort";
import { dumpertRoute, isDumpertBron } from "./dumpertroute";
import { Stall } from "./stall";
import { gebruiktNativeHls, maakBronvrij } from "./videopool";
import { decodeTeller, FrameGezondheid, frameTeller, frameTellerBron, HerstelBudget } from "./framegezondheid";
import { maxBufferSeconden, niveauVan, planVoor } from "./buffer";
import { debug as DEBUG, debugEvent, videoEvents } from "./debug";
import { balkTijden, frameTijden } from "./debug-overlay";
import type { PlayerProps, SeekApi } from "./feed-bar";
import { resetReady, signalReady, whenReady } from "./feed-gereed";
import { diag, type FrameStand, type Pool, type VideoMetFrames } from "./feed-pool";

// ------------------------------------------------------------- MP4 / HLS
// De <video> komt uit de vaste pool (3 elementen, slot = index % 3) en wordt hier alleen van bron gewisseld;
// hij wordt nooit aangemaakt of verwijderd. De host-div is het enige dat React voor deze speler rendert.
export function NativePlayer({ v, kind, src, pool, slot, active, preload, paused, muted, bar, seek, onFail, onAutoplayBlocked, onBeeld }: PlayerProps & { kind: "hls" | "mp4"; src: string; pool: Pool; slot: number }) {
  const ref = useRef<HTMLVideoElement>(pool.els[slot]);
  const host = useRef<HTMLDivElement>(null);
  const gen = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const activeNow = useRef(active);
  activeNow.current = active;
  const rankRef = useRef(preload);
  rankRef.current = preload;
  // Poster blijft liggen tot er echt een beeld gepresenteerd is (niet al bij playing/loadeddata).
  const beeldRef = useRef(false);
  const zetBeeld = useCallback((aan: boolean) => {
    if (beeldRef.current === aan) return;
    beeldRef.current = aan;
    onBeeld(aan);
  }, [onBeeld]);
  const speel = () => {
    const video = ref.current;
    video.muted = mutedRef.current;
    video.play()?.catch((err: DOMException) => {
      // Geluid zonder tik mag niet: dan zonder geluid verder.
      if (err?.name === "NotAllowedError") {
        video.dataset.autoplayBlokkade = "NotAllowedError";
        if (!video.muted) {
          onAutoplayBlocked();
          video.muted = true;
          video.play().catch(() => {});
        }
      }
    });
  };
  const speelRef = useRef(speel);
  speelRef.current = speel;

  useLayoutEffect(() => {
    const video = ref.current;
    // Eerst eigenaar worden (een achtergebleven bron wordt dan synchroon opgeruimd), pas daarna verplaatsen.
    const g = pool.eigenaars.claim(slot);
    gen.current = g;
    host.current?.appendChild(video);
    video.className = "f-media";
    video.loop = true;
    video.muted = mutedRef.current;
    video.playsInline = true;
    video.setAttribute("webkit-playsinline", "");
    video.setAttribute("aria-label", v.titel);
    if (v.thumb) video.poster = viaProxy(v.thumb);
    video.preload = active || preload ? "auto" : "metadata";
    if (DEBUG) { video.dataset.debugKind = kind; video.dataset.gen = String(g); }
    delete video.dataset.mse;
    return () => {
      // Synchroon: pauze, hls.js weg, src weg, load(), beeldstatus wissen; dan pas parkeren.
      pool.eigenaars.geefVrij(slot, g, () => { maakBronvrij(video); pool.park.appendChild(video); });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const seekOp = useRef(-Infinity);
  useEffect(() => {
    const api: SeekApi = {
      dur: () => ref.current?.duration ?? 0,
      cur: () => ref.current?.currentTime ?? 0,
      // hls.js laadt zelf het juiste stukje (via de proxy) als je buiten de buffer springt;
      // Safari doet hetzelfde met zijn eigen HLS-speler.
      seek: (t) => {
        const video = ref.current;
        if (!video || !(video.duration > 0)) return;
        const max = Math.max(0, video.duration - 0.25);
        const to = Math.min(max, Math.max(0, t));
        seekOp.current = performance.now();
        video.currentTime = to;
      },
    };
    seek.current = api;
    return () => {
      if (seek.current === api) seek.current = null;
    };
  }, [seek]);
  const hlsRef = useRef<{ config: { maxBufferLength: number; maxMaxBufferLength: number; maxBufferSize: number }; startLoad: (p?: number) => void; recoverMediaError: () => void } | null>(null);
  const started = useRef(false);
  // Herstel: zelfde element, bron opnieuw koppelen en terug naar dezelfde plek (begrensd, nooit een lus).
  const [reloadKey, setReloadKey] = useState(0);
  const resumeAt = useRef(0);
  const budget = useRef(new HerstelBudget());
  const route = useRef({ src, gewisseld: false });
  if (route.current.src !== src) route.current = { src, gewisseld: false };
  const wisselRoute = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!active || paused) return;
    const video = ref.current;
    const timer = window.setTimeout(() => {
      if (activeNow.current && !pausedRef.current && video.readyState < 1 && !beeldRef.current) wisselRoute.current?.();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [active, paused, src, reloadKey]);

  // Buffergrootte meeschalen met de positie in de feed (hls.js leest de config live).
  useEffect(() => {
    const h = hlsRef.current;
    if (!h) return;
    const niveau = niveauVan((navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection);
    const plan = planVoor(active ? 0 : 1, niveau);
    h.config.maxBufferLength = plan.secs;
    h.config.maxMaxBufferLength = maxBufferSeconden(active ? 0 : 1, niveau);
    h.config.maxBufferSize = plan.bytes;
    if (active && !started.current) {
      started.current = true;
      h.startLoad(-1);
    }
  }, [active]);
  // Actief: zodra er ~4 s buffer is (of het kan doorspelen) mogen de buren gaan voorladen.
  useEffect(() => {
    const video = ref.current;
    if (!active || !video) return;
    resetReady();
    const check = () => {
      const b = video.buffered;
      const ahead = b.length ? b.end(b.length - 1) - video.currentTime : 0;
      if (video.readyState >= 4 || ahead >= 4) signalReady();
    };
    check();
    video.addEventListener("progress", check);
    video.addEventListener("canplaythrough", check);
    video.addEventListener("timeupdate", check);
    return () => {
      video.removeEventListener("progress", check);
      video.removeEventListener("canplaythrough", check);
      video.removeEventListener("timeupdate", check);
    };
  }, [active]);

  useEffect(() => {
    const video = ref.current;
    if (video) video.muted = muted;
  }, [muted]);
  useEffect(() => {
    ref.current.preload = active || preload ? "auto" : "metadata";
  }, [active, preload]);

  // Na herstel: na de metadata terug naar dezelfde tijd, en pas na die seek weer spelen.
  useEffect(() => {
    const video = ref.current;
    if (!video || !reloadKey) return;
    let gestart = false;
    let timer = 0;
    const start = () => {
      if (gestart) return;
      gestart = true;
      window.clearTimeout(timer);
      video.removeEventListener("seeked", start);
      if (activeNow.current && !pausedRef.current) speelRef.current();
    };
    const go = () => {
      const t = resumeAt.current;
      resumeAt.current = 0;
      if (t > 0 && Math.abs(video.currentTime - t) > 0.5) {
        try {
          seekOp.current = performance.now();
          video.addEventListener("seeked", start);
          timer = window.setTimeout(start, 2000);
          video.currentTime = t;
          return;
        } catch {
          /* negeer */
        }
      }
      start();
    };
    video.addEventListener("loadedmetadata", go, { once: true });
    return () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadedmetadata", go);
      video.removeEventListener("seeked", start);
    };
  }, [reloadKey]);

  const barStand = useRef({ tijd: 0, sinds: 0, loopt: false });
  const zetBar = useCallback((tijd: number, duur: number, loopt: boolean) => {
    barStand.current = { tijd, sinds: performance.now(), loopt };
    bar.set(tijd, duur, loopt);
  }, [bar.set]);

  useEffect(() => {
    const video = ref.current;
    if (!DEBUG || !video || !active) return;
    videoEvents.wis();
    balkTijden.set(video, () => {
      const stand = barStand.current;
      return stand.tijd + (stand.loopt ? (performance.now() - stand.sinds) / 1000 : 0);
    });
    const namen = ["waiting", "stalled", "playing", "pause", "suspend", "error", "emptied"];
    const luister = (e: Event) => debugEvent(e.type);
    namen.forEach((naam) => video.addEventListener(naam, luister));
    return () => { namen.forEach((naam) => video.removeEventListener(naam, luister)); balkTijden.delete(video); };
  }, [active]);

  // Eén budget voor alle waakhonden: max 2× per minuut en 4× per speler.
  const herstel = useCallback((video: HTMLVideoElement, now: number) => {
    if (!budget.current.probeer(now)) {
      debugEvent("herstel-op");
      return false;
    }
    debugEvent("herstel");
    diag.herladen++;
    resumeAt.current = video.currentTime;
    zetBeeld(false);
    try { video.pause(); } catch { /* negeer */ }
    setReloadKey((k) => k + 1);
    return true;
  }, [zetBeeld]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !active || paused) return;
    const stall = new Stall();
    let herstelSeek = false;
    const seekKlaar = () => { herstelSeek = false; };
    video.addEventListener("seeked", seekKlaar);
    const iv = window.setInterval(() => {
      const now = performance.now();
      if (herstelSeek && !video.seeking) herstelSeek = false;
      const stand = barStand.current;
      const balkTijd = stand.tijd + (stand.loopt ? (now - stand.sinds) / 1000 : 0);
      let bufferVooruit = 0;
      let bufferEinde: number | undefined;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= video.currentTime && video.buffered.end(i) > video.currentTime) {
          bufferEinde = video.buffered.end(i);
          bufferVooruit = bufferEinde - video.currentTime;
          break;
        }
      }
      const besluit = stall.tik({ now, currentTime: video.currentTime, paused: video.paused,
        hidden: document.hidden, ended: video.ended, seeking: video.seeking, herstelSeek, balkTijd,
        bufferVooruit, bufferEinde, readyState: video.readyState, networkState: video.networkState });
      if (besluit === "balk-stop") zetBar(video.currentTime, video.duration, false);
      if (besluit === "balk-sync") zetBar(video.currentTime, video.duration, true);
      if (besluit === "balk-stop" || besluit === "balk-sync" || besluit === "nudge" || besluit === "herlaad") debugEvent(besluit);
      if (besluit === "nudge") {
        diag.stil++;
        const h = hlsRef.current;
        h?.startLoad();
        if (h && video.error?.code === 3) h.recoverMediaError();
        let doel = video.currentTime + 0.01;
        for (let i = 0; i < video.buffered.length; i++) {
          if (video.buffered.start(i) > video.currentTime + 0.01) {
            doel = video.buffered.start(i);
            break;
          }
          if (video.buffered.end(i) > video.currentTime) break;
        }
        if (Number.isFinite(video.duration)) doel = Math.min(doel, Math.max(0, video.duration - 0.01));
        try {
          herstelSeek = true;
          seekOp.current = now;
          video.currentTime = doel;
          stall.herstelNaar(video.currentTime);
        } catch { herstelSeek = false; }
        video.play().catch(() => {});
      }
      if (besluit === "herlaad") herstel(video, now);
    }, 300);
    return () => {
      window.clearInterval(iv);
      video.removeEventListener("seeked", seekKlaar);
    };
  }, [active, paused, reloadKey, zetBar, herstel]);

  // Beeldteller per bron: rVFC telt gepresenteerde beelden (leidend zodra hij één keer vuurde), de
  // decodeerteller is terugval. Beide blijven aanwijzingen: een compositorfout kan onzichtbaar blijven.
  const frameStand = useRef<FrameStand>({ gepresenteerd: 0, gedecodeerd: 0, op: 0, mediaTijd: -1, rvfc: false, decode: false });
  useEffect(() => {
    const video = ref.current as VideoMetFrames;
    const g = gen.current;
    const stand: FrameStand = { gepresenteerd: 0, gedecodeerd: 0, op: performance.now(), mediaTijd: -1,
      rvfc: !!video.requestVideoFrameCallback, decode: decodeTeller(video) !== null };
    frameStand.current = stand;
    let h = 0;
    let iv = 0;
    if (stand.rvfc) {
      const cb = (_now: number, meta?: { mediaTime?: number }) => {
        if (!pool.eigenaars.actueel(slot, g)) return;
        stand.gepresenteerd++;
        stand.op = performance.now();
        stand.mediaTijd = meta?.mediaTime ?? -1;
        if (video.videoWidth > 0) zetBeeld(true);
        h = video.requestVideoFrameCallback!(cb);
      };
      h = video.requestVideoFrameCallback!(cb);
    }
    if (stand.decode) {
      // Teller van een vorige bron telt niet mee; een reset (bv. na load) geeft een nieuwe basis.
      let basis = decodeTeller(video) ?? 0;
      let decodeSinds = 0;
      let gemeld = false;
      iv = window.setInterval(() => {
        const n = decodeTeller(video);
        if (n === null || !pool.eigenaars.actueel(slot, g)) return;
        if (n < basis) basis = 0;
        const d = n - basis;
        if (d === stand.gedecodeerd) return;
        stand.gedecodeerd = d;
        if (!stand.rvfc || !stand.gepresenteerd) stand.op = performance.now();
        if (d <= 0 || !video.videoWidth) return;
        if (!stand.rvfc) zetBeeld(true);
        else if (!stand.gepresenteerd) {
          // rVFC zwijgt terwijl er gedecodeerd wordt: na 1,5 s toch tonen (en in de debug melden).
          decodeSinds ||= performance.now();
          if (performance.now() - decodeSinds >= 1500 && !video.paused) {
            if (!gemeld) debugEvent("rvfc-stil");
            gemeld = true;
            zetBeeld(true);
          }
        }
      }, 250);
    }
    // Geen enkele teller: dan het oude signaal (eerste beelddata met afmetingen).
    const toon = () => { if (!stand.rvfc && !stand.decode && video.videoWidth > 0) zetBeeld(true); };
    video.addEventListener("loadeddata", toon);
    video.addEventListener("playing", toon);
    if (DEBUG) frameTijden.set(video, () => ({ ...stand, gen: g }));
    return () => {
      if (h && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(h);
      window.clearInterval(iv);
      video.removeEventListener("loadeddata", toon);
      video.removeEventListener("playing", toon);
    };
  }, [kind, src, reloadKey, slot, pool, zetBeeld]);

  // Frame-waakhond: loopt de klok zonder nieuwe beelden, of komt er geen eerste beeld (ook bij breedte 0),
  // dan begrensd herstel op hetzelfde element. Pauze, seek, achtergrond en einde tellen niet.
  useEffect(() => {
    const video = ref.current;
    if (!video || !active || paused) return;
    const fg = new FrameGezondheid();
    const iv = window.setInterval(() => {
      const now = performance.now();
      const st = frameStand.current;
      const besluit = fg.tik({ now, currentTime: video.currentTime, paused: video.paused, hidden: document.hidden,
        seeking: video.seeking, ended: video.ended, seekRecent: now - seekOp.current < 1500,
        frames: frameTeller(st), bron: frameTellerBron(st), videoWidth: video.videoWidth, readyState: video.readyState });
      if (besluit === "ok") return;
      debugEvent(besluit);
      diag.vast++;
      if (DEBUG) console.log("[waakhond]", besluit, video.currentTime, v.titel);
      // Geen herstel meer over: de poster mag een beeld zonder framebewijs niet blijven afdekken.
      if (!herstel(video, now) && besluit === "geen-eerste-frame" && video.videoWidth > 0) zetBeeld(true);
    }, 500);
    return () => window.clearInterval(iv);
  }, [active, paused, reloadKey, v.titel, herstel, zetBeeld]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active && !paused) {
      speelRef.current();
      // Net gemount (bv. terug swipen): de bron komt soms pas na play() (hls.js laadt async) en dan blijft hij
      // stilstaan. Zodra er data is nog een keer starten.
      const kick = () => {
        if (activeNow.current && !pausedRef.current && video.paused) speelRef.current();
      };
      video.addEventListener("loadeddata", kick);
      video.addEventListener("canplay", kick);
      return () => {
        video.removeEventListener("loadeddata", kick);
        video.removeEventListener("canplay", kick);
      };
    } else {
      video.pause();
      if (!active) {
        try {
          video.currentTime = 0;
        } catch {
          /* nog geen metadata */
        }
      }
    }
  }, [active, paused]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let last = 0;
    const sync = () => zetBar(video.currentTime, video.duration, !video.paused && video.readyState > 2);
    const onTime = () => {
      if (video.currentTime !== last && (!barStand.current.loopt || video.currentTime + 0.4 < last)) sync();
      last = video.currentTime;
    };
    const onStop = () => zetBar(video.currentTime, video.duration, false);
    video.addEventListener("playing", sync);
    video.addEventListener("pause", onStop);
    video.addEventListener("waiting", onStop);
    video.addEventListener("stalled", onStop);
    video.addEventListener("seeked", sync);
    video.addEventListener("ratechange", sync);
    video.addEventListener("timeupdate", onTime);
    return () => {
      video.removeEventListener("playing", sync);
      video.removeEventListener("pause", onStop);
      video.removeEventListener("waiting", onStop);
      video.removeEventListener("stalled", onStop);
      video.removeEventListener("seeked", sync);
      video.removeEventListener("ratechange", sync);
      video.removeEventListener("timeupdate", onTime);
    };
  }, [zetBar]);

  // Bron koppelen als laatste effect: na plaatsing, inline-instellingen en alle listeners (HLS: native op
  // Safari/iOS, anders hls.js via onze proxy). De opruimfunctie staat bij de pool, zodat parkeren synchroon opruimt.
  useEffect(() => {
    const video = ref.current;
    const g = gen.current;
    if (!video || !pool.eigenaars.actueel(slot, g)) return;
    video.muted = mutedRef.current;
    video.playsInline = true;
    video.setAttribute("webkit-playsinline", "");
    delete video.dataset.mse;
    delete video.dataset.dumpertRoute;
    let destroyed = false;
    let recovered = false;
    let cancelWait = () => {};
    let hls: { destroy: () => void } | null = null;
    const fout = () => {
      if (destroyed || !pool.eigenaars.actueel(slot, g)) return;
      debugEvent(`fout ${video.error?.code ?? "?"}`);
      if (wisselRoute.current && !route.current.gewisseld) { wisselRoute.current(); if (route.current.gewisseld) return; }
      // Native HLS: eerst begrensd herstel; mp4 (en een op herstel uitgeputte stream) geeft op.
      if (kind === "hls" && herstel(video, performance.now())) return;
      onFail();
    };
    const opruimen = () => {
      destroyed = true;
      cancelWait();
      hlsRef.current = null;
      video.removeEventListener("error", fout);
      wisselRoute.current = null;
      maakBronvrij(video, hls);
      hls = null;
      zetBeeld(false);
    };
    pool.eigenaars.zetOpruim(slot, g, opruimen);
    const koppelNative = () => {
      delete video.dataset.mse;
      const dumpert = kind === "hls" && isDumpertBron(src);
      if (dumpert) {
        video.dataset.dumpertRoute = route.current.gewisseld ? "proxy" : "direct";
        wisselRoute.current = () => {
          if (destroyed || !pool.eigenaars.actueel(slot, g) || dumpertRoute({ src, nativeHls: true, fout: true, msSindsStart: 0, heeftFrame: false, alGewisseld: route.current.gewisseld }) !== "proxy" || route.current.gewisseld) return;
          route.current.gewisseld = true;
          video.dataset.dumpertRoute = "proxy";
          debugEvent("dumpert proxy");
          video.src = viaProxy(src);
          video.load();
          if (activeNow.current && !pausedRef.current) speelRef.current();
        };
      }
      video.addEventListener("error", fout);
      video.src = dumpert && route.current.gewisseld ? viaProxy(src) : src;
      video.load();
      if (activeNow.current && !pausedRef.current && !resumeAt.current) speelRef.current();
    };
    // Native HLS alleen op Apple (Safari/iOS). Chrome zegt sinds kort ook "maybe" op HLS, maar zijn eigen
    // speler blijft op Dumpert-streams vaak op 0:00 hangen; daar dus altijd hls.js (MSE) via onze proxy.
    const native = kind === "hls" && !!video.canPlayType("application/vnd.apple.mpegurl");
    const mse = typeof window !== "undefined" && ("MediaSource" in window || "ManagedMediaSource" in window);
    if (kind === "mp4" || gebruiktNativeHls(native, navigator.vendor || "", navigator.userAgent, mse)) {
      koppelNative();
      return () => { pool.eigenaars.ruimOp(slot, g); };
    }
    video.dataset.mse = "1";
    if (isDumpertBron(src)) video.dataset.dumpertRoute = "proxy";
    import("hls.js").then(({ default: Hls }) => {
      if (destroyed || !pool.eigenaars.actueel(slot, g)) return;
      if (!Hls.isSupported()) {
        if (native) return koppelNative();
        return onFail();
      }
      // De volgende speler buffert kort op het laagste startniveau; het actieve filmpje mag verder bufferen.
      const on = activeNow.current;
      const niveau = niveauVan((navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection);
      const plan = planVoor(on ? 0 : 1, niveau);
      const h = new Hls({
        enableWorker: true,
        startLevel: 0,
        capLevelToPlayerSize: true,
        startFragPrefetch: true,
        autoStartLoad: on || rankRef.current === 1,
        maxBufferLength: plan.secs,
        maxMaxBufferLength: maxBufferSeconden(on ? 0 : 1, niveau),
        maxBufferSize: plan.bytes,
        backBufferLength: 10,
        startPosition: resumeAt.current > 0 ? resumeAt.current : -1,
      });
      // Niet hoger dan 720p, en H.264 (avc1) als die er is: soepel decoderen op telefoons.
      h.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
        const lv = d.levels as { height?: number; videoCodec?: string }[];
        const avc = lv.some((l) => /avc1/i.test(l.videoCodec || ""));
        let cap = -1;
        lv.forEach((l, k) => {
          if ((l.height || 0) <= 720 && (!avc || /avc1/i.test(l.videoCodec || ""))) cap = k;
        });
        if (cap >= 0 && cap < lv.length - 1) h.autoLevelCapping = cap;
      });
      hls = h;
      hlsRef.current = h as unknown as typeof hlsRef.current;
      h.on(Hls.Events.ERROR, (_e, d) => {
        if (DEBUG) console.log("[hls]", v.titel, d.type, d.details, d.fatal);
        if (!d.fatal || destroyed) return;
        // Mediafout: eerst één keer herstellen (standaard hls.js-recept), pas daarna opgeven.
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
          recovered = true;
          h.recoverMediaError();
          if (activeNow.current && !pausedRef.current) video.play().catch(() => {});
          return;
        }
        onFail();
      });
      if (DEBUG) {
        h.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => console.log("[hls] level", v.titel, d.level));
        h.on(Hls.Events.BUFFER_FLUSHING, (_e, d) => console.log("[hls] flush", v.titel, d.startOffset, d.endOffset, d.type));
      }
      started.current = on || rankRef.current === 1;
      h.loadSource(viaProxy(src));
      h.attachMedia(video);
      if (!started.current) {
        cancelWait = whenReady(() => {
          if (destroyed || started.current) return;
          started.current = true;
          h.startLoad(-1);
        }, rankRef.current === 1 ? 0 : 350);
      }
    });
    return () => { pool.eigenaars.ruimOp(slot, g); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, src, onFail, reloadKey]);

  return <div ref={host} className="f-slot" />;
}
