import { useLayoutEffect, useRef, useState } from "react";
import { veiligeUrl } from "./url";
import { YT_ORIGIN, ytBericht, ytSpelerFout, ytLuister, ytOpdracht } from "./ytstart";

export function YouTubePrivacy({ geladen = false }: { geladen?: boolean }) {
  return <p>{geladen ? "Deze YouTube-speler maakt verbinding met Google. Daarbij worden" : "Na je klik maakt de YouTube-speler verbinding met Google en worden"} gegevens zoals je IP-adres en de paginaverwijzing gedeeld. {geladen ? "Bij afspelen gelden de" : "Je gaat akkoord met de"} <a href={veiligeUrl("https://www.youtube.com/t/terms")} target="_blank" rel="noopener noreferrer">YouTube-voorwaarden</a>. Lees het <a href={veiligeUrl("https://policies.google.com/privacy")} target="_blank" rel="noopener noreferrer">privacybeleid van Google</a>.</p>;
}

export function YouTubeTerugval({ id, focus = false, feed = false }: { id: string; focus?: boolean; feed?: boolean }) {
  const link = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    if (focus) link.current?.focus();
  }, [focus]);
  return <div className="youtube-terugval">
    <p role="status">Dit filmpje kan hier niet worden afgespeeld. Soms staat YouTube alleen afspelen op zijn eigen site toe, bijvoorbeeld bij een leeftijdsgrens.</p>
    <a ref={link} className={feed ? "f-btn" : undefined} href={veiligeUrl(`https://www.youtube.com/watch?v=${id}`)} target="_blank" rel="noopener noreferrer">Bekijk op YouTube</a>
  </div>;
}

export function YouTubeSpeler({ id, titel, automatisch = false, onFout }: { id: string; titel: string; automatisch?: boolean; onFout?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [fout, setFout] = useState(false);
  const [src] = useState(() => {
    const params = new URLSearchParams({ enablejsapi: "1", origin: window.location.origin });
    if (automatisch) {
      params.set("autoplay", "1");
      params.set("playsinline", "1");
    }
    return `${YT_ORIGIN}/embed/${id}?${params}`;
  });
  const timer = useRef<number>();
  const stop = () => window.clearInterval(timer.current);
  useLayoutEffect(() => {
    if (fout) return;
    const bijBericht = (e: MessageEvent) => {
      const d = ytBericht(e, frame.current);
      if (d?.event === "onReady") {
        stop();
        ytOpdracht(frame.current?.contentWindow, "addEventListener", ["onError"]);
      } else if (d?.event === "onError" && ytSpelerFout(d.info)) { setFout(true); onFout?.(); }
    };
    window.addEventListener("message", bijBericht);
    frame.current?.focus({ preventScroll: true });
    return () => {
      stop();
      window.removeEventListener("message", bijBericht);
    };
  }, [fout]);
  if (fout) return <YouTubeTerugval id={id} focus />;
  return <iframe ref={frame} src={src} title={titel}
    style={{ display: "block", width: "100%", aspectRatio: "16/9", minHeight: 200, border: 0 }}
    allow={`${automatisch ? "autoplay; " : ""}encrypted-media; picture-in-picture; fullscreen`}
    allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
    onLoad={() => {
      // De luisterhanddruk kan nodig zijn om onReady en onError te ontvangen.
      stop();
      const luister = () => ytLuister(frame.current?.contentWindow, id);
      luister();
      let pogingen = 1;
      timer.current = window.setInterval(() => {
        luister();
        if (++pogingen >= 10) stop();
      }, 250);
    }} />;
}
