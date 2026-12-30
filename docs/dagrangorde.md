# Uitlegbare dagrangorde, offline vergeleken (#1624, #1469 stap 9)

`src/dagrangorde.ts` vergelijkt de tijdvolgorde (nieuwste eerst), de huidige hoofdselectie en een vaste score. Het script vergelijkt de score ook met de eerste 15 werkelijk zichtbare Home-kaarten bij een eerste bezoek met standaardfilters. `huidigeHome.mobiel` en `huidigeHome.desktop` volgen de Home-meting uit het dagrapport. Op desktop volgt ‘Meest besproken’ direct op het openingsverhaal. Op mobiel volgt eerst het gewone kaartenraster. De woordtotalen voor Home beschrijven die zichtbare volgorde zonder afkapping op het woordbudget. Voor gemiste gebeurtenissen gebruikt de vergelijking het kleinste ID van de groep als sleutel. De volgordes en verschillen tonen de kaart-ID’s van de gemeten selectie.

Draai `node scripts/vergelijk-dagrangorde.mjs <respons.json> [--tijd=<ISO-meettijd>] [--groepen=<dedup1608.json> [--opname=<naam>]] [--beoordeling=<beoordeling.json>]`. Zonder `--tijd` geldt `gegenereerd` uit de respons. Geef met `--opname` de exacte sleutel onder `opnamen` uit het groepenbestand op. Zonder `--opname` moet precies één sleutel beginnen met de Amsterdamse datum van het meettijdstip in de vorm `JJJJ-MM-DD`. Bij nul of meerdere passende opnamen stopt het script met een foutmelding. In de uitvoer staat de gekozen sleutel in `opname1608`.

De huidige hoofdselectie komt uit `hoofdselectie.items` in de opgeslagen respons, inclusief de oorspronkelijke volgorde. Het rapport neemt het opgeslagen woordenaantal en tekort over. Ontbreekt de opgenomen selectie, dan zijn die selectie en haar vergelijkingen onbekend (`null`).

De toelatingsregels beoordelen de geldige, genormaliseerde bronlinks, eenmaal per URL. De gewone ontdubbeling en de #1608-groepen bepalen welke kaarten één kandidaat vormen. Een expliciete #1608-groep verbindt geschikte kaarten ook als de gewone ontdubbeling ze als aparte bronkaarten behandelt. Het nieuwste geschikte groepslid levert het geselecteerde kaart-ID, de basistekst, de rubriek en de actualiteit. Bij gelijke tijd krijgt een lid met een bijwerkmarkering voorrang, gevolgd door het kleinste kaart-ID en de vaste tekstuele volgorde van de kaartgegevens. Beide selecties nemen ontbrekende zinnen uit andere geschikte leden van dezelfde groep, ook bij gewone ontdubbeling letterlijk op in `aanvullingen`, met het oorspronkelijke kaart-ID. De aanvullingen tellen mee voor impact en het woordbudget en blijven ook bij een tekstwissel behouden. De vergelijking kan de geldigheid van een oudere voorwaarde of tegenstrijdige berichten niet inhoudelijk beoordelen. Voor kaarten zonder ID geldt hetzelfde afgeleide ID als op Home en in het dagrapport.

De bevestiging gebruikt alle leden en telt elke genormaliseerde uitgever met minstens één geldige, veilige bronlink eenmaal. Feednamen worden via de actieve feeds gekoppeld aan het registreerbare domein van hun feed-URL. Feeds op gedeelde publicatieplatforms krijgen een eigen sleutel of worden aan hun uitgever gekoppeld. Onbekende labels vallen terug op de genormaliseerde bronnaam. Voor officiële bevestiging telt een expliciete markering op een van de leden of een geldige, veilige link naar het domein van een actieve primaire bron uit de bronnenlijst. Bij een gedeeld artikel-ID telt de Home-meting per scherm de tekst van de eerste kaart die daar daadwerkelijk verschijnt.

## Score

| Onderdeel | Gewicht | Signaal |
| --- | --- | --- |
| Maatschappelijk belang | 0,35 | vaste waarde per rubriek (nl en politiek 1, buitenland 0,7, haarlem 0,6, tech 0,5, sport en voetbal 0,4, auto 0,3, showbizz 0,2) |
| Concrete impact in Nederland | 0,15 | Nederlandse aanduiding en concreet gevolg in dezelfde zin 1, alleen Nederlandse aanduiding 0,7, anders 0,3 |
| Onafhankelijke bevestiging | 0,30 | aantal verschillende uitgevers: 1 geeft 0,3, 2 geeft 0,7, 3 of meer geeft 1. Extra links van dezelfde uitgever tellen niet mee. Eén officiële bron (bijvoorbeeld CBS, Rijksoverheid, rechtspraak) krijgt 0,7 |
| Actualiteit | 0,20 | lineair van 1 (nu) naar 0 (24 uur oud); een bijgewerkt bericht krijgt 0,1 extra |

De kop, kern en samenvatting leveren het impactsignaal. Een zin krijgt maximale impact bij een Nederlands anker (zoals Utrecht, NS of het kabinet) én een herkenbaar gevolg (zoals een bedrag, aantal getroffen reizigers, stroomstoring, code oranje of nieuwe maatregel). De rubriek telt mee bij maatschappelijk belang.

Populariteit (klikken, weergaven) is geen signaal. De bijwerkmarkering verhoogt alleen de actualiteitsscore. De basistekst en eventuele aanvullingen leveren de inhoud voor het impactsignaal.

Ontbrekende signalen staan per kaart in `ontbrekend`: geen rubriek of een rubriek zonder vast belang (dan belang 0,5), geen bronnen, geen tijd (dan actualiteit 0). Bij gelijke score geldt een vaste volgorde: oplopend op id.

## Selectie

Kandidaten zijn unieke gebeurtenissen met geschikte kaarten van vandaag volgens `src/ruis.ts`. De selecties op score en tijd nemen hoogstens 15 kaarten en hoogstens 1.150 woorden (kop + kern + samenvatting), dus hoogstens 5 minuten bij 230 woorden per minuut.

Eerst wordt berekend hoeveel kaarten binnen het woordbudget passen, tot het minimumdoel van 10. Daarna volgt de selectie de rangorde. Ze slaat een kaart over als de resterende ruimte door die keuze te klein zou zijn om het haalbare minimum te halen. Vanaf dat minimum vult de selectie de resterende ruimte met geschikte kaarten in rangorde, tot maximaal 15. Als minder dan 10 kaarten passen, kiest de selectie het grootste haalbare aantal zonder opvulling. `overgeslagen` geeft per kaart de reden, `tekortUitleg` vermeldt hoeveel geschikte kandidaten er waren en of het woordbudget het aantal verder beperkte. `laatsteId` legt het laatste gekozen ID vast.

Als er met kortere teksten meer kaarten passen, verhoogt de selectie het haalbare minimum tot maximaal tien. Een kortere geschikte tekst uit dezelfde gebeurtenis mag alleen opeenvolgende letterlijke zinsherhalingen binnen hetzelfde tekstveld weglaten. De kop, kern en samenvatting behouden zo alle unieke zinnen, inclusief voorwaarden bij nood, gezondheid, geld en wetgeving. Bij een gelijk woordenaantal wint het eerste lid in de vaste kaartvolgorde. De kaart behoudt haar ID en score. `tekstwissels` vermeldt per wissel het kaart-ID, het ID van de gebruikte tekstversie en de reden met beide woordenaantallen.

## Meting van gemiste essentiële verhalen

Leg voor een rustige en een drukke dag vóór het draaien van de vergelijking per opname het dagtype en de essentiële gebeurtenissen vast. Gebruik per gebeurtenis een kaart-ID en lever de bijbehorende #1608-groepen aan als een gebeurtenis meerdere kaart-ID’s heeft. Hieronder staat een voorbeeld voor een drukke dag.

```json
{
  "meettijdstip": "2026-12-29T11:30:13+01:00",
  "dagtype": "druk",
  "beoordelaar": "Vaste regressieset",
  "essentieel": ["47rnyg36"]
}
```

Gebruik het exacte meettijdstip van de vergelijking, inclusief eventuele milliseconden. Met `--beoordeling` geeft `essentieleVerhalen` het totaal aantal beoordeelde essentiële gebeurtenissen en per rangorde het aantal en de ID’s van de gemiste gebeurtenissen. Het rapport telt een gebeurtenis als aanwezig zodra een kaart uit haar groep in de selectie staat. Een essentiële gebeurtenis die helemaal ontbreekt in de respons kan als gemist meetellen. Zonder beoordeling is de uitkomst `null`.

De referentie-ID’s en de aanduidingen ‘rustig’ en ‘druk’ zijn testlabels voor twee opgeslagen opnamen. De [rustige referentie](../tests/fixtures/1624/beoordeling-rustig.json) labelt de lokale vuurwerkregels en het herstel van de gemeentelijke bankdienst. De [drukke referentie](../tests/fixtures/1624/beoordeling-druk.json) labelt de bankstoring en de zoekactie na de instorting in Leverkusen. De [regressietest](../tests/regressie/joey-dagrangorde-1624.test.ts) controleert hoeveel van die labels elke selectie mist.

| Opname | Geschikte kandidaten | Gelabelde gebeurtenissen | Gemist door score | Gemist door tijd | Gemist door hoofdselectie | Gemist door Home mobiel / desktop |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 december 09.30 uur, rustige opname | 104 | 2 | 1 | 2 | 2 | 2 / 2 |
| 29 december 11.30 uur, drukke opname | 165 | 2 | 1 | 1 | 1 | 0 / 0 |

De [ochtendfixture](../tests/fixtures/1624/respons-3012-ochtend.json) bevat alle 133 feedkaarten en de oorspronkelijke hoofdselectie van 15 kaarten uit de publieke `/data.json` van 30 december. De regressietest vergelijkt de eerste 15 Home-ID’s met de [browseropname](../tests/fixtures/1624/browser-3012-ochtend.json) op 390 en 1440 px. In die momentopname bevat de vaste score één van de twee testlabels, de vuurwerkregels. De tijdvolgorde, de hoofdselectie en de opgenomen Home-volgorde bevatten geen van beide labels. Deze uitkomst geldt voor die ene respons en twee labels. Een beoordeling van alle essentiële verhalen, het volledige dagverloop of de prestaties op andere rustige dagen valt buiten de meting. De laatste kaart-ID’s zijn `9edis8w5` voor score en `8r4mfilq` voor tijd.

Op 29 december mist de vaste score Leverkusen. De tijdvolgorde en de opgenomen hoofdselectie missen de bankstoring. De drukke meting gebruikt voor die gebeurtenis de #1608-groep van 11.30 uur.
