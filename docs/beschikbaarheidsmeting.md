# HTTP-beschikbaarheid meten

Gebruik een onafhankelijke externe uptimecheck voor HTTP en HTTPS en bewaar per gelijktijdig meetpunt het tijdstip als uniek eindig Unix-tijdstip in milliseconden en de afzonderlijke HTTP-statuscodes. Leg een ontbrekende of niet betrouwbaar vastgestelde uitslag vast als `null`; registreer een netwerkfout niet als succesvolle status. Voorbeeld:

```json
[{"tijd": 1730000000000, "https": 200, "http": 301}, {"tijd": 1730000060000, "https": null, "http": 500}]
```

Draai `node scripts/meet-beschikbaarheid.mjs meetpunten.json`. HTTPS-status 200–399 telt als bereikbaar, andere statuscodes als onbereikbaar. Controleer daarnaast apart of HTTP een 301 geeft; controleer de bestemming van die redirect en de inhoud van HTTPS afzonderlijk, want deze telling doet dat niet. Schakel automatisch volgen van redirects uit bij de HTTP-controle. Dubbele tijdstippen en ongeldige statussen worden geweigerd.

Het percentage is het aandeel bereikbare HTTPS-controles onder de bekende HTTPS-statussen, niet een tijdgewogen beschikbaarheidspercentage. Onbekende uitslagen staan apart en een lege noemer geeft `null`. Bewaar ook meetperiode, interval, locatie, configuratie en ruwe controles. De telling bewijst geen 99,9% continue beschikbaarheid en onbekende meetpunten mogen niet als geslaagd worden beschouwd. Voor het auditdoel zijn een voldoende lange externe meting, een passende tijdgewogen methode en verificatie van de redirect nodig; dit hulpmiddel voert geen controles uit.

De bestemming van opgeslagen 301-controles kan afzonderlijk worden beoordeeld met de offline tool in [redirectmeting](redirectmeting.md).

De grenzen behandelen alle onbekende HTTPS-controles respectievelijk als mislukt en als geslaagd. Ze gelden alleen voor het aandeel controles in deze steekproef; ook de ondergrens bewijst geen tijdgewogen of continue beschikbaarheid. Bij een lege reeks zijn beide grenzen onbekend (`null`).
