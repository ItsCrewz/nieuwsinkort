# Pipeline-scripts (Dagelijks Nieuws)

Deze scripts stonden oorspronkelijk in `/workspace/nieuws` op de box en werden gedraaid door de
Grok Bot-routine "Dagelijks Nieuws". Hier staan ze als kopie; lokaal onderhoud staat hieronder vermeld.

| Bestand | Wat het doet |
| --- | --- |
| `filmpjes.py` | Kandidaten voor de tabbladen "Filmpjes" (nieuwsfilmpjes) en "Dumpert"; geeft JSON met `filmpjes`, `dumpert` en `status`. Opties: `--dumpert`, `--filmpjes`, `--uren N`. |
| `ontdubbel.py` | Ontdubbelt filmpjes op video, URL en titel; de vaste invoer en uitvoer staan in `tests/fixtures/ontdubbel/`. Fouten bij URL-verwerking worden op stderr gemeld. |
| `weer.py` | Haalt het weer voor Haarlem op (oude pipeline; het live weer is sinds #37 landelijk en komt uit `worker/src/weer.ts`) (Buienradar, KNMI, Open-Meteo als terugval) en print het WEER-object als JSON. `--raw` voegt de volledige KNMI-tekst toe. |
| `yt_transcript.py` | `yt_transcript.py <video_id> [...]`: schone NL-transcriptie van een YouTube-video via Invidious (met terugvalopties). |
| `gemeenteraad_ori.py` | Recente gemeenteraad-/collegevergaderingen via Open Raadsinformatie (Elastic). Opties: `--gemeente`, `--max`, `--type`. |
| `officiele_bekendmakingen.py` | Recente officiële bekendmakingen via repository.overheid.nl (SRU), standaard gefilterd op nieuwswaardige types. Opties: `--gemeente`, `--max`, `--all`. |
| `feeds.json` | Lijst van bronnen/feeds. |
| `feeds_detail.json` | Extra detailgegevens per feed. |

De filmpjespipeline gebruikt YouTube en Dumpert; Instagram- en X-links worden niet als filmpje opgenomen. De filmpjespipeline meldt ook fouten bij het lezen van politieke feeds op stderr.

## Koppeling met de rest van de repo

- `scripts/build-bronnen.mjs` leest `feeds.json` via de omgevingsvariabele `FEEDS_JSON`
  (standaard `scripts/pipeline/feeds.json`) en `filmpjes.py` via `FILMPJES_PY`
  (standaard `scripts/pipeline/filmpjes.py`). Een andere invoer kan met die variabelen;
  een `FEEDS_JSON` buiten de repo geeft een waarschuwing.
- Vastgelegde `/workspace`-paden in de scripts zijn bewust niet aangepast.
- De offline test `tests/compliance-bronnen.test.ts` controleert `feeds.json` op verboden bronpatronen. `feeds_detail.json` en `filmpjes.py` staan op een begrensde TODO-lijst in die test; neem ze na de vervolgissues #126 en #1546 bewust op in de controle (#130).

## Optionele velden in `feeds.json`

`pad` (#448): alleen items waarvan het URL-pad dit stuk bevat tellen mee. Bedoeld voor sitemaps die meerdere regio's mengen (Alarmeringen Kennemerland: `alarmeringen.nl/sitemap-news.xml` met `/noord-holland/kennemerland/`). `build-bronnen.mjs` zet het in `bronnen.json` (`feeds[].pad`).

`filmpjes.py` leest Dumpert uit de RSS-feed van Dumpert. Deze levert niet voor elk item een thumbnail en bevat geen afspeelbare video-URL; de lijst bestaat uit links. Ook de Worker leest deze feed.
