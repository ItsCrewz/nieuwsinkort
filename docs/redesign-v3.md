# Nieuws in Kort v3

De redactionele voorpagina volgt de v3-handoff van 25 december 2026: een fotofeature, Meest besproken op basis van het aantal bronnen, Snel bijgepraat op mobiel en een nieuwsraster met een handmatige briefing. Alle inhoud komt uit de bestaande data- en filterketen. Er worden geen nieuwsfeiten, foto's of populariteitscijfers toegevoegd.

`src/redactie.tsx` wordt afzonderlijk geladen. De bestaande schermvullende kaartfeed blijft beschikbaar via **Lees kaart voor kaart**. Zoeken gebruikt dezelfde zoekselectie, bronfilters, tijdvensters, woordmarkeringen en resultaatnavigatie. Rubriekpills scrollen horizontaal en houden de bestaande pijltjestoetsbediening. Bron- en leesinstellingen en het filterblad zijn bereikbaar via het instellingenicoon. Het landelijke weer en de volledige dagsamenvatting staan in **De dag in het kort**.

Bladwijzers staan onder `nieuwsinkort-bewaard-v3` in lokale opslag. Maximaal honderd artikelen worden inclusief inhoud en Amsterdamse nieuwsdag bewaard, zodat ze na het verdwijnen uit `data.json` leesbaar blijven. Ongeldige opslag wordt genegeerd; bij geweigerde opslag blijft de keuze in het geheugen. Bewaren synchroniseert tussen componenten en tabbladen. Verwijderen gebeurt met hetzelfde bladwijzericoon.

Plus Jakarta Sans (variabel, 400–700) en Instrument Serif (400) komen uit de aangeleverde export en staan in `public/fonts/`, inclusief hun OFL-licenties. Beide primaire fonts worden vooraf geladen met `font-display: swap`. Inter blijft de lokale fallback. De CSP en het inline thema-/datascript blijven intact.

De eerste v3-layout, gedeelde bediening, artikelweergave en reduced-motion-regels blijven in `index.css`. Video-overzichten, bronpanelen, aanvullende samenvattingspanelen en de oude lijstvormgeving staan samen met beweging in `uitgesteld.css`. De budgetten zijn ongewijzigd. De kaartfeed en oude lijst staan in eigen JavaScript-chunks, waardoor de hoofdbundel kleiner is.

`tests/redesign-v3.test.ts` controleert opslag, ontbrekende/corrupte data, renderstructuur, echte artikel-id's en font-/thematokens. `e2e/redesign-v3.spec.mjs` controleert de weergave met lokale beeld- en nieuwsfixtures, licht/donker, toetsenbord, contrast met axe, bewaren over een dataverversing, bronvergelijking, zoeken, focus-lezen, filters en terugschakelen naar de kaartfeed. Draaien met `npx playwright test e2e/redesign-v3.spec.mjs`; de gewone verificatie blijft `npm run check`.
