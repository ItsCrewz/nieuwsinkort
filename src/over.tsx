import { veiligeUrl } from "./url";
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
      <p>Vragen, tips of een fout gezien? Ga naar <a href="/contact">contact</a>.</p>
      <h2>Privacy</h2>
      <p>We gebruiken geen trackingcookies. Voor video's bij artikelen gebruiken we YouTube API Services. We halen openbare titels, kanaalnamen, publicatiedata en videolinks op, zonder gebruikersaccounts of kijkgeschiedenis. Deze gegevens worden uiterlijk binnen 30 dagen ververst of verwijderd en niet met AI samengevat.</p>
      <p>De YouTube-speler wordt bij artikelen pas na je toestemming geladen. Daarna ontvangt Google onder meer je IP-adres en de paginaverwijzing en kan de speler gegevens op je apparaat verwerken. Door de speler te laden ga je akkoord met de <a href={veiligeUrl("https://www.youtube.com/t/terms")}>YouTube-voorwaarden</a>. Lees het <a href={veiligeUrl("https://policies.google.com/privacy")}>privacybeleid van Google</a>. Je kunt ook alleen de originele videolink openen.</p>
      <OnderNavigatie />
      <p className="over-terug"><a className="textbtn" href="/">Naar Nieuws in het kort</a></p>
    </article>
  );
}
