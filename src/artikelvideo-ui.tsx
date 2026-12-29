// Alleen na toestemming wordt de gewone YouTube-speler geladen. Geen losse thumbnails.
import { useEffect, useState } from "react";
import type { Item } from "./types";
import { veiligeUrl } from "./url";
import { vindVideo } from "./artikelvideo";
import { verseYoutube, YOUTUBE_MAX_LEEFTIJD, type ArtikelYoutube } from "./youtube-api";

export function ArtikelVideo({ item, filmpjes }: { item: Item; filmpjes?: ArtikelYoutube[] }) {
  const [nu, setNu] = useState(Date.now);
  const [toestemming, setToestemming] = useState<string>();
  const film = vindVideo(item, verseYoutube(filmpjes, Math.max(nu, Date.now())));
  const einde = film ? film.opgehaald + YOUTUBE_MAX_LEEFTIJD : 0;
  useEffect(() => {
    if (!einde) return;
    const timer = setTimeout(() => setNu(Date.now()), Math.max(0, Math.min(2147483647, einde - Date.now())));
    return () => clearTimeout(timer);
  }, [einde, nu]);
  if (!film) return null;
  const id = film.href.slice(-11);
  return <section className="d-sec" aria-label="YouTube-video bij dit bericht">
    <h2 className="d-h">Video bij dit bericht</h2>
    <p><a href={veiligeUrl(film.href)} target="_blank" rel="noopener noreferrer">
      <svg width="28" height="20" viewBox="0 0 28 20" aria-label="YouTube" role="img" style={{ verticalAlign: "middle" }}><rect width="28" height="20" rx="5" fill="#f00" /><path d="M11 5v10l9-5z" fill="#fff" /></svg>{" "}{film.titel}
    </a>{" · "}{film.kanaal}</p>
    {toestemming === film.href ? <iframe key={film.href} src={`https://www.youtube-nocookie.com/embed/${id}`} title={film.titel}
      style={{ width: "100%", aspectRatio: "16/9", minHeight: 200, border: 0 }}
      allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      : <><p>Na je klik maakt de YouTube-speler verbinding met Google en worden gegevens zoals je IP-adres en de paginaverwijzing gedeeld. Je gaat akkoord met de <a href={veiligeUrl("https://www.youtube.com/t/terms")} target="_blank" rel="noopener noreferrer">YouTube-voorwaarden</a>. Lees het <a href={veiligeUrl("https://policies.google.com/privacy")} target="_blank" rel="noopener noreferrer">privacybeleid van Google</a>.</p>
        <button type="button" className="btn" onClick={() => setToestemming(film.href)}>YouTube-video laden</button></>}
  </section>;
}
