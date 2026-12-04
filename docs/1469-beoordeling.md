# Goudset en clusterlijst voorbereiden (#1469)

De volledige opgeslagen momentopname van PR #1539 is de kandidaat-goudset: 182 berichten uit één opname op 4 december 2026. De lijst is reproduceerbaar en offline, maar niet aangetoond representatief voor andere dagen. De labels zijn nog geen goudstandaard. Clusters zijn de items met minstens twee verschillende bronnamen (na trimmen en hoofdletterongevoelig vergelijken); dit is een benadering van bronidentiteit. De opname bevat bronlinks, maar niet de afzonderlijke oorspronkelijke koppen: raadpleeg de bronnen als dat nodig is; een onbereikbare of onvoldoende duidelijke bron betekent geen oordeel. De opname maakt geen latere wijzigingen zichtbaar.

```sh
node scripts/1469-beoordeling.mjs export tests/fixtures/1469-meting/data.json /tmp/1469
```

Dit maakt `goudset.json`, `clusterlijst.json` en twee afzonderlijke invulbestanden. Elk item bevat de oorspronkelijke toegekende rubriek en inhoud; de AI-tekst uit de opname is een samenvatting, geen beoordeling. Er zijn geen AI-voorbeoordelingen ingevuld. Beide mensen werken onafhankelijk, zonder elkaars antwoorden, en vullen hun eigen naam en per ID `oordeel` in met de correcte exacte rubrieknaam of `null` bij twijfel. Voor elk cluster vullen zij `onterecht` in: `true` bij verschillende samengevoegde gebeurtenissen, `false` bij één gebeurtenis, `null` bij twijfel. Bewaar beide oorspronkelijke bestanden ongewijzigd na invullen. Verander de set, IDs en aantallen niet.

```sh
node scripts/1469-beoordeling.mjs meet /tmp/1469/goudset.json /tmp/1469/beoordelaar1.json /tmp/1469/beoordelaar2.json
```

De berekening weigert ontbrekende, extra of dubbele IDs, ongeldige waarden en identieke of lege beoordelaarsnamen. De naam bewijst geen onafhankelijkheid; organiseer en controleer die zelf. Rubriekovereenstemming gebruikt volledig beoordeelde items als noemer; rubriekjuistheid alleen items waarop de beoordelaars overeenstemmen. Voor clusters worden verschillen en ontbrekende oordelen apart geteld; het percentage onterechte samenvoegingen gebruikt uitsluitend clusters met twee overeenstemmende oordelen als noemer. Aandelen zijn fracties (vermenigvuldig met 100 voor procenten), en `null` zonder noemer. Grenzen en verdere beperkingen staan in [rubriekmeting](rubriekmeting.md) en [samenvoegmeting](samenvoegmeting.md). Los verschillen afzonderlijk op en bewaar de originele oordelen; rapporteer altijd aantallen, uitsluitingen en selectieperiode. De lijst met bronnen kan onvolledig zijn voor beoordeling van de oorspronkelijke clustering.

De acceptatiecriteria blijven open tot Joey's menselijke beoordeling en de vereiste onafhankelijke beoordelingen beschikbaar zijn. Deze voorbereiding claimt geen kwaliteitscijfers.
