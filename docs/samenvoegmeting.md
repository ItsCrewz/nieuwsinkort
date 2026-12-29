# Meting onterechte samenvoegingen (#1469)

Selecteer en beoordeel handmatig een representatieve steekproef van clusters met minstens twee verschillende bronnen. Leg per cluster een unieke `id`, het gehele aantal verschillende `bronnen` en `onterecht` vast: `true` wanneer verschillende gebeurtenissen zijn samengevoegd, `false` wanneer de samenvoeging terecht is, of `null` wanneer het oordeel ontbreekt. Bewaar ook de steekproefmethode, periode en onderliggende beoordelingen. Voer de JSON-lijst offline uit met `node scripts/meet-samenvoegingen.mjs clusters.json`.

De uitkomst telt terecht, onterecht en onbekend apart. Het aandeel onterecht gebruikt alleen beoordeelde clusters als noemer en is `null` zonder beoordeelde clusters. De tool weigert dubbele identificaties, ongeldige beoordelingen en clusters met minder dan twee bronnen. Controleer de representativiteit en het aandeel onbekend voordat de uitkomst wordt vergeleken met het auditdoel van minder dan 1%. De tool verifieert de bronidentiteit of menselijke oordelen niet. Er is nog geen echte meting uitgevoerd; deze berekening bewijst het doel niet.

De ondergrens behandelt onbekende oordelen als terecht; de bovengrens behandelt ze als onterecht. Beide delen door alle clusters en zijn `null` bij een lege steekproef. Deze grenzen gelden alleen voor de onderzochte clusters en tonen geen representativiteit aan. Bij volledige beoordeling vallen ze samen met het aandeel onterecht.

## Automatische controle (#1618)

De handmatige steekproef hierboven wordt niet uitgevoerd: er is geen menselijke beoordeling (besluit Joey). `src/samenvoegcontrole.ts` beoordeelt automatisch en reproduceerbaar, offline, zonder AI en zonder systeemklok. Het is geen menselijk oordeel en geen gevalideerd percentage. De site verandert er niet door.

```bash
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-2912.json          # sectie "Controle op samenvoegingen" per opname
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-2912.json --json   # veld `samenvoeging`: leden, redenen, terugkoppeling voor #1608
node scripts/samenvoegcontrole.mjs [--json]                                 # replay 25 december en bankregressie
```

### Regels

Een groep is een kaart met minstens twee verschillende bronlinks. Met twee of meer uitgevers (`bronSleutel`) telt zij mee; groepen van één uitgever staan apart en tellen niet mee. De oorspronkelijke inhoud van een lid is de feedtitel (`ft`) als die er is, anders de woorden uit de URL.

| Oordeel | Regel, in deze volgorde |
|---|---|
| onterecht | Twee leden (of kaartkop en lid) noemen elk een andere bank uit de vaste lijst (BNG tegenover Ayvens). |
| onterecht | Een land en DNB geven elk als eerste woord van de titel een advies: twee instanties (Nieuw-Zeeland tegenover DNB). |
| onbekend | Een lid heeft geen bruikbare inhoud: minder dan drie inhoudswoorden (`nos.nl/l/…`, NCSC-advies), liveblog of "kort nieuws". |
| onbekend | Overzichtskaart ("banken", "diverse", "meerdere") waarop leden verschillende banken noemen. |
| onbekend | Verschillende landen, of een land tegenover een bank: één feit raakt er vaak meer. |
| terecht | Elk paar leden deelt minstens twee inhoudswoorden, waarvan minstens één in kop of uitleg past en geen naam (hoofdletter in kop of uitleg), bank, land of algemeen woord is. |
| onbekend | Al het overige. |

Kleine letters "vs" is "versus", behalve vooraan of na een voorzetsel of lidwoord.

Beperkingen: een verkeerde link wordt alleen als onterecht herkend in de twee gevallen hierboven (anders hooguit onbekend), een URL kan van de echte kop afwijken, en twee gebeurtenissen met dezelfde woorden (vervolgbericht) kunnen als terecht tellen. De eis dat een gedeeld woord bij de kaart past, maakt ook echte dubbelen in andere bewoordingen onbekend. Twee titels van één redactiegroep (RTL Nieuws en RTL Boulevard) tellen als twee uitgevers. Het aandeel onterecht is daardoor geen onder- of bovengrens van de werkelijkheid; "bovengrens" betekent: onbekend als onterecht geteld.

### Doelen

Uitkomst per doel is `gehaald`, `niet gehaald` of `onbekend`. Een lege noemer, een ontbrekende respons of een opname met een afkeurreden is nooit gehaald.

- Fout samengevoegd <1% van de beoordeelde meerbronclusters: alleen gehaald als ook de bovengrens onder 1% ligt.
- Overbodig (groepsgrootte − 1, als deel van de dagfeed) <2%: in het dagrapport is de telling een ondergrens (alleen wat `feitdubbelmeting` herkent), dus laag is daar `onbekend`.
- Geen bekend dubbel in Home eerste 15 (mobiel en desktop): "bekend" is wat diezelfde meter herkent.
- Links en beelden: in het dagrapport alleen van respons naar clientverwerking; wat bij het samenvoegen zelf verdween is daar onbekend. De replay controleert het wel.

### Uitkomst

| Invoer | Meerbronclusters terecht / onterecht / onbekend | Fout (bovengrens) | Overbodig | Bekend dubbel in top |
|---|---|---|---|---|
| 29-12 11.30 | 6 / 0 / 19 (25) | 0% (76,0%): onbekend | 6/197 = 3,0%: niet gehaald | geen |
| 29-12 17.45 | 7 / 2 / 18 (27) | 22,2% (74,1%): niet gehaald | 4/171 = 2,3%: niet gehaald | geen |

De twee foute koppelingen van 17.45 uur: `dfnpeny5` (Ayvens-link op de BNG-uitkeringskaart) en `3vi9ygfp` (DNB-link op de Nieuw-Zeeland-kaart).

Replay 25 december speelt de huidige dagpass `ontdubbelDag` na (niet de Worker) tegen de vastgelegde groepen in de fixtures. De regels van die dagpass zijn op deze sets afgesteld; dit bewijst niets voor andere dagen.

| Set | Kaarten | Fout tegen de groepen | Overbodig | Links / beelden | Automatische regels: terecht / onterecht / onbekend |
|---|---|---|---|---|---|
| volledige momentopname | 179 → 160 | 0 van 9: gehaald | 0/160: gehaald | 207/207, 190/190 | 10 / 0 / 10 |
| selectie 's avonds | 68 → 53 | 0 van 13: gehaald | 19/53: niet gehaald | 100/100, 108/108 | 1 / 0 / 16 |

De tweede set is een selectie zonder volledige momentopname; het percentage is niet representatief voor de dagfeed.

Bankregressie (`dubbel-tabel.json`, de tabel van het geparkeerde #1608) tegen de huidige dagpass: 19 van 56 samen-gevallen blijven los en 39 van 115 apart-gevallen worden toch samengevoegd. De opgeslagen bankkaarten staan per meetmoment in de uitvoer van het script.

### Open

De doelen zijn niet gehaald of niet aan te tonen. Deze controle repareert niets; de samenvoeging hoort bij #1608, dat geparkeerd is. De eindacceptatie van het dedup-doel blijft daarom open.
