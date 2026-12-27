# Aanvullende architectuurdetails

Onderdeel van de [architectuur](architectuur.md).

## AI-aanbieders

De uur-Worker gebruikt een uitbreidbare keten van tekstmodellen met Groq en daarna Mistral als fallback en per model conservatieve UTC-dag- en minuutlimieten. Mistral heeft daarnaast een UTC-maandlimiet, instelbaar via `MISTRAL_MAAND_TOKENS`, en minimaal 1,1 s tussen verzoeken (`MISTRAL_TUSSENPOOS_MS`); bij timeout of HTTP 5xx volgt maximaal één herpoging; bij 429 volgt direct het volgende model. Lees verder geeft Groq voorrang. De bestaande Workers AI-budgettrappen blijven gelden. Zie [AI-aanbieders en secrets](ai-aanbieders.md).

### Taboverzichten (#134)

De uurdata bevat optioneel `tab_samenvatting`, met per rubriekcode `tekst`, `ai`, `bron` en `gegenereerd`. Home gebruikt de bestaande `dag_samenvatting`. De Worker gebruikt uur- en routineartikelen en bewaart succesvolle AI-teksten met een volgordeonafhankelijke inhoudshash maximaal zeven dagen in de bestaande KV onder `tabsam:<tab>:laatste`. Bij wijzigingen blijft de vorige tekst minstens zes uur staan; voor AI worden maximaal tien korte berichten gebruikt. Bij cachemissers zonder AI ontstaat extractieve tekst; die wordt niet gecachet zodat een volgende run AI kan proberen. Filmpjes en Dumpert krijgen geen overzicht. Oude data zonder dit veld toont geen taboverzicht. Bij het samenvoegen in `merge` (`src/dagdata.ts`) wint per rubriek de tekst van de recentste bron (uurdata of routine, naar `gegenereerd`); een rubriek die daar ontbreekt valt terug op de andere bron (#733).

### Uitval van bronnen

De uur-Worker isoleert bronverzoeken en fetcherbatches; een fetcherbatch krijgt maximaal 180 seconden. Een geslaagde nieuwsfeed volstaat om de run voort te zetten; als alle geconfigureerde nieuwsfeeds falen, blijft de vorige `uur`-waarde in KV staan en wordt de run als mislukt gemeld. `run-status` bevat voor de laatste run `bronfouten` met per mislukte feed de URL, duur in milliseconden en code: `SRC_TIMEOUT` (timeout), `SRC_HTTP` (HTTP-fout), `SRC_PARSE` (onleesbare respons of batchfout) of `SRC_EMPTY` (lege respons). Een geldige feed zonder berichten is geen lege respons. Social-cache kan eerdere resultaten tonen terwijl de bron als mislukt geregistreerd blijft.

Bij YouTube bewaakt een activatieklok het starten: een actieve iframe krijgt maximaal drie startpogingen en na 1,5 seconde zonder afspelen of bufferen een tikvlak dat de melding afdekt en de tik doorlaat naar de iframe. Buurspelers blijven gepauzeerd. Geluid wordt pas na een gebruikersgebaar in dezelfde sessie geprobeerd; bij blokkering speelt de video weer gedempt. De debug-overlay toont de activatietijd, laatste opdracht en eventuele autoplayblokkade.

### YouTube-embeds

De vaste kanaallijst `YT_SHORTS_GEBLOKKEERDE_KANALEN` in `worker/src/videos.ts` bevat `FORMULA 1`: diens Shorts zijn op de iPhone niet in te sluiten, terwijl servercontroles geen betrouwbaar onderscheid geven. De Worker laat deze Shorts weg en geeft hun ID's door in `ytGeblokkeerd`, ook bij een gecachte speelbare uitkomst; de Pages Function filtert daarmee ook statische video's. Journaals en lange video's van dit kanaal blijven toegestaan.

De uur-Worker controleert maximaal 15 YouTube-embeds per run in bestaande og- of artikelbatches; zonder batch wachten controles. Per ID komt één oEmbed-subrequest erbij (maximaal 15 per run), plus hooguit één embed-herpoging bij consent (maximaal 15). De batch reserveert drie subrequests per controle naast maximaal 30 bestaande jobs en beperkt zo het aantal controles per batch. Redirects worden niet gevolgd; bij consent wordt de oorspronkelijke embed eenmaal opnieuw opgehaald met toestemmingscookies en de standaard fetch-User-Agent. Embedblokkade of oEmbed 401/403/404 betekent geblokkeerd; alleen embedstatus OK betekent speelbaar. oEmbed 200 is geen bewijs. De bestaande state bewaart onbekend één uur, geblokkeerd twee dagen en speelbaar zeven dagen, maximaal 300 ID’s. Er zijn geen extra KV-schrijfacties of Fetcher-aanroepen. `ytDiag` geeft per controle status, uitkomst, eventuele reden, paginatitel, hosts en oEmbed-status; `ytWeggelaten` en `ytControles` staan eveneens in de runmetadata. Onbekende video's blijven zichtbaar. De Pages Function filtert bekende blokkades; de client slaat bij fout 100, 101, 150 of 152 de actieve slide over.


Lettergroottes gebruiken rem, zodat tekst meegroeit met de standaardlettergrootte van de browser. Variabele kopgroottes combineren rem met containerbreedte; SVG-iconen hebben ook zonder CSS intrinsieke afmetingen.

De AI-vermelding staat alleen in de footer onderaan de pagina („Samenvattingen op nieuwsinkort worden gemaakt met AI en kunnen fouten bevatten. Lees bij twijfel altijd de bron.”); bij samenvattingen zelf (kaarten, artikel, Uitgebreid, In het kort, rubrieken, videoblad) staat geen aparte vermelding. `tests/ai-vermelding.test.ts` bewaakt dat.

### Vooraf berekende datarespons (#363)

De uur-Worker gebruikt de al opgehaalde statische data en `uur` om dezelfde merge, dagfilter, opschoning en compacte respons vooraf te berekenen. KV `data-vooraf` bevat de Amsterdamse dag, de zwakke ETag en de JSON-body als tekst. Pages leest deze tekst en geeft bij een passende dag direct de body of een 304 terug; tussen 00:00 en 06:00 Amsterdamse tijd telt ook de dag van gisteren, zodat de site 's nachts gevuld blijft. Oudere dagen worden nooit geserveerd. Bij een ontbrekende of verouderde sleutel berekent Pages de respons uit ASSETS en KV; bij een mislukte ASSETS-respons of -fout probeert Pages eenmaal opnieuw en geeft anders een 503 JSON `{fout}` met `Cache-Control: no-store` en `Retry-After: 60`. `sv-klaar` wordt meegenomen; na een video-alarm wordt de respons opnieuw berekend en alleen bij een andere etag geschreven (zie Opslag, #452). Bij een mislukte berekening blijft de vorige respons staan.

CPU-limiet (#404): de resterende zware pad (geen `data-vooraf`: ASSETS-parse, `merge`, `schoon`, stringify, ETag) werd gedomineerd door `sameCaption` in `src/dedup.ts`, dat per videopaar opnieuw regex-normaliseerde. `caption()` cachet nu per video (WeakMap, geldig zolang `titel`/`ai` gelijk blijven). Lokale Node-meting, 100 verzoeken na opwarming, 335 KB-data, 30 uuritems, KV-doubles: 24,0 → 15,1 ms CPU per verzoek; body en ETag byte-identiek (vergeleken met de oude code). Lokale indicatie, geen Cloudflare-CPU. Het `data-vooraf`-pad (geen parse/merge) blijft de snelle route.

CPU-limiet, vervolg (#409): de meting geeft alleen een totaal (171 `exceededResources` op 5369 verzoeken), geen telling per route; dit is dus een afleiding uit de code, niet bevestigd. Naast `data.json` parsen twee routes per verzoek een grote KV-blob: `/meer` (blob `meer`, honderden KB; ook voor 404's) en `/samenvatting` bij een cache-miss (`uur` ±330 KB plus ASSETS-`data.json` ±120 KB in `vindVideo`). Beide houden het geparste resultaat nu 60 s vast per isolate en per KV-binding (WeakMap; dezelfde 60 s als de bestaande KV-`cacheTtl`); fouten en een ontbrekende blob worden niet bewaard. Antwoorden zijn ongewijzigd. Test: `tests/meer-randgevallen.test.ts`. Of de 171 hiermee verdwijnen blijkt pas uit een volgende meting.

Lokale Node-meting met de incidentkopieën `/tmp/kv-uur.json` (331.623 bytes) en `/tmp/st-bb662877.json` (117.318 bytes), 20 verzoeken na opwarming: oud 60,672 ms CPU per verzoek, nieuw 1,566 ms. Dit is een lokale indicatie, geen meting van Cloudflare-CPU; de oude meting gebruikt lokale KV-doubles.

## Toegankelijkheid: slider en focus (#328)

De scrubber (`role="slider"`) heeft altijd `aria-valuenow` (0–100) en `aria-valuetext` ("0:12 van 0:45"); de stand wordt bij focus, na pijltjes (±5 s) en na slepen gelezen. De YouTube-iframe heeft geen `tabIndex={-1}` (axe `frame-focusable-content`). Een artikel openen zet de focus op de `<h1>` (`tabindex=-1`), Escape of Terug sluit het artikel en de focus gaat terug naar de link/kaart waarmee het opende. Speler-logica en voorladen zijn ongewijzigd. Test: `tests/a11y-focus.test.ts`.

Focus lezen (#383): `src/focuslezen.ts` — standaard uit; alleen een expliciete klik wordt bewaard in localStorage-sleutel `nieuwsinkort-focus-lezen-keuze` (waarden `aan`/`uit`). De oude sleutel `dagelijks-nieuws-focus-lezen-v2` werd volgens de git-historie alleen bij een klik geschreven, maar wordt genegeerd en opgeruimd (een oude waarde kan niet van een standaard worden onderscheiden). De beginstand wordt lazy gelezen, dus geen flits. Zonder of met falende storage: uit. Tests: `tests/focuslezen.test.ts`.

### Head (#305)

De head bevat een webappmanifest zonder service worker; `public/manifest.webmanifest` verwijst naar de 192- en 512-pixeliconen en een maskable 512-icoon. Favicon (#597): bronontwerp `public/favicon.svg` (accentrood met drie witte balken), `scripts/maak-iconen.mjs` bouwt `favicon.ico` (16/32/48), `icon-48/96/192/512.png`, `icon-maskable-512.png` en `apple-touch-icon.png` (180); de link-tags staan in `index.html`, `public/over.html` en via `src/icoontags.ts` in `/vandaag` (`/bericht` erft ze van index.html); nieuwe iconen ook in `_routes.json` en `_headers` zetten. Test: `tests/icoon.test.ts`, e2e `e2e/icoon.spec.mjs`. De titel volgt de actieve rubriek of videoweergave; een geopend artikel krijgt zijn eigen titel. De productiebuild verwijdert witruimte tussen HTML-tags (plugin `htmlCompact` in `vite.config.ts`, ná `cssInline`) en laat het inline script intact voor de CSP-hash; de inline CSS en het CSS-bestand `-s419` blijven zoals bij #403/#419. `index.html` bevat geen commentaar.

De overzichtspagina’s hebben een visueel verborgen h1; het artikel gebruikt de zichtbare titel. Rubriektabs en videotabs verwijzen naar hun inhoudspaneel. Videokaarten hebben een zelfstandige afspeelknop en een aparte bronlink.

Rubriek Sport (#435): alle sport buiten Voetbal, Formule 1 en Auto (darts, schaatsen, wielrennen, tennis, hockey, enz.) is cat `sport`, na de volgorde F1 > voetbal > auto > sport in `worker/src/sportcat.ts`. Indeling op de oorspronkelijke feedtitel (`ft`), -beschrijving (`fd`) en bronpad (`/sport/`, `/darts/`, `/schaatsen/`, `/wielrennen/`, enz.), niet op de AI-kop alleen. Eenduidige sportwoorden en een paar sportnamen tellen; "schaatsen" niet met weer-/natuurijswoorden (natuurijs, dooi, vorst, code oranje) tenzij Thialf of een wedstrijdwoord (WK, EK, NK, medaille) erbij staat. Er zijn geen nieuwe bronnen of feeds: de rubriek ontstaat uit algemene feeds. De tab staat na Auto in `src/tabs.ts` en wordt verborgen als hij leeg is; de tabbalk meet zelf of alle tabs passen (korte labels, anders het meer-menu). In de AI-ronde krijgt `sport` een plek in de ronde (niet bij trap 3, net als voetbal/F1/auto). Verfijning: buitenlandse topclubs en competities (Real/Atlético Madrid, Manchester United/City, Premier League, Bundesliga, enz.) zijn altijd Voetbal; losse namen als Chelsea of Inter alleen met sportpad of uitslag (`\d-\d`), steden als Barcelona niet. Afstanden (500–10.000 meter) tellen met een uitslagwoord (wint, record, brons, enz.). `schaatsen`-uitsluiting gebruikt echte weerwoorden (weerbericht, KNMI, natuurijs, code oranje), niet het losse "weer" (= opnieuw). Zwemmers en turners tellen alleen met wedstrijdcontext (wint, WK/EK/NK, medaille, record, finale). Sport komt alleen uit cat nl/buitenland/tech (en blijft sport); autobronnen gaan hooguit naar F1/Voetbal.

Artikelteksten worden bij weergave deterministisch ontdubbeld (`src/dubbel.ts`). Ook één nieuw punt of één nieuwe zin blijft staan; alleen volledige dekking door één bronzin geldt als herhaling. Tijdsaanduidingen, verschillen in ontkenning of onzekerheid (kan, zou, mogelijk, waarschijnlijk, in beide richtingen), nieuwe getallen en mogelijke eigennamen beschermen tekst tegen verwijdering. Een behouden verwijszin behoudt ook haar voorganger. Woordoverlap blijft een benadering en kan betekenisverschillen missen. De Worker bewaart punten ongewijzigd om bestaande inhoud en hashes niet onnodig te wijzigen; dit kost geen extra AI-aanroepen. `src/bronvermelding.ts` verwijdert alleen een volledige vermelding van een bron van het item na “via” in een concrete verkoopcontext of bij “komt ... beschikbaar”, behalve bij uitzendingen en samengestelde bronnamen, zowel in nieuwe AI-tekst als bij weergave. Twijfelgevallen blijven staan.

### Bronkwaliteit en AI-weigeringen (#493)

De uur-Worker stuurt alleen nieuwsclusters met voldoende aanvullende feedtekst naar de AI; bij een losse of herhaalde titel volgt de bestaande extractieve terugval zonder AI-aanroep. De hoofdsamenvatting ontvangt feedtitels en -beschrijvingen, geen artikeltekst: artikel- en Jina-extractie volgen pas daarna voor ‘Lees verder’. Een deterministisch filter weert herkenbare meta-weigeringen in kop, kern, samenvatting en punten, ook bij hergebruikte sommen en bij de samenvoeging met routine- en oude uurdata. Een weigering wordt niet opnieuw aan de AI aangeboden. Verwijdering verandert de inhoud alleen wanneer een bericht daadwerkelijk verdwijnt; bestaande publicatie- en KV-hartslagregels blijven gelden.

Het filter vereist expliciete context over de brontekst of het samenvatten. Een kop die met ‘geen nieuws’ begint of een geciteerde weigering van een persoon is op zichzelf geen afwijsgrond. Bij twijfel blijft het bericht behouden; de herkenning is bewust niet volledig.

React-foutgrenzen beschermen de app als laatste vangnet en afzonderlijk de nieuwsfeed, videoweergave, Filmpjes-viewer, bron- en filterbladen en Uitgebreid. Bij een renderfout verschijnt een melding met **Opnieuw proberen**; de overige onderdelen blijven bruikbaar. Grenzen loggen een vaste `CLIENT_*`-code naar de console. Ook `error` en `unhandledrejection` op window krijgen een vaste code; er worden geen foutgegevens extern verstuurd. Grenzen vangen geen fouten in eventhandlers of asynchrone callbacks af.

Gedeelde berichtpagina (#541): `functions/bericht/[[pad]].ts` levert geen eigen opmaak maar de app-`index.html` (via `ASSETS`, met de echte CSP uit `_headers`) met per bericht eigen `title`, description, canonical, OG, JSON-LD en crawlertekst in `#root` (`src/berichthtml.ts`). `src/main.tsx` zet het pad om naar `/#/` + `/#/bericht/<id>` (home erachter, `history.state.binnen`), zodat sluiten en terugvegen naar het overzicht gaan. De deelknop (`src/detail.tsx`) is een SVG-icoon dat via een portal in `document.body` staat: `.shell` heeft `container-type:inline-size`, wat `position:fixed` binnen `.shell` laat meescrollen. Onbruikbare dagdata of data voor een andere dag geeft tijdelijk 503 met `no-store`; een onbekend bericht in geldige dagdata geeft 302. Verlopen links: 301 naar `/`. Het bestaande JSON-LD-blok wordt vervangen door één `NewsArticle` met canonieke URL, datums met tijdzone, taal `nl-NL` en dezelfde uitgever met logo als de homepage; `<` wordt ge-escaped voor veilige HTML (#581). Deelkaarten gebruiken een geschikt artikelbeeld via `/media/beeld` met een bekende breedte rond maximaal 1200 pixels; voor andere beelden en ontbrekend beeld geldt het sitelogo. Tests: `e2e/bericht.spec.mjs`, `tests/bericht-pagina.test.ts`, `tests/bericht-routing.test.ts`.

Zoeken (#816): `src/zoek.ts` verwijdert accenttekens bij Latijnse letters, maar behoudt markeringen in andere schriften; zoeken blijft op woordbegin en is ongevoelig voor hoofdletters. Tests: `tests/zoek.test.ts`.

Terugvegen begint alleen bij een aanraking op het artikel of een kind daarvan; het aparte deelportaal valt daarbuiten. Invoer, media, horizontaal scrollbare inhoud en de Safari-rand blijven uitgesloten. Browserproef: `e2e/terugvegen.spec.mjs` (#740).

Artikel-id's (#612) gebruiken ook de gesorteerde queryparameters van de bronlink, behalve bekende trackingparameters (`utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid` en `mc_eid`). De Worker en frontend delen deze regel. Opgeslagen id's blijven geldig; de berichtpagina herkent ook bron-id's met en zonder query als alias. Een id die bij meer dan één bericht past, wordt niet opgelost en leidt tijdelijk naar het overzicht.

Zoekknop (#576): `src/zoekbalk.tsx` toont een vergrootglasicoon (`Icon name="search"`, sprite in `src/icons.tsx`) met `aria-label="Zoeken"`, rond en 44×44 px in de topbalk, `:active` schaalt met `--dur-1`/`--ease-standaard` (alleen transform, reduced-motion via de centrale tokens). Tests: `tests/zoekbalk.test.tsx`, `e2e/zoeken.spec.mjs`.

Zoeken (`src/zoek.ts`) normaliseert zoektermen en berichttekst gelijk: hoofdletters en accenten verdwijnen en ß/ẞ wordt ss. `C++` en `C#` blijven eigen woorden, ook los van `C`; andere leestekens scheiden woorden. Elk zoekwoord moet aan het begin van een woord staan. Tests: `tests/zoek.test.ts` en `tests/regressie/zoeken-854.test.ts`.

Zoeken (#786): `src/zoek.ts` herkent afkortingen met punten tussen losse letters ook in compacte vorm, zoals `V.S.` en `VS`, in beide richtingen. Andere leestekens en de bestaande woordbegin- en accentregels blijven gelijk. Tests: `tests/regressie/zoeken-afkortingen-786.test.ts`.

Artikelovergangen (#537) gebruiken View Transitions voor openen en sluiten; de detailmodule wordt bij aanwijzen vooraf geladen. Terugvegen gebruikt alleen een parallax van het overzicht. Bij verminderde beweging, video, open menu of zonder browserondersteuning geldt de gewone navigatie.

Terugvegen onderbroken (#590): `useTerugvegen` (`src/terugvegen.ts`) bewaart de `overflow-x` van `body` vóór het gebaar en zet die in `klaar()` terug (niet blind leeg). Een tweede vinger (touchstart of touchmove), tekstselectie en `touchcancel` laten het artikel open en veren terug (direct bij reduced motion). Er is één timer: een nieuw gebaar tijdens het terugveren wist hem en herstelt eerst; een nieuw gebaar tijdens de sluitanimatie annuleert de sluiting en herstelt (#658); unmount wist de timer en herstelt zonder `onBack`. Test: `tests/terugvegen-hook.test.ts` (nepklok, stubs, geen netwerk).
Bronnenfilter en tabbladen (#662): `useSourceFilter` (`src/sources.ts`) leest de opslag opnieuw bij een storage-event voor de filtersleutel én bij `key === null` (`localStorage.clear()` in een ander tabblad); andere sleutels laten het filter ongemoeid. Lege of onleesbare opslag geeft een leeg filter. Tests: `tests/sources-hooks.test.ts`.
Bij gedeelde artikelpagina’s bevat `article:published_time` alleen een geldige publicatietijd uit het bericht, omgezet naar ISO-formaat. Ontbreekt die tijd, dan ontbreekt ook deze meta-tag.

Bij een gewijzigde fotolijst (nieuwe berichtdata) zet de fotocarrousel scrollpositie, zichtbare foto, stip en schermlezermelding terug naar de eerste foto (#1097; dit verving het behouden van de actieve foto uit #721).
Het bronnenfilter beperkt ook brongebonden extra artikeltekst uit `/meer`: de detailweergave vergelijkt artikel-URL's met de actieve bronnen, ook wanneer het filter tijdens het lezen verandert. Algemene uitleg blijft beschikbaar. Zonder filter blijft de bestaande weergave behouden (#691).

Een uitgestelde sluiting of terugveeranimatie bij terugvegen wordt bij een nieuwe aanraking en bij opruimen geannuleerd, zodat navigatie geen later scherm sluit (#658; `tests/regressie/terugvegen-navigatie-658.test.ts`).

SEO artikelen (#779): `/bericht/…` bevat de volledige tekst in HTML (kop, AI-tekst, samenvatting, punten, bronnen), een beschrijving op woordgrens (≤ 155 tekens incl. …), canonical, Open Graph en NewsArticle (headline, datePublished, dateModified (alleen bij bekende wijzigingstijd), image, author, publisher met logo). Het deelbeeld (`deelbeeld()`, #580) gaat via de eigen beeldproxy (`/media/beeld/…`) in `og:image` en JSON-LD; zonder foto geldt `og-image.png`. Onderaan staan links naar maximaal 5 berichten uit dezelfde rubriek en naar `/vandaag` (dat per rubriek naar alle berichten linkt). `/sitemap.xml` is een Function (`functions/sitemap.xml.ts`, geen statisch bestand meer, niet in `_routes.json`-excludes): `/`, `/vandaag`, `/over` plus alle indexeerbare berichten van vandaag met `lastmod`; hooguit 5 minuten gecachet en nooit voorbij de dagwisseling (`overzichtBeleid`), naast `/sitemap-nieuws.xml`. Test: `tests/seo-artikel.test.ts`. Rich Results Test en URL-inspectie op 3 live artikelen kunnen pas na deploy (niet lokaal te bewijzen).

De gedeelde beeldselectie in `src/beeld.ts` wordt door frontend en uur-Worker gebruikt. Een los URL-onderdeel `logo`, placeholders, een kale bestandsnaam `pixel` met extensie, uitgesloten formaten en volgens de URL kleine beelden vallen af; een nieuwsfoto met `pixel` in een langere bestandsnaam blijft behouden; `logo` binnen een langer woord blijft toegestaan.

Bij een zoekopdracht zonder resultaten zet “Wis zoekopdracht” de focus terug in het lege zoekveld; de zoekbalk blijft open. De toetsenbordroute staat in `e2e/zoeken.spec.mjs`.

De nieuwsfeed bewaart per rubriek in sessionStorage het zichtbare artikel en de offset. Bij nieuwe artikelen blijft dat anker staan en verschijnt een melding; ontbreekt het artikel, dan volgt het eerstvolgende oudere bekende artikel.

## Zoeken: woordbegin (#804)

`src/zoek.ts` matcht alle termen op woordbegin (na accent- en leestekennormalisatie). Een numerieke term van ≥4 cijfers (jaartal) moet het hele getal zijn: `2024` vindt `20240` en `12024` niet. Kortere cijfers (`20`) blijven woordbegin. Decimalen als `3,5` worden door `normaliseer` al `3 5`; de aparte decimalentaak kan dat aanpassen, de tests in `tests/zoek.test.ts` bewaken het huidige gedrag.

## Zoeken: normalisatie (#735)

`normaliseer()` in `src/zoek.ts` maakt zoekterm en artikeltekst gelijk: NFD zonder accenten, kleine letters, en een beperkte transliteratie voor letters die NFD niet ontleedt (ø→o, ł→l, æ→ae, œ→oe, đ→d, ß→ss), zodat `Soren` ook `Søren` vindt. Woordbegin-matching en meerwoordzoeken zijn ongewijzigd. Tests: `tests/zoek.test.ts`.

Trek bovenaan de nieuwsfeed om te verversen: `src/trekverversen.ts` bevat de
weerstand, drempel, verversrem en touchhook. Die gebruikt de bestaande
`load()` voor `/data.json`; er komt geen aparte opslag- of AI-aanroep bij.

Verzamelpagina's (#1351): `verzamelUrl` in `src/puntenrelevantie.ts` herkent alleen `/kort-…-en-meer`-paden op `computable.nl` (en subdomeinen) als verzamelpagina met meerdere zelfstandige berichten. Hetzelfde padpatroon op een andere host, of een gewoon pad op Computable, is een gewone artikelpagina en houdt dus zijn verdieping (`prefetchMeer` in `src/meer.ts`) en de volledige invoer in de Worker. Er zijn geen bronnen toegevoegd of verwijderd. Test: `tests/regressie/1351-verzamelpagina-uitgever.test.ts`.

De zichtbare publicatietijd in het artikeldetail krijgt bij een geldige absolute publicatietijd (`t`, milliseconden sinds de Unix-epoch) een ISO-waarde in `datetime`. Zonder geldige absolute tijd blijft de zichtbare tijd staan zonder `datetime`.

Browsertest #1464: `e2e/bronnamen-1464.spec.mjs` controleert met vaste tijd en afgevangen netwerk de toegankelijke namen, bestemmingen en Tab/Shift+Tab van bronlinks en links naar het hele artikel, bij één en meerdere verwijzingen (ook unieke en lege bronnamen).

Zoektijdvenster (#1461): `src/zoek-tijdvenster.ts` begrenst zoekresultaten optioneel op publicatietijd (`t`, met HH:MM-terugval via `tijdstip` uit `src/filters.tsx`). Grenzen zijn inclusief, één grens volstaat en de invoer (`datetime-local`) gebruikt de lokale tijdzone. Het venster werkt samen met zoekterm, bron en de overige filters en bepaalt de aantallen; het telt niet mee als door filters verborgen treffers. Bij ongeldige of omgekeerde invoer blijft de eerdere uitkomst zichtbaar en meldt een `role="status"`-regio met expliciet `aria-live="polite"` wat er mis is (`aria-invalid` op de velden). Berichten zonder betrouwbare tijd vallen bij een geldig venster weg; dat staat ook bij de velden vermeld. Wissen (knop of sluiten van de zoekbalk) herstelt de ongefilterde uitkomst. De bediening gebruikt native `input`- en `button`-elementen met zichtbare labels in DOM-volgorde (Tab/Shift+Tab, geen eigen toetsafhandeling).

Bundelbudget: de velden en de resultaatnavigatie staan samen in de losse chunk `src/zoek-extra.tsx`, die `ZoekFormulier` bij openen laadt; de filterfunctie komt via die chunk in de App-staat (`ZoekTijd.pas`), zodat de hoofdbundel niet groeit. Mislukt het laden, dan werkt het formulier zonder die onderdelen verder.

De browsertest `e2e/zoek-publicatietijd-1461.spec.mjs` controleert de App met vaste klok en afgevangen netwerk, inclusief bronkeuze, aantallen, foutstatus, invoer en wissen met toetsenbord, plus de combinatie met regio en relatieve tijd. De combinaties met zoekopties (koppen, hele woorden en OF) en met rubriek, regio, video, meerdere bronnen, relatieve tijd en sortering staan als unit-tests in `tests/zoek-tijdvenster.test.ts`. De browser controleert toegankelijke namen en de statusregio; dit vervangt geen handmatige schermlezertest. Zonder tijdvensterimplementatie ontbreken de velden en falen de interacties en daaropvolgende controles.

De themahook staat in `src/app-thema.ts`; `App.tsx` gebruikt dezelfde hook voor de themawissel.

De paslogica voor nieuwskaarten staat in `src/kaart-passen.ts`.

De datahook van de app staat in `src/app-data.ts`.

De bovenbalk van de app staat in `src/app-topbar.tsx`.

## Bestandsindeling Worker en samenvatting (#303)

Opgesplitst zodat elk bestand onder de 400 regels blijft; de karakterisering vergelijkt specifieke succesvolle en negatieve runs met de uitgangssituatie.

- `worker/src/index.ts`: de Durable Object `Runner` (alarm, slot, run-status) en de `fetch`/`scheduled`-handlers; `runBinnen` roept de fasen hieronder aan met een gedeelde `RunCtx`.
- `worker/src/basis.ts` (Env, UA, tijdhulp), `worker/src/state.ts` (`State`, hash, categorielijsten), `worker/src/ophalen.ts` (`Fetcher`, `runJob`, feed- en artikelophaal).
- `worker/src/run-ctx.ts` (gedeelde run-toestand) en de fasen `run-voorbereiden.ts`, `run-samenvatten.ts`, `run-media.ts`, `run-uitleg.ts`, `run-opslaan.ts`.
- `functions/samenvatting.ts` (Pages Function) gebruikt `src/samenvatting-tekst.ts` (ondertiteling) en `src/samenvatting-audio.ts` (geluid/Whisper).
- Karakteriseringstest: `tests/regressie/303-run-golden.test.ts` (volledige Runner-run, vaste klok, geen netwerk).

De nieuwskaart en detail-lader staan in `src/app-kaart.tsx` en `src/app-detail.tsx`; de publieke kaartexports blijven beschikbaar via `App.tsx`.

De nieuwsfeedcomponent staat in `src/app-nieuwsfeed.tsx`.

De nieuwsrijen en lijst staan in `src/app-nieuwslijst.tsx`.

De zoekstatus van de app staat in `src/app-zoeken.ts`.

Het app-kader en de gedeelde introstatus staan in `src/app-frame.tsx`.

Hashnavigatie en routeherstel staan in `src/app-route.ts`.

Laadstatus, datumregel en filtermelding staan in `src/app-status.tsx`.

Bronnenstatus en migratie staan in `src/app-bronnen.ts`.

Ook de rubriekwisselanimatie staat in `src/app-route.ts`.

De melding bij een verlopen gedeelde link staat in `src/app-status.tsx`.
