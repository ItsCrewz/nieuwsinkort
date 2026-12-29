# YouTube-video's bij artikelen (#1573)

Joey koos op 29 december 2026 om 09:17 CET voor de officiële YouTube Data API v3 met de gewone YouTube-embedspeler. Deze route vervangt de niet gepubliceerde RSS-bronvideo-embeds uit de eerdere PR. De uniforme layout, Bewaard en de publicatiecontrole van Prioriteit 1 blijven behouden.

## API en RSS

De Worker maakt een aparte lijst `artikelVideos`. Die bevat uitsluitend API-records, zonder beschrijvingen, thumbnails, transcripties, downloads of AI-samenvattingen. De artikelweergave gebruikt nooit `filmpjes` of RSS-bronvideo's als embedkandidaten. Bestaande verwijzingen naar videopagina's van uitgevers blijven gewone links.

Alle 37 bestaande YouTube-kanalen blijven bestaan voor de Filmpjes-tab: de 26 kanalen in `YT_NIEUWS` en de kanaalfeeds in `bronnen.json` leveren samen 37 unieke kanaal-ID's op. De RSS-configuratie, verwerking en bestaande Filmpjes-spelers worden niet gewijzigd. De API neemt alleen de kandidaten voor artikelembeds over.

`channels.list` vraagt gebundeld de uploads-playlists op (maximaal 40 kanalen in deze implementatie). De IDs worden na 29 dagen ververst en uiterlijk na 30 dagen verwijderd. Elke twee uur volgt per kanaal één `playlistItems.list` met maximaal vijf uploads, zonder paginering. `videos.list` haalt per maximaal 50 unieke video's de originele titel, kanaalnaam en publicatiedatum op en controleert `embeddable`, `privacyStatus` en `madeForKids`. Alleen openbare, expliciet insluitbare video's die niet voor kinderen zijn gemarkeerd worden kandidaat. De strenge matching blijft leidend (ook op volgorde van deelnemers; bij strafzaken mag de titel niets noemen dat niet in de artikeltekst staat); zonder voldoende bewijs verschijnt geen video.

## Quotum en gelijktijdigheid

Alle calls kosten één unit. Voor 37 kanalen bij 12 volledige rondes per dag:

- Playlists: 37 × 12 = **444 units/dag**, 4,44% van 10.000.
- Maximaal 37 × 5 = 185 unieke video's per ronde; ceil(185 / 50) = 4 `videos.list`-calls. 4 × 12 = **48 units/dag**.
- Samen maximaal **492 units/dag**, 4,92%; minder bij minder unieke uploads.
- Een koude kanaalcache kost één gebundelde `channels.list`: **493 units** op zo'n dag. Na 29 dagen kost de verversing opnieuw één unit. Ontbrekende kanaalresultaten kunnen latere extra calls veroorzaken; die vallen onder dezelfde harde limiet.

De bestaande `Budget`-DO, instantie `dag`, voert hooguit één ronde tegelijk uit, buiten de budgetmutex, zodat samenvattingen niet wachten. De uurrun wacht wel op de ronde en publiceert de nieuwe video's meteen; gelijktijdige aanroepen delen die ronde. Na de eerste playlist lopen er hooguit zes calls tegelijk en na 30 seconden start geen nieuwe call meer. Een afgebroken ronde mag direct opnieuw, binnen dezelfde daglimiet. Hij reserveert elke unit duurzaam vóór de fetch, ook bij fouten en time-outs. De teller en stopmarkering staan uitsluitend in DO-opslag, niet in eventually consistent KV. De limiet is **600 units per dag** (6% van het standaardquotum), met reset op middernacht `America/Los_Angeles`, inclusief zomer-/wintertijd. Een 403 of API-quotumfout stopt alle verdere calls tot de volgende quotumdag. Andere fouten stoppen de ronde; een volgende poging volgt op zijn vroegst na twee uur. Geforceerde uurruns omzeilen dit niet. De grens geldt voor deze API-client; ander gebruik van hetzelfde Google-project deelt het externe quotum.

Maximaal 40 playlists + 4 videocontroles + 1 kanaalcall = **45 subrequests per API-DO-aanroep**, binnen de Workers Free-limiet van 50. Er is geen nieuwe binding, DO-migratie, cron of periodieke KV-schrijver.

## Secret en terugval

Alleen Worker-secret **`YOUTUBE_API_KEY` op `nieuwsinkort-uur`** is nodig. Dezelfde Worker-omgeving levert hem aan de bestaande Budget-DO. Geen OAuth, Pages-secret of extra secret. Ontbreekt de sleutel of de binding, dan blijft `artikelVideos` leeg zonder de uurrun te laten mislukken. De Filmpjes-tab houdt zijn bestaande RSS-pad. De secret is niet gezet; deze wijziging is niet gedeployd.

De sleutel blijft op de server. API-URL's, responsebodies en foutobjecten worden niet gelogd. De tests gebruiken uitsluitend lokale mocks met herkenbare testwaarden; er zijn geen echte API-verzoeken met een sleutel uitgevoerd.

## Bewaartermijn en speler

Videometadata worden ongeveer elke twee uur vervangen; private, verwijderde en niet-insluitbare video's vallen bij een geslaagde verversing weg. Bij fouten mogen uitsluitend nog geen 30 dagen oude records terugkomen. Een alarm op de Budget-DO ruimt metadata op, ook zonder volgende uurrun. KV `uur` en `data-vooraf` krijgen geen vervaltijd, zodat artikelen nooit door videometadata verdwijnen. Zolang de uurrun draait, vervangt de normale publicatie de lijst. Staat hij stil, dan haalt het alarm na 29 dagen de video's uit `uur` en verwijdert het de afgeleide kopie `data-vooraf` (eenmalig, geen periodieke write). De server en artikelcomponent filteren vervallen records opnieuw. Offline-opslag en bewaarde artikelen slaan geen API-records op.

De originele titel is een link naar YouTube, met kanaalnaam en zichtbaar klikbaar YouTube-icoon. Pas na toestemming wordt `youtube-nocookie.com/embed/VIDEO_ID` geladen. Geen `modestbranding`, autoplay, eigen thumbnail, videoproxy of download. De speler heeft zichtbare YouTube-branding, minstens 200 px hoogte en een gewone origin-Referer. De toestemmingsmelding en de Over-pagina verwijzen naar de YouTube-voorwaarden en het privacybeleid van Google.

## Officiële referenties

- [channels.list](https://developers.google.com/youtube/data/reference/rest/v3/channels/list)
- [playlistItems.list](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)
- [videos.list](https://developers.google.com/youtube/data/reference/rest/v3/videos/list)
- [Developer Policies](https://developers.google.com/youtube/terms/developer-policies)
- [Standaard embedspeler](https://developers.google.com/youtube/player_parameters)
