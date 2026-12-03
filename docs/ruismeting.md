# Ruismeting (#1469)

`node scripts/meet-ruis.mjs <respons.json> <ISO-meettijdstip-met-tijdzone>` telt in een opgeslagen datarespons (met `items`) de berichten volgens dezelfde dagfilter als de productiefeed, inclusief geldige `tijd` zonder `t`. De respons moet een geldige `gegenereerd` op de Amsterdamse dag van het meettijdstip bevatten. De tool doet geen netwerkverzoeken en gebruikt de systeemklok niet.

Geteld wordt per bericht: letterlijke feedtekst (`ruw`), partijposts (`cat: politiek`), koppen die met `column:` beginnen, en kop, kern en samenvatting die gelijk zijn. `ruis` telt elk bericht één keer, ook als het meerdere kenmerken heeft; `aandeel` is `ruis` gedeeld door `totaal` (onbekend bij een lege dag). `selectie` telt de opgeslagen hoofdselectie in de respons; ontbreekt die, dan is de telling leeg en het aandeel onbekend.

Beperkingen: ongemarkeerde columns en social posts zonder `ruw`- of politiekkenmerk worden niet herkend, dus 0% is hiermee niet aangetoond. Een momentopname zegt niets over andere dagen; bewaar respons en meettijdstip en herhaal de meting.

Ook een expliciet afsluitend label `| Column`, `– Column` of `— Column` in de kop wordt als column herkend en uit de hoofdselectie geweerd. Nieuws over een column blijft behouden; ongemarkeerde columns blijven buiten deze herkenning.
