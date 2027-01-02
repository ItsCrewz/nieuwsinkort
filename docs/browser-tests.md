# Browserrookproef

Filterblad-focus (#623): `PW_CHROME=/usr/bin/google-chrome npx playwright test e2e/filterblad-focus.spec.mjs --project=chromium` (nieuws en video; alleen Chromium).

Installeer na `npm ci` de browsers met `npx playwright install chromium firefox webkit` en draai `npm run e2e`. Playwright start lokaal Vite; externe verzoeken worden geblokkeerd. De proef gebruikt `public/data.json` en controleert vijf views op inhoud, browserfouten en axe-overtredingen met impact serious of critical. Standaard draaien Chromium, Firefox en Pixel 7 (Chromium). Met `PW_WEBKIT=1 npm run e2e` draaien ook WebKit en iPhone 15 (WebKit). Linux-hosts zonder de benodigde WebKit-systeembibliotheken slaan deze twee projecten standaard over; installeer de afhankelijkheden voordat je ze inschakelt. Emulatie vervangt geen test op echte telefoons.

De console-allowlist staat in `e2e/rookproef.spec.mjs` (geblokkeerde externe verzoeken, de dev-waarschuwing over de `fetchPriority`-prop en de Firefox-CORS-melding voor `video.twimg.com`). Axe rapporteert aantallen per view en project en faalt boven de baseline. Op 30 oktober zijn op Chromium, Firefox en Pixel maximaal 4 overtredingen op home, 3 op tech, 4 op filmpjes, 4 op dumpert en 1 op artikel gemeten. WebKit en iPhone konden op die Linux-host niet starten door ontbrekende systeembibliotheken en zijn dus niet meegenomen in deze meting. Beoordeel veranderingen voordat de baseline wordt verhoogd. De proef maakt geen deel uit van `npm run check`.

`e2e/beelden.spec.mjs` controleert de toegankelijke naam, gekoppelde toetsenbordinstructie en positie bij meerdere foto's, en het ontbreken van de instructie bij één foto. De test bedient de carrousel met beide pijltjestoetsen.

Zoeken heeft op desktop de sneltoets `/`, behalve tijdens invoer in een invoerveld, tekstvak of bewerkbare inhoud. Escape sluit het zoekveld en zet de focus terug op de zoekknop. De browserproef controleert dit naast de mobiele zoekweergave.

De beeldtest `e2e/beelden.spec.mjs` controleert de toetsenbordvolgorde en toegankelijke rollen bij één en meerdere foto's en na een laadfout, ook wanneer een verdwijnende knop focus heeft. Lokaal: `PW_CHROME=/usr/bin/google-chrome npx playwright test e2e/beelden.spec.mjs --project=chromium`. `tests/beelden-tabstop.test.ts` bewaakt dezelfde regels in `npm test` (en dus `npm run check`).

`e2e/a11y-serverpaginas.spec.mjs` (#584) draait axe (wcag2a/aa, 21a/aa) op `/vandaag` en een `/bericht/…`-fixturepagina, beide via de echte Pages Functions, in licht en donker en eist 0 serious/critical. Het wacht eerst op lopende animaties, omdat axe anders tussenkleuren van een fade als contrastfout meet. Lokaal: `PW_CHROME=/usr/bin/google-chrome npx playwright test e2e/a11y-serverpaginas.spec.mjs --project=chromium`. De deelknop op `/bericht` had al `aria-label="Deel dit bericht"` en 48×48 px (test in `e2e/bericht.spec.mjs`).

De mobiele browserproef `e2e/pinch-zoom-1462.spec.mjs` controleert de berekende aanraakregels; de bestaande carrouseltests controleren de toetsenbordbediening. Een CDP-multi-touchreeks meet de werkelijke visualViewport-schaal op een losse fotocarrousel, topbar en tabs. `tests/regressie/1462-pinch-zoom.test.ts` bewaakt de viewport en aanraakregels. Controle op een fysiek mobiel apparaat blijft nuttig voor browserspecifiek gedrag.

Terugvegen in een artikel (#583) staat in `e2e/terugvegen.spec.mjs`: iPhone-emulatie met aanraakgebeurtenissen, vaste tijd en geblokkeerde externe verzoeken. De test controleert ook herstel van de feedpositie, korte en verticale gebaren en reduced motion. Draai lokaal met `PW_CHROME=/usr/bin/google-chrome npx playwright test e2e/terugvegen.spec.mjs --project=chromium` (of laat `PW_CHROME` weg voor de geïnstalleerde Playwright-browser).

Voor terugvegen uit de filmpjesfeed (#1831) draait `npx playwright test --project=chromium filmveeg filmreis terugvegen kaartreis artikelovergang` ook de pinchtest op de YouTube-veegstrook. Draai voor de algemene pinchregressies apart `npx playwright test --project=pixel pinch-zoom`.

### Pinch-zoom (#1462)

De CSS-regressietest controleert zoomtoestemming op de feed, fotocarrousel en navigatie. De pixeltest verstuurt twee aanraakpunten via CDP en meet een schaal groter dan 1; deze gebruikt geen ingestelde paginaschaal als bewijs. Controle op een fysiek mobiel apparaat blijft nuttig.

De feedproef `e2e/pinch-zoom-1462.spec.mjs` meet ook een swipe en scrollpositie terwijl de vergroting behouden blijft. `PINCH_ZONDER_FIX=1` schakelt pinch-zoom op de feed uit: de schaalmeting zelf moet dan falen. De carrouseltest controleert toetsenbordbladeren bij behouden vergroting; de terugveegtest controleert reduced motion bij behouden vergroting en meet schaal tijdens multitouch. Scrollen tijdens een lopende pinch, fotobladeren met een veeg en navigatiebediening bij behouden zoom zijn nog niet bewezen. De CSS-regressietest en de feedproef bewaken de touch-actionregel.

De toetsenbordproef meet de vergroting ook direct na beide pijltoetsen; dit bewijst nog geen aanraakveeg of bediening van de navigatie.

Restcriteria (#1462), in `e2e/pinch-zoom-1462.spec.mjs` (Pixel 7, Chromium, CDP-aanraakgebeurtenissen, vaste klok, extern netwerk geblokkeerd). Wat de proeven aantonen, en niet meer:
- **Verticaal scrollen:** tijdens de pinch (vingers blijven liggen) verschuift de visuele viewport (`visualViewport.offsetTop`); de feedlijst `.nf` scrolt pas ná het loslaten, met één vinger, bij behouden schaal > 1. Tijdens de pinch scrolt de feedlijst dus niet.
- **Fotoveeg:** getest op een losse, apart gemonteerde `Beelden`-carrousel op de startpagina, niet op een carrousel in de echte feed of in een geopend artikel. Bij behouden schaal > 1 bladert een eenvingerveeg heen en terug.
- **Tabs en topbar:** tab kiezen en de knop Focus-lezen bedienen bij behouden schaal > 1.
- **Niet getest:** artikelbehoud (gedrag in een geopend artikel bij zoom), de onderste navigatie/knoppen (berichtteller, "69 berichten"), en een fysiek mobiel apparaat.
Let op: CDP-aanraakpunten zijn CSS-pixels van de visuele viewport, geen schermpixels met schaal. Negatieve controle met `PINCH_MUTATIE='<css>'`, bijvoorbeeld `.bl-track{overflow-x:hidden!important}` (fotoveeg), `.nf{overflow-y:hidden!important}` (scrollen) of `.tabs{pointer-events:none!important}` (tabs): de bijbehorende proef moet dan falen. De CDP-emulatie zet na het loslaten van een pinch de viewportpositie terug naar 0,0 (ook op een lege pagina), en één vinger boven de berichtenlijst scrolt die lijst in plaats van de viewport te verschuiven.

Stabiliteit: de proef `echt pinchgebaar vergroot foto en navigatie` wacht na de pijltoetsen op de echte `scrollLeft` van de carrousel (het label springt direct om, de soepele scroll loopt nog door) en op `visualViewport.scale === 1` vóór de laatste veeg.

`PW_CHROME` kiest optioneel een lokaal geïnstalleerde Chromium-binary voor de Chromium- en Pixel-projecten; zonder deze variabele gebruikt Playwright zijn eigen browser. Firefox en WebKit krijgen deze binary niet. De echte pinchproef meet schaal en carrouselpositie ook tijdens het gebaar en na beide pijltoetsen.

Terugvegen bij vergroting (#1462): `luisterTerugvegen` start geen veeg als `visualViewport.scale > 1` en annuleert een lopende veeg (`klaar()`) zodra de schaal tijdens het gebaar groter dan 1 wordt; een horizontale pan is dan van de browser. Twee bewakers:
- `tests/regressie/terugvegen-knoppen-953.test.ts` (draait in `npm run check`, nepdocument zonder echte klok of netwerk): geen veeg bij schaal 2, schaal >1 midden in een veeg annuleert en herstelt stijl en body-overflow zonder sluiten, en een veeg bij schaal 1 sluit het artikel nog wel.
- `e2e/pinch-zoom-1462.spec.mjs` (Pixel 7, CDP): pinch in een geopend artikel, daarna vier panveegbewegingen naar rechts vanaf lopende tekst, tot de visuele viewport de linkerrand raakt. De test eist dat het artikel zichtbaar blijft en dat de klasse `veegt` nooit verschijnt. Hij is lokaal rood zonder de fix in `src/terugvegen.ts` (`veegt` verscheen) en groen met de fix. CI draait geen Playwright; draai hem lokaal: `PW_CHROME=/usr/bin/google-chrome npx playwright test e2e/pinch-zoom-1462.spec.mjs --project=pixel`.

Nog niet aangetoond: de onderste feednavigatie en fotovegen in de echte feed bij pinchvergroting; een fysieke toestelcheck blijft open (#1462).
