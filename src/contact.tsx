import OnderNavigatie from "./ondernavigatie";
import { veiligeUrl } from "./url";

// Stijl in de lazy chunk: de kritieke CSS zit aan zijn budget.
const STIJL = ".contact-formulier{width:100%;height:1180px;border:1px solid var(--line);border-radius:var(--rad2);background:#fff;color-scheme:light}@media (min-width:600px){.contact-formulier{height:1040px}}";

const FORMULIER = "https://docs.google.com/forms/d/e/1FAIpQLScp5dQwn8jcWi-K7hHf-Nh53JWNoMmz71sa6x97FXykHiO1MQ/viewform";

export default function ContactPagina() {
  return (
    <article className="over">
      <h1 className="kop">Contact</h1>
      <p>Heb je een vraag, een tip of zie je een fout in een bericht? Laat het weten via het formulier.</p>
      {/* Cross-origin iframes melden geen laadfouten: de link staat er daarom altijd. */}
      <p>Zie je het formulier niet? <a href={veiligeUrl(FORMULIER)} target="_blank" rel="noopener noreferrer">Open het formulier</a></p>
      <style>{STIJL}</style>
      <iframe className="contact-formulier" src={`${FORMULIER}?embedded=true`} title="Contactformulier van Nieuws in het kort" loading="lazy" />
      <OnderNavigatie />
      <p className="over-terug"><a className="textbtn" href="/">Naar Nieuws in het kort</a></p>
    </article>
  );
}
