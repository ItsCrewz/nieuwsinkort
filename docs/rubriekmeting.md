# Rubriekmeting (#1469)

Leg voor een representatieve steekproef per bericht een unieke `id`, de toegekende `rubriek` en twee onafhankelijk vastgestelde labels `beoordelaar1` en `beoordelaar2` vast als JSON-lijst. Gebruik voor ontbrekende beoordelingen `null`; gebruik dezelfde exacte rubrieknamen. Voer offline uit: `node scripts/meet-rubrieken.mjs beoordelingen.json`.

De meting telt volledige overeenstemming en verschil, en onvolledige beoordelingen apart. Het aandeel overeenstemming heeft alleen volledig beoordeelde berichten als noemer. Juist en onjuist vergelijken de toegekende rubriek uitsluitend met de overeenstemmende labels; het aandeel juist gebruikt alleen die berichten als noemer. Zonder noemer is het aandeel `null`. Dubbele of lege identificaties en ontbrekende of lege labels worden geweigerd.

Rapporteer aantallen, verschillen, steekproefmethode en meetperiode naast de aandelen. Los meningsverschillen afzonderlijk op en bewaar de oorspronkelijke onafhankelijke oordelen. Deze score bewijst niet dat ≥98% van alle berichten juist is ingedeeld: selectievertekening, onvolledige beoordelingen en gedeelde fouten blijven mogelijk. Er is nog geen goudset of werkelijke meting met deze tool uitgevoerd.

De onder- en bovengrens voor juistheid gebruiken alle berichten in de steekproef als noemer. De ondergrens telt alleen berichten die beide beoordelaars juist achten; de bovengrens telt daarnaast alle berichten met een verschil of ontbrekend oordeel als mogelijk juist. Bij een lege steekproef zijn beide grenzen `null`. Dit bereik geeft de onzekerheid van onopgeloste beoordelingen weer en is geen betrouwbaarheidsinterval of bewijs voor de totale populatie.
