# Uitlegbare dagrangorde, offline vergeleken (#1624, #1469 stap 9)

`src/dagrangorde.ts` vergelijkt vier volgordes van dezelfde geschikte kandidaten: de tijdvolgorde (nieuwste eerst), de huidige hoofdselectie, de huidige Home (belangrijkste eerst, met het openingsverhaal vooraan) en een vaste score. Home en de API gebruiken deze module niet; de presentatie verandert niet.

Draai `node scripts/vergelijk-dagrangorde.mjs <respons.json> [--tijd=<ISO-meettijd>] [--groepen=<dedup1608.json>]`. Zonder `--tijd` geldt `gegenereerd` uit de respons. `--groepen` neemt de gebeurtenisgroepen uit #1608: kaarten van dezelfde gebeurtenis worden één kandidaat met de bronnen van alle leden.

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

Kandidaten zijn de kaarten van vandaag die door de toelatingsregels van `src/ruis.ts` komen, na `ontdubbelVerhalen`. De selectie neemt hoogstens 15 kaarten en hoogstens 1.150 woorden (kop + kern + samenvatting), dus hoogstens 5 minuten bij 230 woorden per minuut. Er is geen opvulling. `overgeslagen` geeft per kaart de reden, `tekortUitleg` verklaart een tekort onder 10 kaarten en `laatsteId` legt het laatste gekozen ID vast.

## Beperkingen

De vergelijking met vooraf door de redactie beoordeelde rustige en drukke dagen is niet gedaan: er zijn geen zulke beoordelingen en de dagselectie wordt volgens Joey (29-12) alleen automatisch gemeten. Het verschil tussen de rangordes staat per opname in `verschil`.
