# Eerder vastgelegde handmatige ruismeting

Voor #1623 geldt de [automatische ruismeting](ruismeting.md) voor alle geselecteerde ID’s. De oorspronkelijke invoervorm blijft beschikbaar voor eerder vastgelegde beoordelingen. Per uniek bericht-ID bevat die twee oordelen met de waarden `true`, `false` of `null` (onbekend).

```json
[{"id":"bericht-1","column":true,"social":null}]
```

Draai `node scripts/meet-handmatige-ruis.mjs beoordelingen.json`. De telling geeft aantallen per kenmerk en telt een bericht met beide kenmerken eenmaal als ruis. Een bekend positief oordeel telt ook bij een verder onvolledig bericht; `zonderRuis` vereist twee negatieve oordelen. Het aandeel is alleen bekend als alle berichten volledig beoordeeld zijn en de lijst niet leeg is.

De oorspronkelijke invoervorm telt de vastgelegde oordelen voor columns en social posts. Leg selectie, datum en beoordelingsmethode bij de invoer vast.

`aandeelBereik` geeft bij een niet-lege steekproef de minimale en maximale fractie ruis: bekende positieve oordelen vormen de ondergrens, alle berichten behalve die met twee negatieve oordelen de bovengrens. Een positief oordeel met een onbekend tweede oordeel telt maar eenmaal. Het bereik beschrijft onzekerheid binnen de beoordeelde steekproef, geen statistisch betrouwbaarheidsinterval voor de gehele selectie. Bij een lege lijst is het bereik `null`.
