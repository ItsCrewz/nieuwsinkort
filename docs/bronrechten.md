# Bronrechten

Uitgeversbeelden via de beeldproxy, artikeltekst via Jina en Instagram-scraping staan standaard uit. Leg pas na vaststelling van de rechten een expliciete uitzondering vast in `src/bronrechten.ts`:

- `beeld`: exacte host van het beeld; de bestaande veiligheidsallowlist en padcontroles blijven gelden, ook bij redirects.
- `jina`: exacte host van de artikelbron.
- `instagram`: exacte accountnaam in kleine letters.

Een lege lijst geeft geen toestemming. Een gedeelde beeldhost mag alleen worden ingeschakeld als de rechten voor alle beelden die via die host kunnen worden opgevraagd vastliggen. Na een wijziging zijn nieuwe builds van zowel Worker als Pages nodig. Eerder gecacheerde proxybeelden worden vóór het lezen van de cache op rechten gecontroleerd.

## Uitgeversbeelden weer aan (25-12-2026)

Op uitdrukkelijk besluit van Joey staan de actieve beeldhosts van de geconfigureerde nieuwsbronnen weer in `bronrechten.beeld`. `jina` en `instagram` blijven leeg. Een host in `bronrechten.beeld` is voldoende voor `fotos()` (frontend) en voor `berichthtml`. De proxy `/media/beeld/...` laat een host alleen door als hij **ook** op de veiligheidsallowlist in `src/beeldhost.ts` staat; hosts die daar niet op staan laden rechtstreeks (CSP `img-src https:`).

## Artikeltekst zonder leesdienst (28-12-2026)

De Worker haalt geen artikeltekst meer op via r.jina.ai. Directe artikelverzoeken controleren robots.txt, TDM-voorbehouden, betaalmuren en cookiemuren. Uitgevers waarvan de tekst niet gebruikt mag worden staan in GEEN_TEKST in src/brontoegang.ts.

Is een bron geblokkeerd, betaald of niet toegestaan, dan zoekt de Worker hetzelfde nieuws in de andere feeds. Primaire bronnen (Rijksoverheid, politie, veiligheidsregio's, gemeenten, rechtspraak, CBS, KNMI en persberichten) gaan voor. De AI krijgt alleen toegestane tekst; de geblokkeerde uitgever blijft als link (alleenLink: true). Zonder toegestane bron toont de site "Nieuwsbericht van <uitgever>" en de link "Lees bij <uitgever>".

### Meting

De Runner bewaart zeven dagen aan tellingen onder bronterugval-meting in Durable Object-opslag. Lees ze uit via https://nieuwsinkort.nl/data.json, veld bronterugval:

- dagen["JJJJ-MM-DD"].geblokkeerd: unieke geblokkeerde berichten op die dag (Nederlandse tijd);
- samenvatting: daarvan met een samenvatting op basis van een toegestane bron;
- leesBij: daarvan alleen als verwijzing naar de uitgever;
- wachtend: nog niet gepubliceerd;
- totaal: som over de bewaarde dagen.

Per bericht telt de laatste uitkomst van die dag. Tel na drie volledige dagen de betreffende dagwaarden op.
