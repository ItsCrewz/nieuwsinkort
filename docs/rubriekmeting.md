# Rubriekmeting (#1620)

De meting draait offline vanuit het dagrapport en gebruikt alle unieke kaart-ID’s in de opgeslagen respons, inclusief kaarten van gisteren en kaarten die de huidige client verbergt. Het bestaande dagfilter, de hoofdselectie en de Home-meting hebben hun eigen noemers. Het dagrapport houdt mogelijke dubbele feiten met verschillende ID’s bij in de bestaande samenvoegmeting.

```bash
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-0412.json
node scripts/dagrapport.mjs tests/fixtures/1620/manifest-2512.json
node scripts/dagrapport.mjs tests/fixtures/1616/manifest-2912.json --json
node scripts/meet-rubrieken.mjs --historie
node scripts/meet-rubrieken.mjs beoordelingen.json
```

## De twee automatische referenties

- **Kop** gebruikt een kleine lijst van duidelijke onderwerpen en locaties. De regel geeft geen oordeel bij ontbrekende signalen of bij meerdere mogelijke onderwerpen. Hij gebruikt uitsluitend de opgeslagen kop. Die kan afkomstig zijn uit dezelfde berichtketen als de productieclassificatie. Onder andere plaatsnamen kunnen naar achtergrondinformatie, een persoon of een club verwijzen.
- **Bronmetadata** gebruikt vaste eerste URL-padsegmenten van bekende uitgevers en de specialisatie van uitgevers met één specifieke groep in de huidige `public/bronnen.json`. Voor een officiële bron gebruikt de regel het werkgebied van de instelling. Algemene uitgevers zonder herkenbare sectie leveren geen label. Bij een bronconflict blijft het oordeel onbekend. Deze referentie gebruikt geen kop. De productieclassificatie gebruikt deels dezelfde bronsecties en brongroepen. Dat kan vooral bij gespecialiseerde bronnen de overeenstemming verhogen en fouten verhullen.

De regels gebruiken verschillende velden en roepen geen productieclassifier aan. De twee signalen kunnen samen dezelfde fout maken. Een uitgever kan een artikel onder een afwijkende sectie plaatsen. De regels kunnen een verkeerde interpretatie delen met de site, en veel algemene berichten krijgen slechts één of geen oordeel. De steekproef van dubbel beoordeelde kaarten is daardoor selectief.

**Juist** deelt het aantal overeenstemmende referentieoordelen dat de laag volgt door alle overeenstemmende oordelen waarvoor die laag beschikbaar is. **Overeenstemming** deelt de gelijke referentieoordelen door alle dubbel beoordeelde kaarten. **Ondergrens** deelt uitsluitend juist door alle unieke responskaarten, inclusief tegenstrijdige, onvolledige en ontbrekende oordelen of uitkomsten. De grens is administratief en hangt af van de betrouwbaarheid van de referenties. Het criterium van 98% vereist een ondergrens van minstens 98%. Zonder bruikbare noemer is de uitkomst onbekend. Voor een eigen lijst accepteert `meet-rubrieken.mjs` per kaart een unieke `id`, de toegekende `rubriek` en de twee velden `beoordelaar1` en `beoordelaar2`. Gebruik `null` voor een ontbrekend oordeel.

### Lagen en uitsplitsingen

De API-laag is de rubriek in de opgeslagen `/data.json`. Frontend betekent de rubriek van dezelfde kaart na de huidige clientvalidatie en opschoning, vóór tijd-, rubriek- en bronfilters. Worker betekent de rubriek uit een `kv.uur`-export van de bijpassende uurgeneratie, gekoppeld op kaart-ID en minstens één gedeelde genormaliseerde bronlink. Dubbele ID’s in de uur-export blijven onbekend. Ontbrekende of niet-passende exports en kaarten zonder tegenhanger blijven ook onbekend. `data-vooraf` bevat al verwerkte uitvoer.

Het rapport groepeert afwijkingen van twee overeenstemmende referenties per rubriekpaar en per uitgever. Laagverschillen en conflicten tussen referenties hebben aparte tellingen. Een meerbronkaart telt eenmaal in het totaal en eenmaal voor elke betrokken uitgever in de bronuitsplitsing. JSON bevat de gebruikte labels, kaart-ID’s, dekking per uitgever en bronnen buiten de huidige catalogus.

## Historische toets

`--historie --herbouw` bundelt de git-blobs van de parent vóór #1579 (`a192907566a830ff9274e5aa1a191977c6a3d58a`), de mergecommit (`7aaf500f791dcd51a6e4f73d20167e5faf04dec5`) en main op het begin van deze taak (`4488ad7afee7daec9153f3278e34a78c199e9189`). Het script speelt de Worker-stappen af voor een cluster met één bron, met de echte promotie-, sport- en showbizzfuncties en de rubriekregels uit `run-media.ts`. Afzonderlijk gaat dezelfde al opgeslagen kaart via `berekenBody` naar Pages en via de clientverwerking van die revisie. Zo zijn verschillen tussen de twee paden zichtbaar. De replay bootst de classificatie na zonder feedverkeer, clustering van meerdere berichten, cache of AI. In CI levert de compacte fixture de historische uitkomsten, met commit, controle-ID’s en SHA-256 van de invoer. De werkboom wordt bij elke vergelijking opnieuw gespeeld.

De referenties komen uit `tests/fixtures/1599-review-rubrieken.json` en de twee echte buitenlandkaarten van `tests/regressie/1599-achtergrond-oproepen-politie.test.ts`. Twee extra echte promotiekaarten zijn herleidbaar naar NRC-kaart `29h8whij` (4 december) en NU.nl-kaart `0mnom7f4` (29 december 11.30), met een URL van de spelpagina van de uitgever. De bestaande #1599-regressietests controleren ook openbare oproepen, promotie en opnieuw uitgegeven cachekaarten. Per controle telt elke kop met dezelfde verwachting één keer. Een controle slaagt als al zijn testvarianten slagen. Verschillen tonen één afwijkende variant per controle. Voor nieuwsoproepen toetst de bestaande fixture behoud. Promotie heeft een eigen telling.

| Versie | Juiste rubriek Worker / API / frontend | Uitgeverspromotie gefilterd Worker / API / frontend | Nieuwsoproepen behouden | Worker ↔ frontend |
| --- | --- | --- | --- | --- |
| Vóór #1579 | 8/28, 3/28, 5/28 | 1/13, 1/13, 1/13 | 10/10 per laag | 12/51 verschillen |
| Na #1579 | 28/28 per laag | 13/13 per laag | 10/10 per laag | 0/51 verschillen |
| Main `4488ad7a` | 28/28 per laag | 13/13 per laag | 10/10 per laag | 0/51 verschillen |

Vóór #1579, in volgorde Worker / API / frontend, waren er 5/9/9 verwisselingen van Nederland naar Auto, 13/12/12 van Auto naar Nederland, en 2/4/2 van Nederland naar Buitenland, telkens van gemeten naar verwachte rubriek. De controles gebruiken NU.nl, behalve één Buitenland-afwijking uit het FD in de API. In elk pad lekte promotie door in 12 gevallen met NU.nl als testbron. De 12 verschillen tussen Worker en frontend gingen van Auto bij de Worker naar Nederland bij de client.

De crashtest en politieautotest uit Nederland gingen in alle drie lagen naar Auto. Het slootincident ging vanuit Auto naar Nederland. De NAVO-oproep bleef in alle versies publiceerbaar en kwam na #1579 in alle drie lagen in Buitenland terecht. De twee echte spelpagina’s bleven na #1579 in alle drie paden buiten de uitvoer. Zowel #1579 als main halen de 98%-grens op de 28 gelabelde rubriekcontroles en hebben nul regressies in eerder correcte controlegevallen, ook bij toetsing vanaf de stand na #1579.

## Dagopnamen

De referenties zijn herhaald op een oudere ontwikkelopname (4 december), een aparte opname van 25 december en twee latere opnamen van 29 december. Voor 25 december dient de vastgelegde generatietijd als meettijd. De opname van 30 december 05.24 is een opgeslagen openbare respons (commit `4488ad7a`). Die respons is op 29 december om 23.45 Amsterdam gegenereerd. De opnamen kunnen kaarten gemeen hebben en worden afzonderlijk gerapporteerd. De twee echte Buitenland-controles komen ook in de opname van 29 december 17.45 voor. Voor de openbare opname volstaat een normaal manifest naast `live-data.json` met die bestandsnaam als `respons` en `2026-12-30T05:24:14+01:00` als `tijd`.

| Opname | Unieke kaarten | Overeenstemming dubbel beoordeeld | Juist API / frontend | Ondergrens API / frontend | Onbekend API / frontend |
| --- | ---: | ---: | --- | --- | --- |
| 4 dec 09.23 | 182 | 13/18 | 13/13 · 10/10 | 13/182 (7,1%) · 10/182 (5,5%) | 169 · 172 |
| 25 dec 11.15 | 179 | 15/21 | 15/15 · 14/14 | 15/179 (8,4%) · 14/179 (7,8%) | 164 · 165 |
| 29 dec 11.30 | 197 | 21/27 | 21/21 per laag | 21/197 (10,7%) per laag | 176 per laag |
| 29 dec 17.45 | 171 | 21/25 | 21/21 per laag | 21/171 (12,3%) per laag | 150 per laag |
| 30 dec 05.24 | 163 | 23/28 | 23/23 per laag | 23/163 (14,1%) per laag | 140 per laag |

De API en frontend hadden nul rubriekverschillen onder de respectievelijk 163, 168, 197, 171 en 163 vergelijkbare kaarten. Alle opnamen missen een passende Worker-export. De huidige bronnenmix bevat acht bestaande primaire bronnen en vier aparte officiële bronnen toegevoegd via #1636. In de openbare opname zijn vijf van de acht bestaande primaire bronnen vertegenwoordigd, met elk één kaart (Gemeente Haarlem, CBS, OM, NVWA en ILT). Van #1636 zijn Tweede Kamer (twee) en Rechtspraak.nl (één) vertegenwoordigd. AFM en Autoriteit Persoonsgegevens hebben nul kaarten in deze opname.

De referenties waren het eens bij 13 tot 23 kaarten per opname en vonden binnen die dekking geen rubriekverwisselingen. In de openbare opname geven vier kaarten van RTL Boulevard een Nederland-signaal in de kop en een Showbizz-signaal in de bronmetadata. Bij één kaart van Tweakers geven de referenties Nederland en Tech. Deze conflicten blijven onbeslist. De ondergrenzen halen de 98%-eis voor geen van de dagopnamen. Er is geen restpatroon vastgesteld dat een productiecorrectie ondersteunt.
