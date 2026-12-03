# Handmatige ruismeting

Beoordeel een onafhankelijk gekozen steekproef van de hoofdselectie op columns en social posts, ook als zij niet automatisch herkenbaar zijn. Leg per uniek bericht-ID beide oordelen vast als `true`, `false` of `null` (onbekend); gebruik geen persoonsgegevens. Bijvoorbeeld:

```json
[{"id":"bericht-1","column":true,"social":null}]
```

Draai `node scripts/meet-handmatige-ruis.mjs beoordelingen.json`. De telling geeft aantallen per kenmerk en telt een bericht met beide kenmerken eenmaal als ruis. Een bekend positief oordeel telt ook bij een verder onvolledig bericht; `zonderRuis` vereist twee negatieve oordelen. Het aandeel is alleen bekend als alle berichten volledig beoordeeld zijn en de lijst niet leeg is.

De tool beoordeelt of selecteert geen berichten zelf en meet uitsluitend deze twee kenmerken. Leg selectie, datum en beoordelingsmethode vast en herhaal op representatieve dagen. Een lege of onvolledige steekproef bewijst geen 0% ruis; ook een volledige steekproef bewijst niet dat alle berichten ruisvrij zijn. De automatische meting in `docs/ruismeting.md` blijft afzonderlijk beschikbaar.

`aandeelBereik` geeft bij een niet-lege steekproef de minimale en maximale fractie ruis: bekende positieve oordelen vormen de ondergrens, alle berichten behalve die met twee negatieve oordelen de bovengrens. Een positief oordeel met een onbekend tweede oordeel telt maar eenmaal. Het bereik beschrijft onzekerheid binnen de beoordeelde steekproef, geen statistisch betrouwbaarheidsinterval voor de gehele selectie. Bij een lege lijst is het bereik `null`.
