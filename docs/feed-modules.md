# Videofeedmodules

De videofeed gebruikt `src/feed-samenvatting.tsx` voor de samenvattingsknop en het dialoogvenster. De knop blijft onderdeel van de feed en gebruikt dezelfde cache en samenvattingshook.

`src/feed-youtube.tsx` bevat de YouTube-speler en de communicatie met het iframe; de feed gebruikt dezelfde speler en oorsprong voor bediening.

`src/feed-scrub.tsx` verzorgt de bedienbare voortgangsbalk; de bestaande export via `feed.tsx` blijft beschikbaar.

De rest van de feed is voor #302 opgesplitst zonder gedragswijziging; elk bestand is korter dan 400 regels en `src/feed.tsx` (de `Feed`-component) blijft het ingangspunt:

- `src/feed-bar.ts`: voortgangsbalk (`useBar`) en de spelertypen (`PlayerProps`, `SeekApi`, `SeekRef`).
- `src/feed-gereed.ts`: voorrang voor het actieve filmpje (`signalReady`, `resetReady`, `whenReady`).
- `src/feed-pool.ts`: de vaste videopool (`maakPool`), de framebewakingstypen en de diagnosetellers.
- `src/feed-slide.tsx`: `Slide` (speler, poster, info en dubbeltik-sprong).
- `src/feed-native.tsx`: `NativePlayer` (mp4/HLS uit de pool), met `feed-native-bron.ts` (bron koppelen: native of hls.js) en `feed-native-waak.ts` (stilstand- en framewaakhond).
- `src/feed-swipe.ts`: swipe herstellen en de volgende speler direct starten.
- `src/feed-gebaren.ts`: touch- en geluidsgebaren op de feed.
- `src/filmveeg.ts`: terugvegen uit de feed (horizontaal); `veegtFilm` houdt de verticale gebaren van `feed-gebaren.ts` buiten een lopende veeg.
- `src/feed-zicht.ts`: pauzeren bij verbergen en de geparkeerde pool in de feed.
- `src/feed-geluid-vrij.ts`: poolelementen eenmalig vrijgeven voor geluid.

De volgorde van hooks en effecten is gelijk gehouden aan die van het oorspronkelijke bestand. De bronnentests `tests/feed-inert.test.ts` lezen daarom ook `src/feed-slide.tsx`.
