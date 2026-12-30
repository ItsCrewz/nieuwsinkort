# Automatische ruismeting (#1469, #1623)

`node scripts/meet-ruis.mjs <respons.json> <ISO-meettijdstip-met-tijdzone>` telt de kaarten in een opgeslagen datarespons volgens de dagfilter van de productiefeed, inclusief geldige `tijd` zonder `t`. De respons moet een geldige `gegenereerd` op de Amsterdamse dag van het meettijdstip bevatten. De tool werkt offline met het opgegeven tijdstip.

De hoofdselectie gebruikt dezelfde regels. De meting telt alleen-linkkaarten, ruwe tekst, ontbrekende verificatie, lege tekst, expliciete kenmerken van losse partij- en socialposts, columns, opinie, promotie, NRC-puzzels, kop gelijk aan kern en samenvatting, en kaarten zonder bruikbare bron-URL. De bestaande promotieregels herkennen ook andere spelkaarten. Journalistieke berichten over die onderwerpen kunnen gewoon door. Een bronlabel weegt alleen mee als alle bruikbare links dat soort bron betreffen.

`ruis` telt een kaart met ten minste één reden eenmaal. `selectie` meet de opgeslagen hoofdselectie uit de respons. Bij een lege of ontbrekende lijst is het aandeel onbekend. Een oude opname zonder verificatiemarkeringen kan daardoor een lege hoofdselectie opleveren wanneer je de selectie opnieuw berekent.

`node scripts/meet-handmatige-ruis.mjs --automatisch <respons.json>` controleert elke unieke ID in de opgeslagen selectie met dezelfde regels. Ongemarkeerde opinie, partijposts en reclame kunnen buiten de automatische herkenning vallen. Een kaart zonder gevonden redenen heeft voor die controle de status onbekend. Bewaar bij een vergelijking de respons en het meettijdstip, zodat dezelfde selectie opnieuw te meten is.
