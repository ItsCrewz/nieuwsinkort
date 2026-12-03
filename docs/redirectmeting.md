# Redirectbestemming meten

Bewaar onafhankelijke HTTP-controles met automatisch volgen uitgeschakeld. Leg het gecontroleerde HTTP-adres vast als `adres` en per controle `status` en `locatie` (de Location-header). Gebruik `null` voor een onbekende status of ontbrekende locatie. De controles moeten hetzelfde adres betreffen; bewaar ook tijdstippen, locaties en de ruwe meetgegevens buiten dit bestand.

Voer `node scripts/meet-redirects.mjs meetpunten.json` uit op een JSON-object met `adres` en `meetpunten`. Een controle is juist als de status 301 is en de opgeloste locatie precies overeenkomt met hetzelfde adres op HTTPS, inclusief pad en query. Een andere status of bestemming is onjuist. Een onbekende status of een 301 zonder locatie is onbekend. Relatieve locaties worden tegen het HTTP-adres opgelost. Ongeldige invoer wordt geweigerd.

De telling voert geen netwerkcontrole uit en bewijst geen beschikbaarheid, inhoud of continue werking. Het controleert niet of een andere HTTPS-bestemming ook acceptabel is; beoordeel die afzonderlijk.
