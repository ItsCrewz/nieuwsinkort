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
