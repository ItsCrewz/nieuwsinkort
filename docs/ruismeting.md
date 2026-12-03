# Ruismeting (#1469)

`node scripts/meet-ruis.mjs <respons.json> <ISO-meettijdstip-met-tijdzone>` telt in een opgeslagen datarespons (met `items`) de berichten van de Amsterdamse dag van het meettijdstip. De tool doet geen netwerkverzoeken en gebruikt de systeemklok niet.

Geteld wordt per bericht: letterlijke feedtekst (`ruw`), partijposts (`cat: politiek`), koppen die met `column:` beginnen, en kop, kern en samenvatting die gelijk zijn. `ruis` telt elk bericht één keer, ook als het meerdere kenmerken heeft; `aandeel` is `ruis` gedeeld door `totaal` (onbekend bij een lege dag). `selectie` toont dezelfde telling voor de hoofdselectie; die hoort 0 ruis te hebben.

Beperkingen: ongemarkeerde columns en social posts zonder `ruw`- of politiekkenmerk worden niet herkend, dus 0% is hiermee niet aangetoond. Een momentopname zegt niets over andere dagen; bewaar respons en meettijdstip en herhaal de meting.

Ook een expliciet afsluitend label `| Column`, `– Column` of `— Column` in de kop wordt als column herkend en uit de hoofdselectie geweerd. Nieuws over een column blijft behouden; ongemarkeerde columns blijven buiten deze herkenning.
