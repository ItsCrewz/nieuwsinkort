# Dubbele artikelen, onderzoek #1608

Dezelfde bankuitval bleef op 29 december 2026 in alle zeven onderzochte openbare opnamen terugkomen. In de gekoppelde opnamen van 29 en 31 december stonden de bankdubbelen al in KV en bleven ze zichtbaar in de dagfeed. In een handmatige steekproef buiten banknieuws hadden 6 van 117 kaarten zonder automatische treffer een bevestigd dubbel. Begin met een offline replay van gebeurteniskenmerken op gelabelde voorbeelden. Gebruik pas daarna een gebeurteniskoppeling bij publicatie.

## Meting

De tabel toont de automatische indicatie uit [het dagrapport](dagrapport.md). Van een herkende groep met drie kaarten telt de detector er twee als overbodig. De noemer is het aantal kaarten na clientvalidatie en selectie voor dat oppervlak. Dezelfde groep kan in verschillende opnamen terugkomen. De tijden zijn Amsterdams. Bij gekoppelde opnamen staat de generatietijd van beide exports in de tabel. Home volledig telt op deze opnamen mobiel en desktop gelijk.

| Dag en tijd | Openbare dagfeed | Home volledig | Nederland | KV `uur` van dezelfde generatie |
| --- | ---: | ---: | ---: | ---: |
| 25 dec. 11.15 | 0/168 | 0/28 | 0/63 | onbekend |
| 29 dec. 11.00 | 4/169 | 1/28 | 2/61 | onbekend |
| 29 dec. 11.30 | 6/197 | 1/28 | 3/66 | onbekend |
| 29 dec. 14.15 | 5/229 | 2/28 | 3/82 | onbekend |
| 29 dec. 17.45 | 4/171 | 1/28 | 3/58 | onbekend |
| 29 dec. 18.15 | 4/166 | 1/28 | 3/56 | onbekend |
| 29 dec. 21.45 | 3/153 | 1/28 | 2/46 | 3/153 |
| 29 dec. 23.45 | 3/163 | 1/28 | 2/53 | onbekend |
| 30 dec. 12.30 | 0/243 | 0/28 | 0/81 | 0/244 |
| 30 dec. 21.45 | 1/240 | 0/28 | 1/69 | 1/241 |
| 31 dec. 14.00 | 1/200 | 0/28 | 0/69 | onbekend |
| 31 dec. 16.45 | 1/208 | 0/28 | 0/59 | onbekend |
| 31 dec. 17.00 | 1/210 | 0/28 | 0/58 | onbekend |
| 31 dec. 22.00 | 2/214 | 0/28 | 1/54 | 2/215 |
| 31 dec. 22.15 | 2/217 | 0/28 | 1/56 | 2/218 |
| 31 dec. 22.30 | 2/212 | 0/28 | 1/52 | 2/213 |
| 1 jan. 2027, 09.00 | 0/85 | 0/28 | 0/37 | onbekend |
| 2 jan. 2027, 08.00 | 0/55 | 0/28 | 0/22 | onbekend |

De oudere titelmeting vond in alle rijen nul dubbelen. De nieuwe detector is vooral op bankgevallen afgesteld. Voor uren zonder opname blijft het aandeel onbekend. Nul treffers op 1 en 2 januari geven geen uitsluitsel over het dagpercentage.

De openbare opnamen van 29 december komen uit eerder opgeslagen responsen, waaronder die van [11.30 en 17.45](../tests/fixtures/1616/manifest-2912.json). Voor 30 en 31 december en 1 januari zijn lokale exports van `/data.json` gebruikt. De opname van 2 januari is rechtstreeks van de site gelezen. Voor openbare responsen zonder vastgelegde meettijd gebruiken we de gerapporteerde generatietijd.

### Vergelijking met KV

Zes read-only exports van KV `uur` uit eerdere livecontroles hebben exact dezelfde generatietijd als hun openbare opname. De [regressietest](../tests/regressie/bankstoring-meting-1608.test.ts) rekent de dagfeed, Nederland en Home op mobiel en desktop opnieuw uit voor elke afzonderlijke [geschoonde opname](../tests/fixtures/1616/opnamen-1608.json). De fixtures bewaren kaart-ID’s, selectievelden en de kaarttekst van de beoordeelde groepen per bron. Overige tekst is gemaskeerd en linkpaden zijn gepseudonimiseerd. Bij het schonen zijn de kaartstatussen, Home-volgorde en automatische groepen vergeleken met de volledige exports. Home en Nederland op KV zijn een toepassing van dezelfde clientselectie op de export, terwijl de openbare feed ook de verwerking in Pages heeft doorlopen.

| Gelijke generatie | Gecontroleerde uitkomst in KV en openbare feed | Alleen in KV |
| --- | --- | --- |
| 29 dec. 21.45 | De bankuitval telt twee kaarten en de uitkeringsvertraging drie. Beide groepen hebben dezelfde leden in KV en openbaar. Samen zijn 3 van 153 kaarten overbodig. | Geen |
| 30 dec. 12.30 | De detector geeft nul treffers aan beide kanten. De handcontrole bevestigt in de openbare feed twee extra kaarten over Leverkusen en vuurwerkoverlast. In KV zijn het er drie. | `bv6eg7x2` (NRC) is een derde kaart over dalende meldingen van vuurwerkoverlast. Het openbare exemplaar `68rfigcy` vermeldt NRC naast RTL Nieuws en AD. |
| 30 dec. 21.45 | De detector paart een lopende storing bij BNG aan een waarschuwing van het NCSC over bredere cyberactiviteit. De handcontrole beoordeelt het als twee verschillende feiten in beide opnamen. | `47kvm5ul`, over de diefstal van gegevens van NS-sollicitanten |
| 31 dec. 22.00, 22.15 en 22.30 | In alle drie de paren blijft het NIBC-duo los. De derde automatische kandidaat is het ASN-overzicht, dat eigen nieuws bevat. | Telkens `6uroq5e6`, over een losgeldeis na de Ubeeo-hack |

De zes vergelijkingen bevatten geen kaart-ID die uitsluitend openbaar voorkomt. Een ontbrekend ID kan bij samenvoegen zijn opgegaan in een andere kaart. De archieven bevatten geen passend `data-vooraf` en Cloudflare weigerde de aanvullende live KV-lezing. De Worker overschrijft beide sleutels bij publicatie. [Publicatiecode, regel 101](../worker/src/run-opslaan.ts)

### Gecontroleerde steekproef

De handcontrole vergelijkt de bestaande labels van 25 december met de automatische telling en beoordeelt de bankkandidaten op 29 december om 17.45 en 31 december om 22.00. De onafhankelijke selectie uit kaarten zonder treffer staat hieronder. Per groep vergelijken we de concrete gebeurtenis en de getroffen dienst of het gevolg aan de hand van kop en beschikbare kaarttekst. Een groep draagt één overbodige kaart per bevestigd extra lid bij. Een onbesliste kaart heeft onvoldoende bewijs voor samenvoeging zonder verlies van een eigen nieuwsfeit. De aantallen gelden voor de beoordeelde groepen in deze opnamen en geven een ondergrens voor de hele dagfeed.

| Openbare opname | Bevestigde groepen | Bevestigde overbodige kaarten | Onbesliste kaarten |
| --- | ---: | ---: | ---: |
| 25 dec. 11.15 | 9 | 17/168 | 0 |
| 29 dec. 17.45 | 2 | 4/171 | 0 |
| 31 dec. 22.00 | 1 | 1/214 | 1 |

- **25 december.** De [gelabelde opname](../tests/fixtures/joey/dagontdubbel-2512.json) bevat negen groepen met 19 overbodige kaarten op 179 invoerkaarten. Twee groepsleden vallen weg bij de client, waardoor alle negen groepen samen 17 overbodige kaarten overhouden. De detector vindt er nul.
- **29 december.** De uitval bij de drie banken en de latere uitkeringen door het BNG-incident vormen elk een groep van drie kaarten. Op heel Home is één kaart overbodig (zowel mobiel als desktop). In Nederland zijn er drie overbodig, verdeeld over beide groepen.
- **31 december.** De specifieke kaarten van Security.nl en NU.nl bevestigen één dubbel over de sluiting van de NIBC-spaartoegang. Het overzicht telt als één onbesliste kaart omdat het ook eigen nieuws over ASN bevat. Home toont alleen dat overzicht. Nederland toont de NU.nl-kaart en het overzicht. Daar staat dus nul bevestigd dubbel en één onbesliste koppeling, terwijl de detector één kaart als overbodig telt. De drie gekoppelde avondopnamen hebben dezelfde kandidaatleden en beoordeling in de openbare dagfeed en in `uur`.

### Steekproef zonder automatische treffer

Per openbare dagfeed namen we de eerste 24 kaart-ID’s na oplopende sortering op SHA-256 van `1608:<kaart-id>`. De populatie bestaat uit de kaarten na clientvalidatie die buiten alle automatische groepen vallen. Voor iedere getrokken kaart vergeleken we de kop met de koppen in de volledige dagfeed, over rubrieken heen, en lazen we de beschikbare kern en samenvatting bij plausibele tegenhangers. We tellen een treffer per getrokken kaart met minstens één bevestigde tegenhanger. Drie getrokken kaarten over bankstoringen of hun directe gevolgen staan buiten de telling. Een onbesliste kaart blijft in de noemer.

| Openbare opname | Kaarten zonder treffer | Getrokken buiten banknieuws | Met bevestigd dubbel | Onbeslist |
| --- | ---: | ---: | ---: | ---: |
| 29 dec. 17.45 | 165 | 22 | 0 | 0 |
| 30 dec. 12.30 | 243 | 23 | 2 | 0 |
| 31 dec. 22.00 | 211 | 24 | 2 | 1 |
| 1 jan. 09.00 | 85 | 24 | 2 | 0 |
| 2 jan. 08.00 | 55 | 24 | 0 | 0 |
| **Totaal** | | **117** | **6 (5,1%)** | **1** |

| Getrokken kaart en tegenhangers | Beoordeling |
| --- | --- |
| `15mfv5ci` en `47jf7k49` | RTL Nieuws en onder meer NOS en NU.nl melden dezelfde vondst van het achtste slachtoffer in Leverkusen. |
| `68rfigcy` en `9edis8w5` | RTL Nieuws, AD en NRC beschrijven de dalende meldingen van vuurwerkoverlast vóór de jaarwisseling. Het KV-exemplaar van NRC zit buiten de openbare steekproef. |
| `47kvdf0f` en `019g8rd1` | NOS en RTL Nieuws melden dat dezelfde Haagse vreugdevuren wegens verwachte wind eerder zijn aangestoken. |
| `aljat82z` en `722pz2o9` | The Hacker News, The Decoder en Security.nl beschrijven hetzelfde Amerikaanse overheidsadvies over de uitfasering van beveiligingsstandaarden. |
| `cggcp1pj` en `8hy1xdim` | NU.nl en AD noemen in hun overzicht hetzelfde dodelijke vuurwerkincident in Oldenzaal als de afzonderlijke RTL Nieuws-kaart. |
| `cz8xnir3`, `28prj5wm` en `d8k4ibpz` | NU.nl, Telegraaf, RTL Nieuws en AD melden dezelfde hoofdprijs op twee halve loten. De kaart met de volledige trekkingsuitslag heeft een ander bereik. |
| `12h5c6n9` en `7q9qysre` | Onbeslist. The Verge noemt verplaatsing van de parade in Californië, RTL Nieuws noemt afgelasting. |

De zes bevestigde groepen vertegenwoordigen zeven overbodige kaarten in de onderzochte openbare opnamen. Het aandeel van 5,1% meet **getrokken kaarten met een tegenhanger** in deze detector-negatieve steekproef. Het percentage overbodige kaarten voor alle uren en de volledige site blijft onbekend. De uitkomst op 1 januari laat zien hoeveel er achter nul automatische treffers kan zitten.

### Gemeten patronen en bronnen

- **Andere woorden en ander tijdvenster.** Op 29 december beschrijven `4emnoqdw` (“Inloggen bij diverse banken mislukt”, NU.nl, Security.nl en AD) en `47rnyg36` (drie banken met cyberproblemen, onder meer NOS en RTL Nieuws) dezelfde uitval. De vroege Ayvens-kaart `0jkcp39h` van 07.24 (AD en Telegraaf) en de bredere hero uit de ochtend horen bij dezelfde episode. Bronnen gebruiken zowel dienstgevolgen als cyberactiviteit in de kop.
- **Update en rubriek.** `47rnyg36` krijgt meerdere koppen en bronsets, en staat om 11.30 in Buitenland en om 17.45 in Nederland. Tweakers meldt dezelfde spaartoegang in Tech onder `alun5j1l`. De klantbeperking blijft inhoudelijk relevant bij het bundelen. De uitkeringsvertraging bij gemeenten vormt een ander feit. Ook die verschijnt in Nederland en Tech, onder meer bij RTL Nieuws, FD, Bright, Security.nl en Computable.
- **Fotohero en lijstkaart.** #1607 toont de bankuitval tegelijk als fotohero en als kaart in Nederland. Home kan twee afzonderlijke artikel-ID’s uit dezelfde groep renderen. De layout kiest een hero en lijstkaarten uit de bestaande kaarten ([redactie.tsx:250](../src/redactie.tsx)). De dubbelen staan al in de data.
- **Hetzelfde probleem op een latere dag.** Op 31 december staan `7moibxwa` (Security.nl, Tech, 09.54) en `3ee6xnki` (NU.nl, Nederland, 10.33) in alle zes opnamen los. Beide melden dat klanten door aanhoudende cyberactiviteiten niet bij hun NIBC-spaarrekening kunnen. Om 22.00 komt ook `ajdp7jt4` mee in de automatische groep, een overzicht met onder meer FD, AD, NOS en RTL Nieuws. Bij de episodevergelijking moet de 31-decemberbeperking apart toetsbaar blijven van het 29-decembergeval.

## Waar de koppeling ontbreekt

1. **Binnenkomst en feedclustering.** De Worker laat een genormaliseerde bronlink maar één keer door ([run-samenvatten.ts:43–94](../worker/src/run-samenvatten.ts)). Daarna worden de groepen per run gevormd op titel, beschrijving en onder meer eigennamen ([run-samenvatten.ts:96–126](../worker/src/run-samenvatten.ts), [cluster.ts:167–233](../worker/src/cluster.ts)). Die indeling bepaalt welke berichten samen de samenvattingsfase ingaan ([index.ts:225–231](../worker/src/index.ts)). Een latere dagpass kan de gepubliceerde kaarten alsnog bundelen.
2. **Tussen cron-runs.** De wachtrij herkent een vorige kandidaat via clustersleutel of genormaliseerde bronlink. Voor bestaande samenvattingen probeert de Worker bronlinks en vervolgens een hash van titelwoorden plus rubriek ([run-samenvatten.ts:475–483](../worker/src/run-samenvatten.ts), [run-samenvatten.ts:835–837](../worker/src/run-samenvatten.ts), [clusterhash.ts:4–11](../worker/src/clusterhash.ts)). Een nieuwe URL met een anders verwoorde kop kan beide routes missen. De hash identificeert de titelvariant binnen een rubriek.
3. **Vóór publicatie.** Na het bouwen en herindelen van de kaarten voert de Worker dagverificatie uit ([run-media.ts:180–189](../worker/src/run-media.ts)). Automatische koppeling vereist minstens 0,90 en verenigbare feiten. Twijfelparen kunnen naar de bestaande externe LLM-keten, maximaal drie batches. Een groep groeit alleen als alle kruisparen voldoen ([dagverificatie.ts:17–47](../worker/src/dagverificatie.ts), [dagverificatie.ts:88–145](../worker/src/dagverificatie.ts), [dagontdubbel.ts:272–296](../src/dagontdubbel.ts)). In de fixture van 10.45 scoort het gemelde paar 0,400 op de deterministische vergelijking en 0,600 in de kandidatenlijst. Die tweede score is alleen aanleiding voor verificatie. De opname toont het gemiste dubbel, maar bevat geen uitsluitsel over een daadwerkelijk LLM-oordeel of het beschikbare budget in die run.
4. **Openbare dagfeed.** Bij het combineren van routine- en uurkaarten gebruikt Pages ID’s, bronlinks en verhaalregels ([dagdata.ts:152–230](../src/dagdata.ts), [dagdata.ts:279](../src/dagdata.ts)). De openbare hoofdselectie volgt de deterministische dagpass ([dagdata.ts:86–117](../src/dagdata.ts)) of een al voorbereide respons ([dagdata.ts:301–325](../src/dagdata.ts)). De gekoppelde exports van 29 en 31 december tonen dat de bevestigde bankdubbelen vóór Pages al in KV staan. Om 12.30 op 30 december bevat KV bovendien een extra kaart over vuurwerkoverlast waarvan de bron openbaar bij een andere kaart staat. Zonder de bijbehorende bronfeeds van 29 december is niet vast te stellen welke vroege clusteringregel ieder afzonderlijk lid liet passeren.

## Opties

| Optie | Verwachte winst op de gemeten gevallen | Risico op valse samenvoegingen | Kosten, CPU en budget |
| --- | --- | --- | --- |
| Gebeurteniskenmerken op basis van organisatie, dienst, gebeurtenistype, tijd en plaats | Vangt inlog- en spaartoegangparafrases uit verschillende rubrieken, mits de broncontext de episode ondersteunt. | Dezelfde bank en cyberoorzaak kunnen terugkeren. Een overzicht kan meerdere incidenten beschrijven. Eis samenhang per paar en behoud beperkende feiten. | Geen extra AI of KV. Bereken kenmerken één keer per kaart en begrens kandidaten via een index op kenmerken. Meet Worker-CPU vóór activering. |
| Een persistente gebeurtenisindex over runs en rubrieken | Koppelt een herschreven kop of nieuwe uitgever aan een eerder bevestigde episode. De index heeft eerst een betrouwbare overeenkomst nodig. | Een verkeerde koppeling kan blijven doorwerken. Twee storingen op één dag vereisen aparte episodes en een update of herstel kan nieuwe informatie zijn. | Begrensde Runner-DO-opslag kan binnen bestaande quota passen. Meet opslaggrootte, schrijfvolume en zoektijd. |
| Bestaande LLM-verificatie voor twijfelparen | Kan parafrases met weinig woordoverlap herkennen, zoals in het bankpaar van 10.45, zolang ze als kandidaat aangeboden worden. | Modeloordeel kan wisselen of een gevolg met de oorzaak verwarren. Bij onzekerheid, veto of uitgeput budget blijven kaarten apart. | Binnen de bestaande drie batches en providerlimieten. Meer kandidaten verdringen andere gevallen en kosten CPU en tokens. Geen verhoging van het Workers AI-neuronbudget. |
| Embeddings voor kandidaatselectie | Kunnen woordarme of onverwachte parafrases buiten banknieuws voordragen. De winst is nog niet gemeten. | Een globale drempel verwart één onderwerp met één episode, vooral bij opvolgend nieuws of verzamelkoppen. | Vereist inferentie en eventueel vectoropslag. Eerst offline benchmark en akkoord voor eventuele kosten. |

De eerdere poging in [PR #1631](https://github.com/ItsCrewz/nieuwsinkort/pull/1631) liet in de laatste offline replay geen nieuwe samenvoegingen op de zes bankopnamen zien. Review vond ook afhankelijkheid van de plaats van de samenvoegstap. Dat ondersteunt een replay met dezelfde Worker- en Pages-invoer vóór een nieuwe publicatiewijziging.

## Advies en bewaking

- Bouw in een vervolg eerst een offline replay met gebeurteniskenmerken en botsende feiten als veto. Gebruik de bankkaarten van 29 en 31 december en de gelabelde voorbeelden buiten banknieuws, inclusief de gemiste vondst in Leverkusen en de twee halve loten. Voor #1607 is de uitkomst één kaart op Home en één in Nederland, in beide invoervolgordes. Behoud alle geldige bronlinks, beelden en de spaartoegangsbeperking. Uitkeringen, herstel, de lokale gevolgen in Amsterdam en een afzonderlijke episode blijven apart. Meet kandidaatdekking, foutieve bundelingen, CPU en extra opslag vóór een keuze voor productie.
- Gebruik één dagelijkse rapportagetaak rond #1616. Bewaar minimaal de afgesproken meetmomenten 12.00 en 21.00 met openbare respons en, waar beschikbaar, gelijklopende read-only KV-exports. Tel per oppervlak de hoogste dagwaarde en het aantal terugkerende dubbelgroepen. Neem per dag een vaste steekproef onder kaarten zonder treffer, zodat missers buiten banknieuws zichtbaar blijven. Geef ontbrekende opnamen en onbesliste gevallen als onbekend weer.
- Laat de taak één GitHub-issue per afwijkende dag openen of bijwerken bij gemeten overschrijding van de doelen uit #1469. Hanteer minder dan 2% overbodige kaarten per oppervlak en minder dan 1% foutieve clusters volgens #1618. Voeg groep-ID’s, tijdstippen, bronlabels, tellers en noemers toe. Zolang de dekking of beoordeling onvoldoende is, blijft slagen onbekend.

De publicatiewijziging en de dagelijkse taak zijn vervolgwerk. Voor dit rapport is het bestaande meetpad gebruikt.
