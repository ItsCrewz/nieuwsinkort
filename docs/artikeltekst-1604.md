# Volledige artikeltekst ophalen (#1604)

Het grootste verlies zit op twee verschillende plekken. Een groep uitgevers leverde de Worker geen artikeltekst. Op wél leesbare pagina’s beperkte de extractie de tekst tot ongeveer 2.400 tekens. De eerste verbetering is al doorgevoerd in [#1641](https://github.com/ItsCrewz/nieuwsinkort/pull/1641): nieuwe samenvattingen onder 70% van het AI-budget kunnen maximaal 1.500 tekens extra uit de bestaande feed of artikelcache gebruiken. Volledige tekst in de cache en bruikbare tekst voor de AI zijn afzonderlijke meetpunten.

## Metingen

### 29 december 2026

De [oorspronkelijke meting met voorbeelden per bron](https://github.com/ItsCrewz/nieuwsinkort/issues/1604#issuecomment-8194056269) koppelde 211 unieke bronlinks uit 166 kaarten aan productie-`state.art` tot 18.15 uur Amsterdamse tijd. Daarvan waren er 107 leeg (51%), 51 met 300–1.799 tekens (24%), 43 met minstens 1.800 tekens (20%) en 10 zonder cachevermelding (5%). De lengtes alleen geven geen uitsluitsel over volledigheid.

Bij controle van 54 nieuwspagina’s vanaf de ontwikkelmachine waren er 14 volledig volgens de gebruikte referentie (26%), 13 afgekapt door de lengtegrens (24%), 4 met ruim 20% extractieverlies (7%), 2 leeg (4%), 15 met een cookiemuur (28%) en 6 met een 403 of een na een 403 overgeslagen controle (11%). Bij de 31 leesbare pagina’s leverde dezelfde extractie circa 51.000 tekens op met de huidige grens en 109.000 zonder de grens, tegenover circa 119.000 in de referentie. De referentie bestond uit alinea’s in het artikelelement of JSON-LD en kan extra tekst of een onvolledige artikelversie bevatten. De uitkomst geldt voor die controle, vanaf die machine.

### 31 december 2026

Een tweede offline meting koppelt de gearchiveerde productie-export van KV `uur` (22.00.13 uur Amsterdamse tijd, 215 kaarten) aan `state` uit dezelfde generatie (`stAt` gelijk aan `gegenereerd`). De noemer is het aantal unieke HTTP(S)-bronlinks uit alle kaarten, gegroepeerd op host zonder `www.`. Per [genormaliseerde link](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/src/linknorm.ts#L2) meten we de lengte van de niet-lege, getrimde alinea’s uit `state.art`, samengevoegd met één spatie. `Feed` is de overlap van ontbrekende of lege artikeltekst met een ingevulde feedomschrijving (`fd`) op minstens één kaart. Dat is een aanwijzing voor beschikbare feedtekst. De precieze AI-invoer is uit deze exports niet af te leiden.

Het voorbeeld geeft een kaart-ID en de lengte van de bron op die kaart. Bij bronnen met uitsluitend tekst tussen 300 en 1.799 tekens is de volledigheid van het voorbeeld onbekend.

| Host | Links | Ontbreekt | Leeg | 1–299 | 300–1.799 | ≥1.800 | Feed | Voorbeeld |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| rtl.nl | 63 | 4 | 59 | 0 | 0 | 0 | 59 | `2qw7awvl` (0 tekens) |
| nu.nl | 40 | 6 | 34 | 0 | 0 | 0 | 32 | `ajdp7jt4` (0 tekens) |
| ad.nl | 26 | 5 | 21 | 0 | 0 | 0 | 20 | `ajdp7jt4` (0 tekens) |
| nos.nl | 25 | 1 | 0 | 0 | 13 | 11 | 0 | `bg8quj0h` (2137 tekens) |
| telegraaf.nl | 19 | 1 | 18 | 0 | 0 | 0 | 16 | `ajdp7jt4` (0 tekens) |
| fd.nl | 14 | 1 | 4 | 4 | 5 | 0 | 2 | `ajdp7jt4` (0 tekens) |
| bright.nl | 13 | 0 | 0 | 0 | 5 | 8 | 0 | `06vy9lz1` (2202 tekens) |
| security.nl | 8 | 0 | 0 | 0 | 8 | 0 | 0 | `bg8quj0h` (868 tekens) |
| trouw.nl | 7 | 1 | 6 | 0 | 0 | 0 | 0 | `d3txk1z1` (0 tekens) |
| tweakers.net | 7 | 1 | 6 | 0 | 0 | 0 | 5 | `bg8quj0h` (0 tekens) |
| haarlem105.nl | 6 | 0 | 0 | 0 | 5 | 1 | 0 | `didi2anr` (2086 tekens) |
| thehackernews.com | 6 | 0 | 0 | 0 | 0 | 6 | 0 | `050vjkvv` (2065 tekens) |
| iculture.nl | 5 | 0 | 0 | 0 | 0 | 5 | 0 | `dv4yjvkq` (2282 tekens) |
| nrc.nl | 5 | 0 | 0 | 0 | 3 | 2 | 0 | `b9ybihiu` (1976 tekens) |
| rodi.nl | 5 | 1 | 0 | 0 | 2 | 2 | 0 | `4dxwznys` (2327 tekens) |
| volkskrant.nl | 5 | 0 | 5 | 0 | 0 | 0 | 0 | `344yg44m` (0 tekens) |
| androidplanet.nl | 3 | 0 | 0 | 0 | 1 | 2 | 0 | `1mda764z` (1907 tekens) |
| autovisie.nl | 3 | 0 | 3 | 0 | 0 | 0 | 3 | `1lpenjoz` (0 tekens) |
| computable.nl | 3 | 0 | 0 | 0 | 0 | 3 | 0 | `62sv8vnq` (2294 tekens) |
| nhnieuws.nl | 3 | 0 | 0 | 0 | 2 | 1 | 0 | `536ykxih` (2174 tekens) |
| techcrunch.com | 3 | 0 | 0 | 0 | 1 | 2 | 0 | `7g2eugkx` (2280 tekens) |
| the-decoder.com | 3 | 0 | 0 | 0 | 2 | 1 | 0 | `722pz2o9` (2300 tekens) |
| nl.motorsport.com | 2 | 0 | 0 | 0 | 0 | 2 | 0 | `3icbowm3` (2136 tekens) |
| zandvoortsecourant.nl | 2 | 0 | 0 | 0 | 0 | 2 | 0 | `4z7y6yvg` (2114 tekens) |
| computerplease.dev | 1 | 0 | 0 | 0 | 1 | 0 | 0 | `638fd4i7` (1230 tekens) |
| declauding.org | 1 | 1 | 0 | 0 | 0 | 0 | 0 | `1f2nt3xf` (ontbreekt) |
| espn.nl | 1 | 0 | 1 | 0 | 0 | 0 | 1 | `dzitj7lp` (0 tekens) |
| formule1.nl | 1 | 0 | 1 | 0 | 0 | 0 | 1 | `6uzm56o8` (0 tekens) |
| ftm.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `3pt60eya` (2295 tekens) |
| github.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 | `cdy89m15` (982 tekens) |
| insideevs.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `05tyd2i1` (2269 tekens) |
| koninklijkhuis.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `1r0mj02z` (3242 tekens) |
| news.ycombinator.com | 1 | 0 | 1 | 0 | 0 | 0 | 0 | `312uyob3` (0 tekens) |
| racingnews365.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 | `bsj3qeuc` (ontbreekt) |
| reddit.com | 1 | 0 | 1 | 0 | 0 | 0 | 0 | `8i1cn8hz` (0 tekens) |
| specials.fd.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `c5jolqfl` (2304 tekens) |
| stopartex.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `8ir6gfxo` (2237 tekens) |
| symbolic.software | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `44w5romw` (1848 tekens) |
| tamilguardian.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `8hozcmbn` (2277 tekens) |
| technologyreview.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 | `34m9lyud` (2373 tekens) |
| theguardian.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 | `6a9vva4q` (1315 tekens) |
| theverge.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 | `12h5c6n9` (1180 tekens) |
| tweedekamer.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 | `2vf7vxd7` (ontbreekt) |
| vi.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 | `6a9vva4q` (ontbreekt) |
| **Totaal** | 296 | 25 | 160 | 4 | 51 | 56 | 139 | — |

Van de 296 links hadden er 160 een lege cachevermelding (54%), 25 geen vermelding (8%), 4 minder dan 300 tekens (1%), 51 tussen 300 en 1.799 (17%) en 56 minstens 1.800 (19%). Bij 139 van de 185 links zonder artikeltekst was wel een feedomschrijving bewaard (75%). RTL, NU.nl, AD en Telegraaf tellen samen 132 van de 160 lege vermeldingen (83%). De runlogs in de KV-metadata tonen op 30 en 31 december opnieuw directe HTTP 403 bij onder meer Telegraaf en Jina HTTP 401 bij onder meer AD, RTL, NU.nl en Telegraaf. Dat zijn voorbeelden uit afzonderlijke runs. De foutregistratie bewaart hoogstens één melding per host per run.

De twee metingen bestrijken verschillende publicatiedagen en bevestigen hetzelfde patroon voor lege cachevermeldingen. Een aaneengesloten productiemeting van een volledig etmaal met artikelreferenties ontbreekt. De dagfeed op één tijdstip mist eerder verdwenen kaarten en latere publicaties. De cache bevat geen betrouwbare labels per link voor betaalmuur, cookiemuur, JS-afhankelijke tekst of afkapping. Dat een artikel pas na JavaScript leesbaar werd, is in geen van deze metingen vastgesteld. Er zijn daarom geen betrouwbare volledige-dagpercentages per oorzaak of per bron.

## Waar tekst verloren gaat

| Fase | Huidig gedrag |
|---|---|
| Feed | De parser kiest een korte omschrijving van maximaal 600 tekens. Voor gewone bronnen vergelijkt hij sinds #1641 ook langere feedvelden, waaronder `content:encoded`, en bewaart maximaal 3.000 tekens extra. Als de uitgever alleen een intro aanbiedt, ontbreekt de rest al bij ontvangst. [parse.ts, regel 159](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/parse.ts#L159), [parse.ts, regel 288](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/parse.ts#L288) |
| Volgorde en selectie | De eerste normale samenvattingsfase ligt vóór het voorbereiden van artikeltekst. De generieke rechtstreekse fetch van nog ongecachete artikelteksten gebeurt in de latere uitleg-fase, met maximaal drie bronlinks per kaart en 120 per run in batches van 30. De eerste samenvatting kan daardoor afhankelijk blijven van de feed of eerder opgeslagen tekst. [index.ts, regel 225](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/index.ts#L225), [run-uitleg.ts, regel 67](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-uitleg.ts#L67) |
| Directe fetch | Voor gewone HTML-artikelen gebruikt de Fetcher een timeout van tien seconden en een leesgrens van circa 900.000 tekens. Een mislukte HTTP-respons levert geen alinea’s op. De URL-controle geldt bij de start en tijdens elke redirect. [ophalen.ts, regel 179](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L179), [url.ts, regel 2](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/url.ts#L2) |
| Extractie | `articleBody` uit JSON-LD krijgt voorrang zodra genoeg tekst overblijft. Anders kiest de extractor de langste reeks geschikte alinea’s, onderbroken bij een gat van meer dan 4.000 HTML-tekens. Korte alinea’s, tussenkopjes en veel lijstinhoud vallen weg. De limiet van circa 2.400 tekens stopt meestal op een alineagrens. [artikel.ts, regel 9](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L9), [artikel.ts, regel 42](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L42) |
| Jina | De hostlijst bepaalt de toegang tot de terugval. De voorbereidende selectie laat feeds met minstens 150 tekens en links met voldoende cachetekst liggen. De uitleg-fase kan nog maximaal 15 links doorgeven binnen het resterende quotum van 20. Ook een foutrespons kan als geprobeerd worden gemarkeerd. Succesvolle markdown wordt opnieuw gefilterd en begrensd rond 2.400 tekens. De Worker rapporteert de HTTP-status van een fout, waardoor de precieze oorzaak van productie-401 onbekend blijft. [run-samenvatten.ts, regel 369](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L369), [run-uitleg.ts, regel 100](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-uitleg.ts#L100), [ophalen.ts, regel 204](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L204), [artikel.ts, regel 99](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L99) |
| AI-invoer | De gewone basis blijft begrensd. Onder 70% komen bij nieuwe samenvattingen hooguit 1.500 tekens aanvullende tekst mee, mits er nieuwe hele zinnen zijn. Voor herzieningen en primaire/open bronnen gelden afzonderlijke invoerpaden. [run-samenvatten.ts, regel 688](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L688), [run-samenvatten.ts, regel 728](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L728), [samenvat-invoer.ts, regel 59](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/samenvat-invoer.ts#L59) |

Voor de open-bronnenroute bestaat een controle op onder meer betaal- en cookiemuren en TDM-voorbehoud. De algemene `runArt` geeft HTML rechtstreeks aan `artikelTekst` door. Een eventuele uitbreiding naar meer alinea’s moet de toegangscontrole vóór extractie regelen. De Jina-hostlijst in de Worker en het bronrechtendocument beschrijven verschillende toestanden. Een technische allowlist geeft op zichzelf geen toestemming van de uitgever. [ophalen.ts, regel 148](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L148), [open-robots.ts, regel 108](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/open-robots.ts#L108), [jina-hosts.ts](../worker/src/jina-hosts.ts), [bronrechten.md](bronrechten.md)

## Opties

| Optie | Verwachte winst | Kosten, CPU en verzoeken | Toegang en bronvoorwaarden |
|---|---|---|---|
| Bestaande feedtekst benutten | Meteen extra context voor bronnen die lange feeds publiceren. Sinds #1641 beschikbaar, met de eerste winst vooral bij lange feedvelden zoals die van NOS en NH Nieuws. Bij een feed met alleen intro blijft de winst beperkt. | Geen extra netwerkverzoeken of aanbieder. Wat extra verwerking bij het parsen en meer AI-invoertokens binnen het bestaande budget. | Gebruik de door de uitgever geleverde feed en controleer de voorwaarden voor verwerking en samenvatting. |
| Betere extractie van toegankelijke HTML | In de eerdere steekproef leverde dezelfde extractor zonder de lengtegrens circa 2,1× zoveel tekst op. Vergelijk daarna pas de alinea- en JSON-LD-regels met Readability op dezelfde pagina’s. AMP en paginering voegen alleen waarde toe waar ze daadwerkelijk bestaan. | Offline vergelijking zonder extra dienst. Een hogere limiet vergroot parseer- en opslagwerk. Readability vereist een DOM en moet op CPU en bundelgrootte gemeten worden. AMP en paginering kosten ieder extra subrequests, dus tel redirects en vervolgpagina’s mee. | Verwerk uitsluitend publiek leesbare en toegestane varianten. Stop bij betaalmuur, cookiemuur of TDM-voorbehoud. Hanteer dezelfde URL-controle voor vervolgpagina’s vóór elk verzoek. [Mozilla Readability](https://github.com/mozilla/readability) |
| Eigen headless browser | Kan tekst opleveren die alleen met JavaScript verschijnt. De steekproef heeft zulke gevallen nog niet vastgesteld. De browser lost een uitgeversblokkade of toestemmingsvereiste niet op. | Cloudflare Browser Run Free heeft 10 browserminuten per dag. Browserwerk draait buiten de gewone parser, maar sessies, netwerkverkeer en extra integratie komen erbij. Eerst sessietijd en verzoeken meten. | Alleen voor toegestane publieke pagina’s. Geen automatische acceptatie van muren. Beperk ook redirects en subresources tot goedgekeurde publieke bestemmingen. [Cloudflare Browser Run-prijzen](https://developers.cloudflare.com/browser-run/pricing/) |
| Officiële feed of gelicentieerde API | Voor uitgevers die de Worker weigeren is dit de aangewezen route naar volledige tekst als zij die aanbieden. De dekking hangt af van de afspraken. | Kosten en limieten per uitgever opvragen. Verwerking van gestructureerde tekst is naar verwachting lichter dan browserrendering. Bundel verzoeken en cache binnen contract en Worker-budget. | Eerst toestemming en voorwaarden voor ophalen, opslag en AI-samenvattingen vastleggen. Joey beslist bij kosten, accounts, secrets, wijziging van voorwaarden of bronnenlijst. |

De productie-Worker heeft op Free 10 ms CPU en 50 subrequests per aanroep. Daarom blijft een offline vergelijking de eerste stap en moet een eventuele Worker-wijziging de bestaande Fetcher-batching, cache- en AI-limieten respecteren. Een Jina-sleutel is geen uitgeverstoestemming en de winst bij 403 is onbekend. Beoordeel zo’n sleutel alleen na Joeys akkoord over account, secret, kosten en voorwaarden. [Cloudflare Workers-limieten](https://developers.cloudflare.com/workers/platform/limits/), [Jina-meting van 29 december](https://github.com/ItsCrewz/nieuwsinkort/issues/1604#issuecomment-8195479236)

## Advies

Begin met één volledige Amsterdamse publicatiedag. Leg per unieke link en versie tijd, host, ophaalroute, beknopte foutcategorie, feedlengte, aantal uitgelezen alinea’s, expliciete afkapping en feitelijke AI-invoerbron vast. Gebruik bestaande snapshots of diagnostiek en maak voor ontbrekende gegevens een apart wijzigingsvoorstel. Bewaar geen volledige HTML of artikeltekst in de diagnose. Kies per host verspreid over de dag een controlemonster. Vergelijk bij toegestane pagina’s de opgeslagen tekst met de zichtbare hoofdtekst tot en met de laatste inhoudelijke alinea. Label elke link volledig, gedeeltelijk, leeg of niet beoordeeld en bewaar de reden apart. Een 403 zonder concrete muurmelding blijft een toegangsweigering. JS telt pas als oorzaak wanneer de toegestane, gerenderde pagina aantoonbaar inhoud toevoegt.

Speel daarna de huidige en aangepaste extractor offline af op diezelfde publieke referenties, eerst met en zonder de lengtegrens. Meet gewonnen alinea’s, toegevoegde ruis en verwerkingstijd. Verifieer tegelijk bij nieuwe kaarten onder 70% dat de extra invoer uit #1641 echte bronzinnen toevoegt en dat promotietekst wegblijft. Pas na die uitkomst een vervolg-PR overwegen voor een beperkte verbetering binnen de bestaande CPU-, opslag-, AI- en frontendbudgetten.
