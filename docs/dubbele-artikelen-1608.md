# Dubbele artikelen, onderzoek #1608

Dezelfde bankuitval bleef op 29 december 2026 in alle zes onderzochte openbare opnamen terugkomen. Op 31 december stonden twee kaarten over dezelfde NIBC-spaarstoring al los in de uur-Worker en bleven zij los in de openbare dagfeed. Begin met een offline replay van gebeurteniskenmerken op gelabelde voorbeelden. Gebruik pas daarna een gebeurteniskoppeling bij publicatie.

## Meting

De tabel telt per opname en per oppervlak de overbodige kaarten. Van een herkende groep met drie kaarten zijn er twee overbodig. De noemer is het aantal kaarten in dat oppervlak. Dezelfde groep kan in verschillende opnamen terugkomen. De meettijden zijn Amsterdams. De telling komt uit [het dagrapport](dagrapport.md), dat op deze opnamen mobiel en desktop gelijk telt.

| Dag en tijd | Openbare dagfeed | Home volledig | Nederland | KV `uur` van dezelfde generatie |
| --- | ---: | ---: | ---: | ---: |
| 29 dec. 11.00 | 4/169 | 1/28 | 2/61 | onbekend |
| 29 dec. 11.30 | 6/197 | 1/28 | 3/66 | onbekend |
| 29 dec. 14.15 | 5/229 | 2/28 | 3/82 | onbekend |
| 29 dec. 17.45 | 4/171 | 1/28 | 3/58 | onbekend |
| 29 dec. 18.15 | 4/166 | 1/28 | 3/56 | onbekend |
| 29 dec. 23.45 | 3/163 | 1/28 | 2/53 | onbekend |
| 31 dec. 14.00 | 1/200 | 0/28 | 0/69 | onbekend |
| 31 dec. 16.45 | 1/208 | 0/28 | 0/59 | onbekend |
| 31 dec. 17.00 | 1/210 | 0/28 | 0/58 | onbekend |
| 31 dec. 22.00 | 2/214 | 0/28 | 1/54 | 2/215 |
| 31 dec. 22.15 | 2/217 | 0/28 | 1/56 | 2/218 |
| 31 dec. 22.30 | 2/212 | 0/28 | 1/52 | 2/213 |
| 1 jan. 2027, 09.00 | 0/85 | 0/28 | 0/37 | onbekend |
| 2 jan. 2027, 08.00 | 0/55 | 0/28 | 0/22 | onbekend |

De oudere titelmeting vond in alle rijen nul dubbelen. Ook de nieuwe teller heeft blinde vlekken. In de [gelabelde opname van 25 december](../tests/fixtures/joey/dagontdubbel-2512.json) staan negen paren op 179 invoerkaarten, terwijl het dagrapport nul dubbelen meldt op de 168 kaarten die na de clientvalidatie overblijven. De tabel biedt waarnemingen, met een teller die vooral op bankgevallen is afgesteld. Voor 30 december en voor de overige uren is het aandeel onbekend. Nul treffers op 1 en 2 januari bewijzen geen dagpercentage. Het incidentoverzicht met ASN-maatregelen wordt op 31 december als derde lid geteld. De twee specifiek op NIBC gerichte kaarten vormen het duidelijke dubbel. Het overzicht heeft ook een eigen nieuwsfeit over ASN, waardoor samenvoegen zonder behoud van die inhoud fout kan zijn.

De opnamen van 29 december komen uit eerder opgeslagen openbare responsen, waaronder de [reproduceerbare fixtures van 11.30 en 17.45](../tests/fixtures/1616/manifest-2912.json). Voor 31 december en 1 januari zijn lokale exports van `/data.json` gebruikt. De opname van 2 januari is rechtstreeks van de site gelezen. De drie KV-opnamen zijn lokale exports van `uur` en hebben dezelfde generatietijd als de betreffende openbare respons. De dubbele koppen en ID’s staan al in die exports. De API-weergave telt één kaart minder per opname, terwijl de dubbelgroep gelijk blijft. Live KV lezen is geweigerd door Cloudflare. Er kwamen geen passende historische `data-vooraf`-exports beschikbaar. De twee KV-sleutels worden tijdens het publiceren overschreven ([run-opslaan.ts:101](../worker/src/run-opslaan.ts)). Door het dagrapport ook op een opgeslagen `uur`-export als invoer te draaien, is de kaarttelling afzonderlijk te controleren. Voor de openbare respons geldt het werkelijke meetmoment of, bij exports zonder vastgelegde meettijd, de gerapporteerde generatietijd.

### Gemeten patronen en bronnen

- **Andere woorden en ander tijdvenster.** Op 29 december beschrijven `4emnoqdw` (“Inloggen bij diverse banken mislukt”, NU.nl, Security.nl en AD) en `47rnyg36` (drie banken met cyberproblemen, onder meer NOS en RTL Nieuws) dezelfde uitval. De vroege Ayvens-kaart `0jkcp39h` van 07.24 (AD en Telegraaf) en de bredere hero uit de ochtend horen bij dezelfde episode. Bronnen gebruiken zowel dienstgevolgen als cyberactiviteit in de kop.
- **Update en rubriek.** `47rnyg36` krijgt meerdere koppen en bronsets, en staat om 11.30 in Buitenland en om 17.45 in Nederland. Tweakers meldt dezelfde spaartoegang in Tech onder `alun5j1l`. De klantbeperking blijft inhoudelijk relevant bij het bundelen. De uitkeringsvertraging bij gemeenten vormt een ander feit. Ook die verschijnt in Nederland en Tech, onder meer bij RTL Nieuws, FD, Bright, Security.nl en Computable.
- **Fotohero en lijstkaart.** #1607 toont de bankuitval tegelijk als fotohero en als kaart in Nederland. Home kan twee afzonderlijke artikel-ID’s uit dezelfde groep renderen. De layout kiest een hero en lijstkaarten uit de bestaande kaarten ([redactie.tsx:250](../src/redactie.tsx)). De dubbelen staan al in de data.
- **Hetzelfde probleem op een latere dag.** Op 31 december staan `7moibxwa` (Security.nl, Tech, 09.54) en `3ee6xnki` (NU.nl, Nederland, 10.33) in alle zes opnamen los. Beide melden dat klanten door aanhoudende cyberactiviteiten niet bij hun NIBC-spaarrekening kunnen. Om 22.00 komt ook `ajdp7jt4` mee in de automatische groep, een overzicht met onder meer FD, AD, NOS en RTL Nieuws. Bij de episodevergelijking moet de 31-decemberbeperking apart toetsbaar blijven van het 29-decembergeval.

## Waar de koppeling ontbreekt

1. **Binnenkomst en feedclustering.** De Worker laat een genormaliseerde bronlink maar één keer door ([run-samenvatten.ts:43–94](../worker/src/run-samenvatten.ts)). Daarna worden de groepen per run gevormd op titel, beschrijving en onder meer eigennamen ([run-samenvatten.ts:96–126](../worker/src/run-samenvatten.ts), [cluster.ts:167–233](../worker/src/cluster.ts)). Die indeling bepaalt welke berichten samen de samenvattingsfase ingaan ([index.ts:225–231](../worker/src/index.ts)). Een latere dagpass kan de gepubliceerde kaarten alsnog bundelen.
2. **Tussen cron-runs.** De wachtrij herkent een vorige kandidaat via clustersleutel of genormaliseerde bronlink. Voor bestaande samenvattingen probeert de Worker bronlinks en vervolgens een hash van titelwoorden plus rubriek ([run-samenvatten.ts:475–483](../worker/src/run-samenvatten.ts), [run-samenvatten.ts:835–837](../worker/src/run-samenvatten.ts), [clusterhash.ts:4–11](../worker/src/clusterhash.ts)). Een nieuwe URL met een anders verwoorde kop kan beide routes missen. De hash identificeert de titelvariant binnen een rubriek.
3. **Vóór publicatie.** Na het bouwen en herindelen van de kaarten voert de Worker dagverificatie uit ([run-media.ts:180–189](../worker/src/run-media.ts)). Automatische koppeling vereist minstens 0,90 en verenigbare feiten. Twijfelparen kunnen naar de bestaande externe LLM-keten, maximaal drie batches. Een groep groeit alleen als alle kruisparen voldoen ([dagverificatie.ts:17–47](../worker/src/dagverificatie.ts), [dagverificatie.ts:88–145](../worker/src/dagverificatie.ts), [dagontdubbel.ts:272–296](../src/dagontdubbel.ts)). In de fixture van 10.45 scoort het gemelde paar 0,400 op de deterministische vergelijking en 0,600 in de kandidatenlijst. Die tweede score is alleen aanleiding voor verificatie. De opname toont het gemiste dubbel, maar bevat geen uitsluitsel over een daadwerkelijk LLM-oordeel of het beschikbare budget in die run.
4. **Openbare dagfeed.** Bij het combineren van routine- en uurkaarten gebruikt Pages ID’s, bronlinks en verhaalregels ([dagdata.ts:152–230](../src/dagdata.ts), [dagdata.ts:279](../src/dagdata.ts)). De openbare hoofdselectie volgt de deterministische dagpass ([dagdata.ts:86–117](../src/dagdata.ts)) of een al voorbereide respons ([dagdata.ts:301–325](../src/dagdata.ts)). De 31-decemberexports tonen voor de terugkerende NIBC-kaarten geen uitbreiding van de dubbelgroep door Pages. Zonder de bijbehorende bronfeeds van 29 december is niet vast te stellen welke vroege clusteringregel ieder afzonderlijk lid liet passeren.

## Opties

| Optie | Verwachte winst op de gemeten gevallen | Risico op valse samenvoegingen | Kosten, CPU en budget |
| --- | --- | --- | --- |
| Gebeurteniskenmerken op basis van organisatie, dienst, gebeurtenistype, tijd en plaats | Vangt inlog- en spaartoegangparafrases uit verschillende rubrieken, mits de broncontext de episode ondersteunt. | Dezelfde bank en cyberoorzaak kunnen terugkeren. Een overzicht kan meerdere incidenten beschrijven. Eis samenhang per paar en behoud beperkende feiten. | Geen extra AI of KV. Bereken kenmerken één keer per kaart en begrens kandidaten via een index op kenmerken. Meet Worker-CPU vóór activering. |
| Een persistente gebeurtenisindex over runs en rubrieken | Koppelt een herschreven kop of nieuwe uitgever aan een eerder bevestigde episode. De index heeft eerst een betrouwbare overeenkomst nodig. | Een verkeerde koppeling kan blijven doorwerken. Twee storingen op één dag vereisen aparte episodes en een update of herstel kan nieuwe informatie zijn. | Begrensde Runner-DO-opslag kan binnen bestaande quota passen. Meet opslaggrootte, schrijfvolume en zoektijd. |
| Bestaande LLM-verificatie voor twijfelparen | Kan parafrases met weinig woordoverlap herkennen, zoals in het bankpaar van 10.45, zolang ze als kandidaat aangeboden worden. | Modeloordeel kan wisselen of een gevolg met de oorzaak verwarren. Bij onzekerheid, veto of uitgeput budget blijven kaarten apart. | Binnen de bestaande drie batches en providerlimieten. Meer kandidaten verdringen andere gevallen en kosten CPU en tokens. Geen verhoging van het Workers AI-neuronbudget. |
| Embeddings voor kandidaatselectie | Kunnen woordarme of onverwachte parafrases buiten banknieuws voordragen. De winst is nog niet gemeten. | Een globale drempel verwart één onderwerp met één episode, vooral bij opvolgend nieuws of verzamelkoppen. | Vereist inferentie en eventueel vectoropslag. Eerst offline benchmark en akkoord voor eventuele kosten. |

De eerdere poging in [PR #1631](https://github.com/ItsCrewz/nieuwsinkort/pull/1631) liet in de laatste offline replay geen nieuwe samenvoegingen op de zes bankopnamen zien. Review vond ook afhankelijkheid van de plaats van de samenvoegstap. Dat ondersteunt een replay met dezelfde Worker- en Pages-invoer vóór een nieuwe publicatiewijziging.

## Advies en bewaking

- Bouw in een vervolg eerst een offline replay met gebeurteniskenmerken en botsende feiten als veto. Gebruik de bankkaarten van 29 en 31 december en gelabelde voorbeelden buiten banknieuws. Voor #1607 is de uitkomst één kaart op Home en één in Nederland, in beide invoervolgordes. Behoud alle geldige bronlinks, beelden en de spaartoegangsbeperking. Uitkeringen, herstel, de lokale gevolgen in Amsterdam en een afzonderlijke episode blijven apart. Meet kandidaatdekking, foutieve bundelingen, CPU en extra opslag vóór een keuze voor productie.
- Gebruik één dagelijkse rapportagetaak rond #1616. Bewaar minimaal de afgesproken meetmomenten 12.00 en 21.00 met openbare respons en, waar beschikbaar, gelijklopende read-only KV-exports. Tel per oppervlak de hoogste dagwaarde en het aantal terugkerende dubbelgroepen. Geef ontbrekende opnamen en onbesliste gevallen als onbekend weer.
- Laat de taak één GitHub-issue per afwijkende dag openen of bijwerken bij gemeten overschrijding van de doelen uit #1469. Hanteer minder dan 2% overbodige kaarten per oppervlak en minder dan 1% foutieve clusters volgens #1618. Voeg groep-ID’s, tijdstippen, bronlabels, tellers en noemers toe. Zolang de dekking of beoordeling onvoldoende is, blijft slagen onbekend.

De publicatiewijziging en de dagelijkse taak zijn vervolgwerk. Voor dit rapport is het bestaande meetpad gebruikt.
