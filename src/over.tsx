import OnderNavigatie from "./ondernavigatie";

export default function OverPagina() {
  return (
    <article className="over">
      <h1 className="kop">Over Nieuws in het kort</h1>
      <h2>Wat is dit?</h2>
      <p>Nieuws in het kort geeft korte samenvattingen van Nederlands nieuws, zodat je snel ziet wat er speelt.</p>
      <h2>Hoe werkt het?</h2>
      <p>De berichten worden automatisch verzameld uit openbare bronnen. Berichten over hetzelfde onderwerp worden bij elkaar gezet en met AI samengevat. Bij elk bericht staat een link naar de originele bron.</p>
      <h2>Welke bronnen?</h2>
      <p>We gebruiken openbare nieuwsfeeds van Nederlandse en buitenlandse media. Het volledige overzicht staat in de <a href="/bronnen.json">bronnenlijst</a>.</p>
      <h2>Fouten en correcties</h2>
      <p>AI kan fouten maken. Bij twijfel geldt altijd de originele bron. Een bewaarde samenvatting wordt niet opnieuw gemaakt als de bron later wordt aangepast; de originele bron is daarom altijd leidend.</p>
      <h2>Privacy</h2>
      <p>We gebruiken geen trackingcookies.</p>
      <OnderNavigatie />
      <p className="over-terug"><a className="textbtn" href="/">Naar Nieuws in het kort</a></p>
    </article>
  );
}
