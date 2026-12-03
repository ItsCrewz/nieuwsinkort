# Dubbelmeting (#1469)

`node scripts/meet-dubbels.mjs <respons.json> <ISO-meettijdstip-met-tijdzone>` telt in een opgeslagen datarespons (met `items`) hoeveel berichten van de Amsterdamse dag van het meettijdstip dezelfde gebeurtenis als een ander bericht beschrijven. Geen netwerkverzoeken, geen systeemklok.

Twee berichten gelden als dubbel bij ≥4 gedeelde titelwoorden met Jaccard ≥0,6 (`titleTokens` uit `src/dedup.ts`), of als `zelfdeVerhaal` ze als dezelfde rechtszaak of wedstrijd herkent. Dubbels worden transitief tot een groep samengevoegd. `overbodig` = berichten minus groepen-van-één (per groep alles behalve één); `aandeel` = `overbodig` / `totaal` (onbekend bij een lege dag). `selectie` toont dezelfde telling voor de opgeslagen hoofdselectie in de respons; ontbreekt die, dan is de telling leeg. De feed volgt het productiedagfilter, inclusief de responsdag en berichten met alleen `tijd`.

Doel uit de fase-0-audit: <2% dubbele gebeurtenissen. Beperking: parafrases met weinig gedeelde woorden (de "constructie"/"mergelblokken"-gevallen) worden niet herkend, dus 0% is hiermee niet aangetoond, en onterecht samenvoegen (doel <1%) wordt niet gemeten. Een momentopname zegt niets over andere dagen; bewaar respons en meettijdstip en herhaal de meting.
