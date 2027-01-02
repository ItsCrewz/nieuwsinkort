# Bronrechten

Leg pas na vaststelling van de rechten een expliciete uitzondering vast. Uitgeversbeelden en Instagram gebruiken `src/bronrechten.ts`. Voor artikeltekst via Jina gebruikt de Worker een eigen lijst:

- `beeld`: exacte host van het beeld; de bestaande veiligheidsallowlist en padcontroles blijven gelden, ook bij redirects.
- Jina: exacte artikelhost in [`worker/src/jina-hosts.ts`](../worker/src/jina-hosts.ts). De lege lijst `bronrechten.jina` in de gedeelde configuratie heeft geen invloed op deze Worker-route.
- `instagram`: exacte accountnaam in kleine letters.

Een technische vermelding in een lijst geeft op zichzelf geen uitgeverstoestemming. Een gedeelde beeldhost mag alleen worden ingeschakeld als de rechten voor alle beelden die via die host kunnen worden opgevraagd vastliggen. Na een wijziging zijn nieuwe builds van zowel Worker als Pages nodig. Eerder gecacheerde proxybeelden worden vóór het lezen van de cache op rechten gecontroleerd.

## Uitgeversbeelden weer aan (25-12-2026)

Op uitdrukkelijk besluit van Joey staan de actieve beeldhosts van de geconfigureerde nieuwsbronnen weer in `bronrechten.beeld`. `instagram` blijft leeg. Een host in `bronrechten.beeld` is voldoende voor `fotos()` (frontend) en voor `berichthtml`. De proxy `/media/beeld/...` laat een host alleen door als hij **ook** op de veiligheidsallowlist in `src/beeldhost.ts` staat; hosts die daar niet op staan laden rechtstreeks (CSP `img-src https:`).

## Jina in de Worker

De Worker-lijst bevat twaalf exacte hosts op basis van het technische besluit van 25 december 2026. De [toets van de bronvoorwaarden](artikeltekst-1604.md#toets-voor-de-bestaande-jina-hosts) legt vast waar toestemming voor uitbreiding ontbreekt of nog onbekend is. Voor wijziging van de Jina-route gelden die voorwaarden en Joeys akkoord waar vereist.
