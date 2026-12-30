# Dagrapport (#1616, stap 1 van #1469)

Offline rapport over dagfeed, API-hoofdselectie, standaard-Home (mobiel en desktop) en rubriek Nederland. Geen netwerk, geen systeemklok: het rekenmoment is de meettijd uit het manifest.

```bash
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-2912.json          # tekst
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-2912.json --json   # alles, ook per kaart
```

Per opname staat er ook een **controle op samenvoegingen** in (#1618): automatische beoordeling van meerbronkaarten, doelen en terugkoppeling voor #1608. Regels: [samenvoegmeting](samenvoegmeting.md#automatische-controle-1618).

## Manifest

Paden zijn relatief aan het manifest.

```json
{
  "versie": 1,
  "dedup1608": null,
  "opnamen": [{
    "naam": "2912-1745",
    "tijd": "2026-12-29T17:45:13+01:00",
    "respons": "respons-2912-1745.json",
    "commit": "optioneel: gedeployde versie",
    "onbekendeVelden": ["alleenLink", "geverifieerd"],
    "kv": { "uur": null, "data-vooraf": null },
    "browseropname": "browser-2912-1745.json"
  }]
}
```

- `respons`: volledige opgeslagen `/data.json`. Ontbreekt of is zij onleesbaar, dan is alles onbekend.
- `kv`: alleen gelezen opnamen van `uur` en `data-vooraf` (mag met de twee kopregels).
- `dedup1608`: uitkomst van #1608 als `{ "versie": "…", "opnamen": { "<naam>": { "groepen": [["id", "id"]] } } }`. Dit formaat is een aanname tot #1608 er een levert. `null` = "niet beschikbaar".
- Twee opnamen met hetzelfde meettijdstip: alleen de eerste telt.

Bewaar volgens #1469 per dag een opname om 12.00 en 21.00 uur. De fixtures hebben andere tijden.

## Wat er gemeten wordt

- **Home**: de echte `Redactie`-component, server-gerenderd, met standaardfilters en lege browseropslag (eerste bezoek). Twee metingen, mobiel en desktop apart: "Home eerste 15" en "Home volledig (N kaarten)" (alle zichtbare kaarten; hiermee meet je de omvang van #1608). Smal (≤1020 px) verbergt "Meest besproken", breed de herhaling daarvan in de lijst. Een terugkerende bezoeker kan "Sinds je laatste bezoek" zien; dat meet dit niet.
- **Dagfeed**: kaarten die de huidige client van vandaag toont. Elke invoerkaart krijgt één status: dagfeed, niet vandaag, afgewezen, verborgen (afgebroken tekst) of dubbele id.
- Oordeel: ontbrekende invoer (ook een #1608-bestand zonder deze opname) en afwijkingen van de browseropname staan erin vermeld.
- Elke uitkomst heeft teller, noemer en onbekend. Een lege noemer of ontbrekende invoer is nooit geslaagd.

## Browseropname

```bash
node scripts/dagrapport-browseropname.mjs <respons.json> <tijd met tijdzone> <uit.json>
```

Bouwt de site lokaal, serveert de opname op 127.0.0.1, blokkeert ander verkeer en leest met Chrome (`PW_CHROME`, standaard `/usr/bin/google-chrome`) de zichtbare `data-id`'s bij 390 en 1440 px. Een opname telt alleen bij dezelfde respons (SHA-256) en tijd. Vergeleken wordt de volledige lijst, niet alleen de eerste 15.

## Dubbele nieuwsfeiten

`src/feitdubbelmeting.ts` is alleen voor de meting en verandert niets aan de site. Overbodig = groepsgrootte − 1. Het is een automatische telling, geen gevalideerd percentage.

- Herkent: lopende bankuitval (zelfde dag, passende banken, oorzaak, dienst, plaats en tijd), de algemene uitkeringsvertraging door BNG, en voor kaarten zonder bank de strenge titelregel van de oude teller.
- Telt niet mee bij de directe uitval: herstel, nasleep, ontkenning, buitenland, plaatselijke gevolgen (zoals gemeente Haarlem).
- Oordeel 29 december: `ch9ok2v0` ("Drie Nederlandse banken offline door cyberincident") hoort bij de uitval. `3ydx2kp5` ("Problemen banken veroorzaakt door software Centric", alleen een link, geen banknaam) telt niet mee: het meldt de oorzaak en is een twijfelgeval.
- Mist: andere soorten nieuws met andere woorden, en banken buiten de vaste lijst.
- Tegen de tabel van #1608 (`tests/fixtures/1616/dubbel-tabel.json`): alle 56 "samen"-gevallen gevonden. Van de 115 "apart"-gevallen telt de meting er drie toch samen ("tweede bank in een cyberoverzicht", "generiek cyberincident", "indeling van NIBC"): daar verbiedt #1608 het samenvoegen uit voorzichtigheid, als feit is het dezelfde uitval.
- De regels zijn op de bankstoring van 29 december afgesteld; op latere dagen kunnen ze te veel of te weinig tellen.

De oude teller (`scripts/meet-dubbels.mjs`) staat in het rapport als **indicatie**.

## Vandaag vanaf middernacht (#1619)

De extra sectie vergelijkt de volledige publieke `items` met de volledige lijst na het expliciete tijdfilter ‘Vandaag’ en de normale clientvalidatie en opschoning. De standaardweergave van Home kan kort na middernacht op ‘Alles’ staan. De renderregel vermeldt daarom afzonderlijk het actieve Home-filter, het aantal kandidaten en de zichtbare aantallen in het model en de bijpassende browseropname. Ook de eerste 15 uit het dagrapport blijven een aparte meting.

- Leg de bijbehorende exports vast. `uur` en `data-vooraf` staan onder `kv`. Gebruik op opnameniveau `"statisch": "statische-invoer.json"` voor de bijbehorende statische asset. Leg de vastgestelde herkomst op hetzelfde niveau vast met het optionele veld `"responsbron": "uurmerge"`, `"responsbron": "statisch"` (statische terugval) of `"responsbron": "data-vooraf"` (vooraf berekende respons). Laat het veld weg bij onbekende herkomst. Een gearchiveerde respons met expliciet `routine_gegenereerd` (geldige tijd of `null`) kan de uurmerge ook aantonen. Zowel de publieke uurmerge als `data-vooraf` kunnen `uur.gegenereerd` bevatten. Bij onbekende herkomst blijven de exports buiten de behoudsvergelijking, ook als generatietijden overeenkomen. Generatietijden vereisen een ISO-tijd met expliciete offset of `Z`.
- Volledige invoer voor een bevestigde statische respons vereist de bijbehorende asset van dezelfde generatie en Amsterdamse meetdag. Voor een bevestigde uurmerge volstaat een passende uur-export als `routine_gegenereerd` expliciet `null` is, of als het routineveld ontbreekt en de vastgelegde asset van vóór Amsterdamse middernacht is. Die oudere asset toont dat de merge geen routinekaarten kon overnemen en levert zelf geen invoerkaarten. In de overige gevallen zijn de export van de vermelde uurgeneratie en de werkelijk gebruikte statische routine van de meetdag nodig. Een gearchiveerde respons met alleen het routineveld gebruikt de eigen generatie als uurreferentie. De routine mag binnen de meetdag ouder zijn dan de respons. Als de respons een routinegeneratie vermeldt, moet de asset die generatie hebben. De nieuwste gebruikte generatie moet gelijk zijn aan die van de respons. `data-vooraf` heeft de selectie al doorlopen.
- ‘Invoer vóór selectie onbekend’ betekent dat de opname de herkomst, de gebruikte invoer of de bijbehorende generaties niet volledig aantoont. Het rapport vermeldt de reden en rapporteert het gemeten behoud van bekende kaarten ook afzonderlijk. Die bekende invoer omvat passende gebruikte exports en eerder geziene uitvoer van dezelfde Amsterdamse dag, inclusief exports uit eerdere opnamen. Elke invoer-ID telt eenmaal. Alleen geldige versies leveren bronlinks en de oudste tijd. Van een ID met uitsluitend afgekeurde versies blijft één versie beschikbaar voor de uitsluitingsreden. Het rapport vergelijkt ook met de vorige bruikbare respons van die dag.
- De meting gebruikt de artikel-ID en genormaliseerde bronlinks van de clusterleden. Bij een verdwenen ID is bundeling aangetoond als één andere kaart alle bronlinks behoudt. Bij een behouden ID moeten de links op die kaart staan, met uitzondering van links die een gedocumenteerde bronregel uitsluit. Expliciete intrekkingen uit responsen en gebruikte exports blijven bij volgende opnamen bekend, met de dagbeperking van de markering als die is opgegeven. Een publicatieregel of aantoonbare verwijdering door de client verklaart een uitsluiting alleen als er geen eerder geldige gepubliceerde versie van dat ID bekend is. Overzichtsvelden vallen buiten `items`. JSON vermeldt de reden, de gevonden dragers, de ontbrekende links en de uitvoer zonder bekende tegenhanger.
- `vandaag.responsNaarVandaag` vergelijkt alle unieke ID’s uit de huidige respons rechtstreeks met de volledige Vandaag-weergave en werkt ook zonder exports. Per verdwenen ID vermeldt het rapport de bundeling, intrekking, gedocumenteerde clientuitsluiting, het dagfilter of onverklaard verlies. Een clientuitsluiting in deze vergelijking beschrijft wat bij deze opname gebeurde. Ook veranderingen van bronlinks bij behouden ID’s staan in de vergelijking. De renderregel houdt de zichtbare aantallen op Home bij.
- Uurregels tellen vanaf 00.00 Amsterdam tot de meettijd. Op de dag van de wintertijd zijn er twee regels voor 02.00 met verschillende UTC-tijden. De expliciete publicatietijd `t` bepaalt het uur. Voor kaarten met alleen `tijd` geldt de generatiedag als referentie. Onbekende tijden en kaarten na het meetmoment staan apart en tellen niet mee per uur. Zolang vroege invoer ontbreekt, blijft de tijdsdekking onbekend. Het doel voor de oudste kaart is uiterlijk 06.00 bij vastgelegde vroege invoer, beoordeeld op opnamen in de minuut van 12.00 en 21.00. De oudste kaart geeft enkel het begin van de gemeten spanne aan.

| Opname | Volledige respons / Vandaag | Oudste Vandaag | Browser mobiel / desktop | Vergelijking |
| --- | ---: | --- | ---: | --- |
| 4 december 09.23 | 182 / 163 | 00.01 | 28 / 28 | Alle 19 verdwenen ID’s zijn door clientopschoning uitgesloten wegens afgebroken tekst. Invoer vóór selectie onbekend. |
| 29 december 11.30 | 197 / 197 | 00.01 | 28 / 28 | Drie kaarten na het meetmoment vallen buiten de uurtelling. Invoer vóór selectie onbekend. |
| 29 december 17.45 | 171 / 171 | 00.30 | 28 / 28 | Tegen 11.30 twee bundelingen, 84 onverklaarde verdwenen ID’s en zes onverklaarde bronlinkverliezen bij behouden ID’s. In die eerdere opname zijn 39 vroege kaarten gezien. |
| 30 december 00.22, openbaar | 163 / 0 | onbekend | onbekend | De respons bevat 163 kaarten van 29 december. Het expliciete Vandaag-filter geeft nul kaarten. Home koos in het model ‘Alles’. |

De metingen bevatten geen passende KV-invoer van vóór selectie of opnamen om 12.00 en 21.00. Voor de openbare opname is ook de statische asset onderzocht. Die is van 28 oktober 2026. De reeks toont de waargenomen verliezen en laat de oorzaak van de onverklaarde verschillen open.

## Rubrieken toetsen (#1620)

Elke opname krijgt een rubriekmeting over de unieke kaarten van de volledige publieke respons. Het rapport toont de overeenstemming tussen twee automatische referenties, juistheid bij overeenstemming, de ondergrens over alle kaarten en de onbekenden. De Worker-uitvoer is vergelijkbaar met API en frontend als het manifest onder `kv.uur` een export van de bijbehorende uurgeneratie aanwijst. Methoden en historische resultaten staan bij de [rubriekmeting](rubriekmeting.md).

## Automatische feitenmeting

Draai `node scripts/meet-feiten.mjs <respons.json> [brontekst.json]` op een vaste dagelijkse opname of gebruik hetzelfde manifest als voor het dagrapport. Een opname in het manifest kan een extra pad `"brontekst": "bron-tekst.json"` bevatten. Dat bestand koppelt artikel-URL’s aan objecten met `tekst` en eventueel `volledig: true`. Gebruik die markering alleen als de opgeslagen tekst dezelfde bronversie volledig weergeeft. Het script doet geen netwerk- of AI-aanroepen. Het oude formaat met een lijst van aangeleverde beoordelingen blijft leesbaar.

De datum van de respons bepaalt de vaste Amsterdamse dagvolgorde. Per stratum (nood, gezondheid, geld, wetgeving en overig) worden maximaal zes kaarten eerst getrokken. Vrije plaatsen gaan eerst naar de beschikbare gevoelige strata. De steekproef bevat hooguit 30 kaarten en voorkomt herhaling via ID, gedeelde bronlink of gelijke samenvatting.

De automatische toets meldt concrete signalen zoals een verloren voorwaarde of een verwisseld cijfer. Alleen met volledige brontekst kunnen letterlijk gedekte tekstvelden automatisch slagen. Andere gevallen, onder meer parafrases zonder sluitend bewijs en ontbrekende brontekst, blijven onbekend. Een lege selectie heeft geen verificatiepercentage.
