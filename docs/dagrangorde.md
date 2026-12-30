# Uitlegbare dagrangorde, offline vergeleken (#1624, #1469 stap 9)

`src/dagrangorde.ts` vergelijkt de tijdvolgorde (nieuwste eerst), de huidige hoofdselectie en een vaste score. Het script vergelijkt de score ook met de eerste 15 werkelijk zichtbare Home-kaarten bij een eerste bezoek met standaardfilters. `huidigeHome.mobiel` en `huidigeHome.desktop` volgen de Home-meting uit het dagrapport. Op desktop volgt ‘Meest besproken’ direct op het openingsverhaal. Op mobiel volgt eerst het gewone kaartenraster. De woordtotalen voor Home beschrijven die zichtbare volgorde zonder afkapping op het woordbudget.

Draai `node scripts/vergelijk-dagrangorde.mjs <respons.json> [--tijd=<ISO-meettijd>] [--groepen=<dedup1608.json> [--opname=<naam>]]`. Zonder `--tijd` geldt `gegenereerd` uit de respons. Geef met `--opname` de exacte sleutel onder `opnamen` uit het groepenbestand op. Zonder `--opname` moet precies één sleutel beginnen met de Amsterdamse datum van het meettijdstip in de vorm `JJJJ-MM-DD`. Bij nul of meerdere passende opnamen stopt het script met een foutmelding. In de uitvoer staat de gekozen sleutel in `opname1608`.

Kaarten van dezelfde #1608-gebeurtenis vormen één kandidaat. Het lid met het kleinste ID levert de tekst en actualiteit, ook als het al in een andere kaart is opgegaan. De bevestiging gebruikt de bronnen van alle leden.

## Score

| Onderdeel | Gewicht | Signaal |
| --- | --- | --- |
| Maatschappelijk belang | 0,35 | vaste waarde per rubriek (nl en politiek 1, buitenland 0,7, haarlem 0,6, tech 0,5, sport en voetbal 0,4, auto 0,3, showbizz 0,2) |
| Concrete impact in Nederland | 0,15 | Nederlandse rubriek 1, anders tekst die Nederlandse gevolgen noemt 0,7, anders 0,3 |
| Onafhankelijke bevestiging | 0,30 | aantal verschillende uitgevers: 1 geeft 0,3, 2 geeft 0,7, 3 of meer geeft 1. Extra links van dezelfde uitgever tellen niet mee. Eén officiële bron (bijvoorbeeld CBS, Rijksoverheid, rechtspraak) krijgt 0,7 |
| Actualiteit | 0,20 | lineair van 1 (nu) naar 0 (24 uur oud); een bijgewerkt bericht krijgt 0,1 extra |

Populariteit (klikken, weergaven) is geen signaal. Een update telt alleen via actualiteit.

Ontbrekende signalen staan per kaart in `ontbrekend`: geen rubriek of een rubriek zonder vast belang (dan belang 0,5), geen bronnen, geen tijd (dan actualiteit 0). Bij gelijke score geldt een vaste volgorde: oplopend op id.

## Selectie

Kandidaten zijn de kaarten van vandaag die door de toelatingsregels van `src/ruis.ts` komen, na `ontdubbelVerhalen`. De selecties op score en tijd nemen hoogstens 15 kaarten en hoogstens 1.150 woorden (kop + kern + samenvatting), dus hoogstens 5 minuten bij 230 woorden per minuut. Er is geen opvulling. `overgeslagen` geeft per kaart de reden, `tekortUitleg` verklaart een tekort onder 10 kaarten en `laatsteId` legt het laatste gekozen ID vast.

## Beperkingen

De vergelijking met vooraf door de redactie beoordeelde rustige en drukke dagen is niet gedaan: er zijn geen zulke beoordelingen en de dagselectie wordt volgens Joey (29-12) alleen automatisch gemeten. Het verschil tussen de rangordes staat per opname in `verschil`.
