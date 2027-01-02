# Volledige artikeltekst ophalen (#1604)

Het grootste verlies zit op twee verschillende plekken. Een groep uitgevers leverde de Worker geen artikeltekst. Op wél leesbare pagina’s beperkte de extractie de tekst tot ongeveer 2.400 tekens. Een eerste verbetering is doorgevoerd in [#1641](https://github.com/ItsCrewz/nieuwsinkort/pull/1641): nieuwe samenvattingen onder 70% van het AI-budget kunnen maximaal 1.500 tekens extra uit de bestaande feed of artikelcache gebruiken. Volledige tekst in de cache en bruikbare tekst voor de AI zijn afzonderlijke meetpunten.

De etmaalmeting per bron en oorzaak, inclusief een gecontroleerd voorbeeld per bron, is verplaatst naar [#1896](https://github.com/ItsCrewz/nieuwsinkort/issues/1896). De onderstaande momentopnamen onderbouwen de oorzaakanalyse en geven een uitgangspunt voor die vervolgmeting.

## Metingen

### 29 december 2026

De [oorspronkelijke meting met voorbeelden per bron](https://github.com/ItsCrewz/nieuwsinkort/issues/1604#issuecomment-8194056269) koppelde 211 unieke bronlinks uit 166 kaarten aan productie-`state.art` tot 18.15 uur Amsterdamse tijd. Daarvan waren er 107 leeg (51%), 51 met 300–1.799 tekens (24%), 43 met minstens 1.800 tekens (20%) en 10 zonder cachevermelding (5%). De lengtes alleen geven geen uitsluitsel over volledigheid.

Bij controle van 54 nieuwspagina’s vanaf de ontwikkelmachine waren er 14 volledig volgens de gebruikte referentie (26%), 13 afgekapt door de lengtegrens (24%), 4 met ruim 20% extractieverlies (7%), 2 leeg (4%), 15 met een cookiemuur (28%) en 6 met een 403 of een na een 403 overgeslagen controle (11%). Bij de 31 leesbare pagina’s leverde dezelfde extractie circa 51.000 tekens op met de huidige grens en 109.000 zonder de grens, tegenover circa 119.000 in de referentie. De referentie bestond uit alinea’s in het artikelelement of JSON-LD en kan extra tekst of een onvolledige artikelversie bevatten. De uitkomst geldt voor die controle, vanaf die machine.

### 31 december 2026

Een tweede offline meting koppelt de gearchiveerde productie-export van KV `uur` (22.00.13 uur Amsterdamse tijd, 215 kaarten) aan `state` uit dezelfde generatie (`stAt` gelijk aan `gegenereerd`). De noemer is het aantal unieke HTTP(S)-bronlinks uit alle kaarten, gegroepeerd op host zonder `www.`. Per [genormaliseerde link](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/src/linknorm.ts#L2) meten we de lengte van de niet-lege, getrimde alinea’s uit `state.art`, samengevoegd met één spatie. `Feed` is de overlap van ontbrekende of lege artikeltekst met een ingevulde feedomschrijving (`fd`) op minstens één kaart. Dat is een aanwijzing voor beschikbare feedtekst. De precieze AI-invoer is uit deze exports niet af te leiden.

| Host | Links | Ontbreekt | Leeg | 1–299 | 300–1.799 | ≥1.800 | Feed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| rtl.nl | 63 | 4 | 59 | 0 | 0 | 0 | 59 |
| nu.nl | 40 | 6 | 34 | 0 | 0 | 0 | 32 |
| ad.nl | 26 | 5 | 21 | 0 | 0 | 0 | 20 |
| nos.nl | 25 | 1 | 0 | 0 | 13 | 11 | 0 |
| telegraaf.nl | 19 | 1 | 18 | 0 | 0 | 0 | 16 |
| fd.nl | 14 | 1 | 4 | 4 | 5 | 0 | 2 |
| bright.nl | 13 | 0 | 0 | 0 | 5 | 8 | 0 |
| security.nl | 8 | 0 | 0 | 0 | 8 | 0 | 0 |
| trouw.nl | 7 | 1 | 6 | 0 | 0 | 0 | 0 |
| tweakers.net | 7 | 1 | 6 | 0 | 0 | 0 | 5 |
| haarlem105.nl | 6 | 0 | 0 | 0 | 5 | 1 | 0 |
| thehackernews.com | 6 | 0 | 0 | 0 | 0 | 6 | 0 |
| iculture.nl | 5 | 0 | 0 | 0 | 0 | 5 | 0 |
| nrc.nl | 5 | 0 | 0 | 0 | 3 | 2 | 0 |
| rodi.nl | 5 | 1 | 0 | 0 | 2 | 2 | 0 |
| volkskrant.nl | 5 | 0 | 5 | 0 | 0 | 0 | 0 |
| androidplanet.nl | 3 | 0 | 0 | 0 | 1 | 2 | 0 |
| autovisie.nl | 3 | 0 | 3 | 0 | 0 | 0 | 3 |
| computable.nl | 3 | 0 | 0 | 0 | 0 | 3 | 0 |
| nhnieuws.nl | 3 | 0 | 0 | 0 | 2 | 1 | 0 |
| techcrunch.com | 3 | 0 | 0 | 0 | 1 | 2 | 0 |
| the-decoder.com | 3 | 0 | 0 | 0 | 2 | 1 | 0 |
| nl.motorsport.com | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| zandvoortsecourant.nl | 2 | 0 | 0 | 0 | 0 | 2 | 0 |
| computerplease.dev | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| declauding.org | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| espn.nl | 1 | 0 | 1 | 0 | 0 | 0 | 1 |
| formule1.nl | 1 | 0 | 1 | 0 | 0 | 0 | 1 |
| ftm.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| github.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| insideevs.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| koninklijkhuis.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| news.ycombinator.com | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| racingnews365.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| reddit.com | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| specials.fd.nl | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| stopartex.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| symbolic.software | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| tamilguardian.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| technologyreview.com | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| theguardian.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| theverge.com | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| tweedekamer.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| vi.nl | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| **Totaal** | 296 | 25 | 160 | 4 | 51 | 56 | 139 |

Van de 296 links hadden er 160 een lege cachevermelding (54%), 25 geen vermelding (8%), 4 minder dan 300 tekens (1%), 51 tussen 300 en 1.799 (17%) en 56 minstens 1.800 (19%). Bij 139 van de 185 links zonder artikeltekst was wel een feedomschrijving bewaard (75%). RTL, NU.nl, AD en Telegraaf tellen samen 132 van de 160 lege vermeldingen (83%). De runlogs in de KV-metadata tonen op 30 en 31 december opnieuw directe HTTP 403 bij onder meer Telegraaf en Jina HTTP 401 bij onder meer AD, RTL, NU.nl en Telegraaf. Dat zijn voorbeelden uit afzonderlijke runs. De foutregistratie bewaart hoogstens één melding per host per run.

De twee metingen bestrijken verschillende publicatiedagen en bevestigen hetzelfde patroon voor lege cachevermeldingen. Een aaneengesloten productiemeting van een volledig etmaal met artikelreferenties ontbreekt. De dagfeed op één tijdstip mist eerder verdwenen kaarten en latere publicaties. De cache bevat geen betrouwbare labels per link voor betaalmuur, cookiemuur, JS-afhankelijke tekst of afkapping. Dat een artikel pas na JavaScript leesbaar werd, is in geen van deze metingen vastgesteld. Er zijn daarom geen betrouwbare volledige-dagpercentages per oorzaak of per bron.

### Gecontroleerde voorbeelden

De lege cachevermeldingen hieronder komen uit de export van 31 december. De drie tekstfragmenten komen uit de cache van 29 december. Voor die links leverde dezelfde extractor op de ontwikkelmachine met de lengtegrens evenveel tekens als in de cache en zonder die grens meer tekst.

| Bron | Opgeslagen artikeltekst | Waarneming |
|---|---|---|
| RTL Nieuws | `[]` | Leeg op kaart `2qw7awvl`. |
| NU.nl | `[]` | Leeg op kaart `ajdp7jt4`. |
| AD | `[]` | Leeg op kaart `ajdp7jt4`. |
| Telegraaf | `[]` | Leeg op kaart `ajdp7jt4`. |
| iCulture | “Apple werkt achter de schermen vaak aan veel meer functies…” | 2.334 tekens met de grens, 4.993 zonder. |
| Computable | “In dit nieuwsoverzicht van Computable: Security-incident bij BNG Bank…” | 2.186 tekens met de grens, 4.731 zonder. |
| NH Nieuws | “39 graden en geen zuchtje wind.” | 2.393 tekens met de grens, 4.195 zonder. |

Voor NOS en Bright waren de gecontroleerde pagina’s leesbaar en volledig volgens de referentie in de controle van 29 december. Voor The Hacker News leverde die controle een 403 op en is de volgende URL overgeslagen. De cachelengte van die hosts geeft geen bewijs voor een gedeeltelijke tekst. De artikel-URL’s en de overige voorbeelden staan bij de [meting van 29 december](https://github.com/ItsCrewz/nieuwsinkort/issues/1604#issuecomment-8194056269).

## Waar tekst verloren gaat

| Fase | Huidig gedrag |
|---|---|
| Feed | De parser kiest een korte omschrijving van maximaal 600 tekens. Voor gewone bronnen vergelijkt hij sinds #1641 ook langere feedvelden, waaronder `content:encoded`, en bewaart maximaal 3.000 tekens extra. Als de uitgever alleen een intro aanbiedt, ontbreekt de rest al bij ontvangst. [parse.ts, regel 159](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/parse.ts#L159), [parse.ts, regel 288](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/parse.ts#L288) |
| Volgorde en selectie | `samenvattingen()` bepaalt welke clusters in aanmerking komen. Daarna haalt `voorafArtikels()` tekst op via Jina en voor open en primaire bronnen, ververst het eerder opgehaalde artikelen en herberekent het de kandidaten. `budget()` bouwt vervolgens de invoer en roept de AI aan. Pas in `leesVerder()` volgt de generieke directe ophaalronde voor gewone artikelen zonder cachevermelding, met maximaal drie bronlinks per kaart en 120 per run in batches van 30. Bij die artikelen kan de eerste AI-invoer dus afhankelijk blijven van de feed of van tekst die via een voorbereidende route beschikbaar kwam. [index.ts, regels 227–235](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/index.ts#L227-L235), [run-samenvatten.ts, regels 340–385](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L340-L385), [run-samenvatten.ts, regel 781](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L781), [run-uitleg.ts, regel 67](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-uitleg.ts#L67) |
| Directe fetch | Voor gewone HTML-artikelen gebruikt de Fetcher een timeout van tien seconden en een leesgrens van circa 900.000 tekens. Een mislukte HTTP-respons levert geen alinea’s op. De URL-controle geldt bij de start en tijdens elke redirect. [ophalen.ts, regel 179](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L179), [url.ts, regel 2](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/url.ts#L2) |
| Extractie | `articleBody` uit JSON-LD krijgt voorrang zodra genoeg tekst overblijft. Anders kiest de extractor de langste reeks geschikte alinea’s, onderbroken bij een gat van meer dan 4.000 HTML-tekens. Korte alinea’s, tussenkopjes en veel lijstinhoud vallen weg. De limiet van circa 2.400 tekens stopt meestal op een alineagrens. [artikel.ts, regel 9](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L9), [artikel.ts, regel 42](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L42) |
| Jina | De Worker-hostlijst bepaalt welke hosts in aanmerking komen. Voor de AI kan `nieuweArtikels()` maximaal 20 Jina-kandidaten selecteren. Die selectie slaat onder meer feeds met minstens 150 tekens en links met voldoende cachetekst over. Daarna kan `verversArtikels()` maximaal acht links via Jina proberen, binnen het resterende verversquotum. Dat omvat eerder naar Jina gestuurde links en terugval bij een mislukte of te korte directe ophaalpoging. In `leesVerder()` blijven maximaal 15 plaatsen over binnen het gezamenlijke plafond van 20. De routes voor nieuwe artikelen kunnen ook een foutrespons als geprobeerd markeren. Succesvolle markdown wordt gefilterd en begrensd rond 2.400 tekens. Bij een HTTP-fout rapporteert de Worker alleen de statuscode. De precieze oorzaak van productie-401 blijft onbekend. [run-samenvatten.ts, regel 369](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L369), [artikel-verversen.ts, regel 53](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel-verversen.ts#L53), [artikel-verversen.ts, regels 116–122](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel-verversen.ts#L116-L122), [run-uitleg.ts, regel 103](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-uitleg.ts#L103), [ophalen.ts, regel 208](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L208), [artikel.ts, regel 99](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/artikel.ts#L99) |
| AI-invoer | De gewone basis blijft begrensd. Onder 70% komen bij nieuwe samenvattingen hooguit 1.500 tekens aanvullende tekst mee, mits er nieuwe hele zinnen zijn. Voor herzieningen en primaire/open bronnen gelden afzonderlijke invoerpaden. [run-samenvatten.ts, regel 688](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L688), [run-samenvatten.ts, regel 728](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/run-samenvatten.ts#L728), [samenvat-invoer.ts, regel 59](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/samenvat-invoer.ts#L59) |

Voor de open-bronnenroute bestaat een controle op onder meer betaal- en cookiemuren en TDM-voorbehoud. De algemene `runArt` geeft HTML rechtstreeks aan `artikelTekst` door. Een eventuele uitbreiding naar meer alinea’s moet de toegangscontrole vóór extractie regelen. De Worker gebruikt voor Jina uitsluitend de lijst met twaalf exacte hosts in `worker/src/jina-hosts.ts`. De lege lijst in `src/bronrechten.ts` stuurt deze route niet aan. De bestaande lijst legt een technische keuze van 25 december vast. Uitgeverstoestemming moet afzonderlijk zijn vastgelegd, zoals beschreven in het bronrechtendocument. [ophalen.ts, regel 148](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L148), [open-robots.ts, regel 108](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/open-robots.ts#L108), [jina-hosts.ts](../worker/src/jina-hosts.ts), [bronrechten.md](bronrechten.md)

## Opties

| Optie | Verwachte winst | Kosten, CPU en verzoeken | Toegang en bronvoorwaarden |
|---|---|---|---|
| Bestaande feedtekst benutten | Meteen extra context voor bronnen die lange feeds publiceren. Sinds #1641 beschikbaar, met de eerste winst vooral bij lange feedvelden zoals die van NOS en NH Nieuws. Bij een feed met alleen intro blijft de winst beperkt. | Geen extra netwerkverzoeken of aanbieder. Wat extra verwerking bij het parsen en meer AI-invoertokens binnen het bestaande budget. | NOS en NH Nieuws publiceren RSS. NOS stelt aparte voorwaarden aan RSS, waaronder niet-commercieel gebruik, en beperkt automatische toegang. Op de RSS-pagina van NH Nieuws staat geen licentie voor AI-samenvatting. Uitbreiding vraagt per feed een onderbouwde toestemmingstoets. [NOS-voorwaarden](https://over.nos.nl/organisatie/algemene-voorwaarden-nos/), [NH RSS](https://www.nhnieuws.nl/rss/) |
| Betere extractie van toegankelijke HTML | In de eerdere steekproef leverde dezelfde extractor zonder de lengtegrens circa 2,1× zoveel tekst op. Vergelijk daarna pas de alinea- en JSON-LD-regels met Readability op dezelfde pagina’s. AMP en paginering voegen alleen waarde toe waar ze daadwerkelijk bestaan. | Offline vergelijking zonder extra dienst. Een hogere limiet vergroot parseer- en opslagwerk. Readability vereist een DOM en moet op CPU en bundelgrootte gemeten worden. AMP en paginering kosten ieder extra subrequests, dus tel redirects en vervolgpagina’s mee. | Begin offline met testmateriaal waarvoor verwerking is toegestaan. DPG en NRC beperken geautomatiseerde extractie. Sla die uitgevers over bij een praktijkproef zonder toestemming, ook voor JSON-LD, AMP en vervolgpagina’s. Stop bij betaalmuur, cookiemuur of TDM-voorbehoud. Hanteer dezelfde URL-controle voor vervolgpagina’s vóór elk verzoek. [Mozilla Readability](https://github.com/mozilla/readability) |
| Eigen headless browser | Kan tekst opleveren die alleen met JavaScript verschijnt. De steekproef heeft zulke gevallen nog niet vastgesteld. De browser lost een uitgeversblokkade of toestemmingsvereiste niet op. | Cloudflare Browser Run Free heeft 10 browserminuten per dag. Browserwerk draait buiten de gewone parser, maar sessies, netwerkverkeer en extra integratie komen erbij. Eerst sessietijd en verzoeken meten. | Laat DPG, NRC en Telegraaf buiten een renderproef zonder toestemming. De gemeten cookiemuur bij RTL en HTTP 403 bij Telegraaf zijn stopcondities. Pas dezelfde publieke adrescontrole toe op navigatie, redirects en subresources. [Cloudflare Browser Run-prijzen](https://developers.cloudflare.com/browser-run/pricing/) |
| Officiële feed of gelicentieerde API | Voor uitgevers die de Worker weigeren is dit de aangewezen route naar volledige tekst als zij die aanbieden. De dekking hangt af van de afspraken. | Kosten en limieten per uitgever opvragen. Verwerking van gestructureerde tekst is naar verwachting lichter dan browserrendering. Bundel verzoeken en cache binnen contract en Worker-budget. | FD biedt volledige tekst voor analyse en datamining via licenties. Laat voor AI-samenvattingen en publicatie van de uitkomst expliciet vastleggen wat de licentie dekt. Mediahuis noemt een API met expliciete toestemming als mogelijke route voor geautomatiseerde toegang. Joey beslist bij kosten, accounts, secrets, wijziging van voorwaarden of bronnenlijst. [FD Zakelijk](https://zakelijk.fd.nl/channelpartners/), [Mediahuis](https://www.mediahuis.nl/nl/gebruiksvoorwaarden) |

De 10 ms CPU op Workers Free geldt voor de gewone Worker-HTTP-aanroep. Artikelverzoeken en extractie draaien in `Fetcher.fetch()`, een Durable Object. Cloudflare documenteert daar standaard 30 seconden actieve CPU per aanroep, exclusief netwerkwachttijd. Meet de verwerkingskosten per Fetcher-batch en houd de bestaande bovengrens van 50 subrequests per aanroep, inclusief redirects, en de bestaande cache- en AI-budgetten aan. [Fetcher](https://github.com/ItsCrewz/nieuwsinkort/blob/24852aaff63d3134df3a8bf755ab808a10383eb1/worker/src/ophalen.ts#L317-L330), [Workers-limieten](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects-limieten](https://developers.cloudflare.com/durable-objects/platform/limits/)

### Toets voor de bestaande Jina-hosts

| Uitgever of host | Bevinding voor verdere inzet van Jina |
|---|---|
| AD, NU.nl, Parool, Trouw, Volkskrant en Tweakers | DPG beperkt hergebruik zonder voorafgaande schriftelijke toestemming en bevat een expliciet voorbehoud voor geautomatiseerde tekstreproductie voor TDM. De onderzochte voorwaarden geven geen grond voor uitbreiding via een tussenpartij. [DPG](https://privacy.dpgmedia.nl/nl/document/gebruiksvoorwaarden) |
| NRC en Telegraaf | NRC verbiedt geautomatiseerde toegang zonder expliciete toestemming. De voorwaarden van Mediahuis Nederland beperken ook gebruik in samenvattingsdiensten. Voor deze route is een aparte afspraak nodig. [NRC](https://www.nrc.nl/auteursrecht-databankrecht/), [Mediahuis](https://www.mediahuis.nl/nl/gebruiksvoorwaarden), [De Telegraaf bij Mediahuis](https://www.mediahuis.nl/nl/merken/de-telegraaf) |
| FD | De zakelijke licentieroute dekt specifieke vormen van gebruik. Er is geen afspraak voor deze Jina-route vastgesteld. [FD Zakelijk](https://zakelijk.fd.nl/channelpartners/) |
| RTL Nieuws | De meting laat een cookiemuur zien. Voor doorgifte aan Jina is in dit onderzoek geen toestemming vastgesteld. |
| AndroidPlanet en iCulture | Voor verdere verwerking via Jina is in dit onderzoek geen uitgeverstoestemming vastgesteld. |

Jina stelt zelf als voorwaarde dat gebruik geen rechten van derden schendt. Een sleutel kan authenticatie bij Jina regelen. Of die sleutel de productie-401 verhelpt, is onbekend. Advies is de bestaande route niet uit te breiden zonder gedocumenteerde uitgeverstoestemming en Joeys akkoord over account, secret, kosten en voorwaarden. [Jina-voorwaarden](https://jina.ai/legal), [Jina-meting van 29 december](https://github.com/ItsCrewz/nieuwsinkort/issues/1604#issuecomment-8195479236)

## Advies

Begin in [#1896](https://github.com/ItsCrewz/nieuwsinkort/issues/1896) met een inventarisatie van de beschikbare snapshots en labels voor één volledige Amsterdamse publicatiedag. Leg per unieke link en versie tijd, host, ophaalroute, beknopte foutcategorie, feedlengte, aantal uitgelezen alinea’s, expliciete afkapping en feitelijke AI-invoerbron vast. Gebruik bestaande snapshots of diagnostiek en maak voor ontbrekende gegevens een apart wijzigingsvoorstel. Bewaar geen volledige HTML of artikeltekst in de diagnose. Kies per host verspreid over de dag een controlemonster. Vergelijk bij toegestane pagina’s de opgeslagen tekst met de zichtbare hoofdtekst tot en met de laatste inhoudelijke alinea. Label elke link volledig, gedeeltelijk, leeg of niet beoordeeld en bewaar de reden apart. Een 403 zonder concrete muurmelding blijft een toegangsweigering. JS telt pas als oorzaak wanneer de toegestane, gerenderde pagina aantoonbaar inhoud toevoegt.

Draai daarna de huidige en aangepaste extractor offline op dezelfde toegestane referenties, eerst met en zonder de lengtegrens. Meet gewonnen alinea’s, toegevoegde ruis en verwerkingstijd. Verifieer tegelijk bij nieuwe kaarten onder 70% dat de extra invoer uit #1641 echte bronzinnen toevoegt en dat promotietekst wegblijft. Pas na die uitkomst een vervolg-PR overwegen voor een beperkte verbetering binnen de bestaande CPU-, opslag-, AI- en frontendbudgetten.
