# Bronlinkmeting (#1469)

Leg de gecontroleerde selectie en de uitkomsten vast in een lokaal JSON-bestand met `items` en `resultaten`. `items` bevat per bericht `bronnen`, met per bron een `href`. Geef voor elke geldige HTTP(S)-link zonder gebruikersgegevens, in bericht- en bronvolgorde, precies één uitslag: `werkend`, `niet-werkend` of `onbekend`. Ongeldige links krijgen geen uitslag. Gebruik geen gevoelige gegevens in het bestand.

Voer uit: `node scripts/meet-bronlinks.mjs pad/naar/meting.json`. De uitvoer telt berichten met minstens één werkende link, berichten zonder werkende of onbekende link, en berichten met een onbekende uitkomst maar geen werkende link. Het percentage gebruikt alle berichten als noemer; bij een lege selectie is het onbekend. Ontbrekende, extra of ongeldige uitslagen geven een fout.

De tool doet zelf geen netwerkverzoeken. Controleer de links afzonderlijk en leg methode, tijdstip, selectie en resultaten vast. Een HTTP-fout zoals 403, een timeout of een geblokkeerde controle bewijst niet dat een lezer de bron niet kan openen: registreer zulke gevallen als onbekend en onderzoek ze handmatig. Een succesvolle respons bewijst op zichzelf niet dat het artikel inhoudelijk klopt. Herhaal de meting; deze telling alleen toont de 100%-doelstelling niet aan.
