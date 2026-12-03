# Videofeedmodules

De videofeed gebruikt `src/feed-samenvatting.tsx` voor de samenvattingsknop en het dialoogvenster. De knop blijft onderdeel van de feed en gebruikt dezelfde cache en samenvattingshook.

`src/feed-youtube.tsx` bevat de YouTube-speler en de communicatie met het iframe; de feed gebruikt dezelfde speler en oorsprong voor bediening.

`src/feed-scrub.tsx` verzorgt de bedienbare voortgangsbalk; de bestaande export via `feed.tsx` blijft beschikbaar.
