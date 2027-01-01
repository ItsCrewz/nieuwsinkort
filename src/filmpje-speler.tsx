import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Video } from "./types";
import { playerFor, youtubeId } from "./videosoort";
import { veiligeUrl } from "./url";
import { gebruiktNativeHls } from "./videopool";
import { YouTubePrivacy, YouTubeSpeler } from "./youtube-speler";
import { filmreis } from "./filmreis";
import { maakSluiter, type SluitVideoBijTerug } from "./feedsluiten";
import { rustig } from "./beweging";

export function FilmpjeSpeler({ v, gestart, onStart, onClose, opener, sluitVideoBijTerug }: {
  v: Video; gestart: boolean; onStart: () => void; onClose: () => void; opener: HTMLElement | null;
  sluitVideoBijTerug?: { current: SluitVideoBijTerug | undefined };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const reis = useRef<ReturnType<typeof filmreis>>();
  const stopWachten = useRef<() => void>();
  const startSluiten = useRef<() => Promise<unknown> | false>();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [sluiter] = useState(() => maakSluiter({ rustig, start: () => startSluiten.current?.(), onClose: () => onCloseRef.current() }));
  const speler = playerFor(v);
  const [ytFout, setYtFout] = useState(false);
  const yt = speler?.kind === "youtube" ? youtubeId(speler.src) : null;
  useLayoutEffect(() => {
    const dialoog = ref.current;
    if (!dialoog) return;
    dialoog.showModal();
    const doel = dialoog.querySelector<HTMLIFrameElement | HTMLVideoElement>("iframe, video");
    const open = () => {
      reis.current = filmreis(dialoog, doel, opener?.closest(".vcard")?.querySelector<HTMLImageElement>(".vthumb img"));
    };
    // De intrinsieke verhouding bepaalt ook de positie van de gecentreerde dialoog.
    if (opener && !rustig() && doel && "videoWidth" in doel && !doel.videoWidth) {
      doel.addEventListener("loadedmetadata", open, { once: true });
      stopWachten.current = () => doel.removeEventListener("loadedmetadata", open);
    } else open();
    return () => {
      stopWachten.current?.();
      sluiter.ontkoppel();
      reis.current?.opruimen();
      dialoog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener, sluiter]);
  useLayoutEffect(() => {
    if (!sluitVideoBijTerug) return;
    sluitVideoBijTerug.current = (klaar) => {
      sluiter.sluit(klaar);
      return () => {
        sluiter.opruimen();
        reis.current?.opruimen();
      };
    };
    return () => { sluitVideoBijTerug.current = undefined; };
  }, [sluiter, sluitVideoBijTerug]);
  useLayoutEffect(() => {
    ref.current?.querySelector<HTMLElement>("iframe, video, .filmpje-start")?.focus({ preventScroll: true });
  }, [gestart]);
  startSluiten.current = () => {
    stopWachten.current?.();
    reis.current?.opruimen();
    const dialoog = ref.current;
    const doel = dialoog?.querySelector<HTMLIFrameElement | HTMLVideoElement>("iframe, video");
    reis.current = doel && "videoWidth" in doel && !doel.videoWidth ? undefined :
      filmreis(dialoog, doel, opener?.closest(".vcard")?.querySelector<HTMLImageElement>(".vthumb img"), true);
    return reis.current?.klaar ?? false;
  };
  const sluit = () => sluiter.sluit();
  return <dialog ref={ref} className="filmpje-dialoog" aria-labelledby="filmpje-titel" onCancel={(e) => {
    e.preventDefault();
    sluit();
  }}>
    <header>
      <h2 id="filmpje-titel">{v.titel}</h2>
      <button type="button" className="textbtn" onClick={sluit}>Sluiten</button>
    </header>
    {!speler ? <BronTerugval v={v} /> : gestart ? yt ? (
      <><YouTubeSpeler id={yt} titel={v.titel} automatisch onFout={() => setYtFout(true)} />{!ytFout && <YouTubePrivacy geladen />}</>
    ) : <NativeFilmpje v={v} src={speler.src} hls={speler.kind === "hls"} /> : (
      <>
        {yt && <YouTubePrivacy />}
        <button type="button" className="btn filmpje-start" onClick={onStart} aria-label={`Speel af: ${v.titel}`}>Afspelen</button>
      </>
    )}
  </dialog>;
}

function BronTerugval({ v }: { v: Video }) {
  return <p>Dit filmpje kan hier niet worden afgespeeld. <a href={veiligeUrl(v.href)} target="_blank" rel="noopener noreferrer">Bekijk bij {v.bron}</a>.</p>;
}

function NativeFilmpje({ v, src, hls }: { v: Video; src: string; hls: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [fout, setFout] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let gestopt = false;
    let ruimOp: (() => void) | undefined;
    const native = !!video.canPlayType("application/vnd.apple.mpegurl");
    const mse = "MediaSource" in window || "ManagedMediaSource" in window;
    if (!hls || gebruiktNativeHls(native, navigator.vendor, navigator.userAgent, mse)) video.src = src;
    else import("hls.js").then(({ default: Hls }) => {
      if (gestopt) return;
      if (!Hls.isSupported()) {
        if (native) video.src = src;
        else setFout(true);
        return;
      }
      const speler = new Hls({ capLevelToPlayerSize: true });
      ruimOp = () => speler.destroy();
      speler.on(Hls.Events.ERROR, (_e, melding) => { if (melding.fatal) setFout(true); });
      speler.loadSource(src);
      speler.attachMedia(video);
    }).catch(() => { if (!gestopt) setFout(true); });
    return () => {
      gestopt = true;
      ruimOp?.();
      video.removeAttribute("src");
      video.load();
    };
  }, [fout, src, hls]);
  return fout ? <BronTerugval v={v} /> : <video ref={ref} controls autoPlay playsInline aria-label={v.titel} onError={() => setFout(true)} />;
}
