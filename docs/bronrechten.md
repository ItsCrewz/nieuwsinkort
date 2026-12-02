# Bronrechten

Uitgeversbeelden via de beeldproxy, artikeltekst via Jina en Instagram-scraping staan standaard uit. Leg pas na vaststelling van de rechten een expliciete uitzondering vast in `src/bronrechten.ts`:

- `beeld`: exacte host van het beeld; de bestaande veiligheidsallowlist en padcontroles blijven gelden, ook bij redirects.
- `jina`: exacte host van de artikelbron.
- `instagram`: exacte accountnaam in kleine letters.

Een lege lijst geeft geen toestemming. Een gedeelde beeldhost mag alleen worden ingeschakeld als de rechten voor alle beelden die via die host kunnen worden opgevraagd vastliggen. Na een wijziging zijn nieuwe builds van zowel Worker als Pages nodig. Eerder gecacheerde proxybeelden worden vóór het lezen van de cache op rechten gecontroleerd.
