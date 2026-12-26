# AGENTS.md

Regels voor Codex en andere agents in deze repo (nieuwsinkort, Nederlandstalige nieuwssite op Cloudflare). Meer detail: [CLAUDE.md](CLAUDE.md), [README.md](README.md), [docs/architectuur.md](docs/architectuur.md). Dit bestand is zelfstandig leesbaar voor de regels.

## Regels

1. **Nooit deployen zonder uitdrukkelijke goedkeuring van Joey.** Niet draaien: `./deploy.sh`, `npm run deploy`, `wrangler deploy`, `wrangler pages deploy`, `wrangler secret`, `wrangler triggers`. Eenmalige goedkeuring geldt niet voor latere deploys.
2. **Geen secrets committen**: `.env`, `.dev.vars`, tokens, API-keys, de waarde van `RUN_KEY`, cookies. Variabelenamen in docs zijn prima.
3. **Werk op een branch + PR.** Nooit pushen naar `main`, niets mergen zonder Joey.
4. **Draai `npm test` één keer aan het eind**, niet per stap.
5. **Neuronbudget Workers AI respecteren**: `BUDGET`=9000/dag (gratis limiet 10.000), `CAP`=40 per run. Tiers: <70% hoofdmodel, 70–90% klein model (max 15), 90–100% alleen NL/Haarlem (max 8), daarna geen nieuwe selectie; tijdens een run kan Groq bij een bereikt Cloudflare-budget geselecteerde groepen overnemen. Zonder samenvatting volgt onder meer bij budgetuitputting extractieve tekst (`ruw: true`). Cache AI-uitkomsten in KV, geen AI-aanroepen in lussen of tests.
6. **Changelog als fragment**: schrijf `changelog.d/<issue>-<slug>.md` en bewerk `CHANGELOG.md` niet zelf; de coördinator voegt samen met `npm run changelog` (zie `changelog.d/README.md`).
7. Wijzig crons, bindings en vars (`wrangler.toml`, `worker/wrangler.toml`) en `DEPLOY_BRANCH` alleen als de taak dat vraagt.


## Agent-skills (pilot Matt Pocock, v1.3.2)

Vier vastgepinde skills staan in `.agents/skills/` (Codex) en via symlink in `.claude/skills/` (Claude Code): `tdd`, `code-review`, `diagnosing-bugs`, `pr`. Herkomst, pin en lokale afwijkingen: [.agents/skills/MATTPOCOCK-PIN.md](.agents/skills/MATTPOCOCK-PIN.md). Ze starten alleen als de opdracht ze expliciet noemt (`/naam` in Claude, `$naam` in Codex). De regels hierboven gaan altijd vóór een skill.

Aanvullingen voor deze repo:

- **Zelfcontrole vervangt geen review.** De bouwer mag zijn eigen werk controleren (ook met `code-review`), maar de onafhankelijke review door een andere worker blijft verplicht.
- **Geen issues aanmaken.** Agents maken geen GitHub-issues of projectitems aan; een gevonden probleem komt als notitie in de PR-beschrijving of het eindrapport. Issues lezen mag (`gh issue view`).
- **Geen extra workers.** Agents starten geen andere agents, workers of achtergrondjobs (geen `claude -p`, `codex exec`, parallelle subagents). `code-review` draait de twee assen (Standards en Spec) daarom na elkaar in dezelfde sessie, niet als parallelle subagents.
- `code-review`: de issue-tracker is GitHub `ItsCrewz/nieuwsinkort` (alleen lezen). De standaarden staan in `AGENTS.md`, `CLAUDE.md` en `docs/`. `/setup-matt-pocock-skills` bestaat hier niet en is niet nodig.
- `tdd`: zonder gebruiker in de sessie komen de seams uit de acceptatiecriteria van het issue; noteer ze in de PR in plaats van te wachten op bevestiging. De skill `codebase-design` is niet geïnstalleerd.
- `diagnosing-bugs`: geen belasting- of herhaallussen tegen productie of externe diensten (ook geen Workers AI-aanroepen), en geen productie-instrumentatie zonder Joey. `.agents/skills/diagnosing-bugs/scripts/hitl-loop.template.sh` vraagt om menselijke invoer en hoort niet in een headless run.
- `pr`: alleen voor de PR-beschrijving. De vaste PR-regels (branch + PR, `Closes #<issue>`, changelog-fragment, niet mergen) blijven gelden.

## Artikel-fetches

Behoud de controle via `worker/src/url.ts` bij og/artikel/Jina-jobs: HTTP(S), poort 80/443, geen IP-literals of lokale/interne hostnamen. Geweigerde redirect-eind-URL's leveren geen resultaat op.

## Essentials

- Stack: Vite 8, React 18, TypeScript 5, Tailwind 3, hls.js; Cloudflare Pages Functions (`functions/`); Worker `nieuwsinkort-uur` (`worker/`, Durable Objects `Runner`/`Fetcher`/`Budget`, KV `NIEUWS`, Workers AI).
- Commando's: `npm ci`, `npm run dev`, `npm run build` (bronnen + tsc + vite), `npm test`, `npm run typecheck:tests` (typecheck van `tests/`, los script), `npm run lint` (ESLint, config in `eslint.config.mjs`), `npm run lint:css`, `npm run lint:html` (na build), `npm run check` (lint, tests, build, CSS- en HTML-lint en typechecks voor Worker en Functions).
- Indeling: `src/` frontend, `functions/` Pages Functions (`data.json.ts`, `samenvatting.ts`, `meer.ts`, `media/dumpert/`, `media/beeld/`), `worker/src/` uur-Worker, `scripts/` hulpscripts, `tests/` tests, `public/` statisch (`data.json` is fallback-only en wordt niet meer ververst, zie docs/architectuur.md; `bronnen.json`), `prod-frozen/` bevroren oude build.

- Videofeed: `src/buffer.ts` bevat de pure bufferregels per netwerkniveau (ruim/zuinig/minimaal; volgende speler begrensd, verder vooruit niets) en wordt in `feed.tsx` gebruikt (`niveauVan`, `planVoor`, `maxBufferSeconden`); test `tests/buffer.test.ts`. De pool (#50) en direct starten (#51) blijven leidend. Zie CLAUDE.md.
- Stijl: TypeScript, ES modules, 2 spaties, dubbele quotes, puntkomma's; compacte code; commentaar in het Nederlands en kort (het waarom). Gedeelde code staat in `src/`. Functions en Worker gebruiken eigen kleine interfaces (`KV`, `Env`, `Ctx`); de Worker heeft daarnaast wel `@cloudflare/workers-types` (`worker/package.json`, `worker/tsconfig.json`).
- Worker draait op het Free plan: max 50 subrequests per aanroep, daarom batches via `Fetcher`.
- De fallback zonder AI gebruikt `src/bronlink.ts` voor een defensieve Nederlandse-broncheck; relatieve en ongeldige feedlinks mogen de uurrun niet laten crashen.
- Onbekende paden krijgen via `public/404.html` een echte 404 op Pages; hash-routes blijven onder `/`. Controleer een Pages-preview of productie met `node scripts/check-status.mjs <basis-url>`.
- Caching: `/data.json` altijd hervalideren (`fetch(..., {cache:"no-cache"})` zonder `?t=`), ETag/304 in `functions/data.json.ts`; browser `max-age=0`, gedeelde cache `s-maxage=60` en `stale-while-revalidate=240`. Gehashte `/assets/*` immutable; `_headers` regelt fonts, `/bronnen.json` en iconen.
- Laden: `index.html` start `/data.json` vroeg (`src/vroeg.ts`), Inter staat self-hosted in `public/fonts/` (geen Google Fonts, CSP `font-src 'self'`), en `NewsFeed` mount kaartinhoud alleen rond de huidige kaart (`leeg`-secties houden de hoogte). Zie [architectuur](docs/architectuur.md#laadprestaties-35).
- Weer is landelijk (`worker/src/weer.ts`, plaats "Nederland"; Buienradar-landstations, Open-Meteo noord/midden/zuid, KNMI-tekst en landelijke waarschuwingsregel, bron KNMI). Geen Haarlem-focus in het weer en in de `simpelWeer`-prompt (één AI-aanroep, invoer max 1500 tekens); de rubriek Haarlem blijft ongemoeid. Test: `tests/weer.test.ts`.
- Rubriek Buitenland: geen feedgroep maar een indeling achteraf van cat `nl` in `src/regio.ts` (`isBuitenland`/`herindeel`: buitenlandfeed of heel URL-padsegment, Nederlands anker, landwoorden). De Worker past dit toe na het bouwen van de items, de frontend bij het laden van `data.json`; bron-telling en bron aan/uit rekenen Buitenland onder groep `nl`. Sinds #476 telt ook de feedomschrijving mee, maar alleen via sterke plaatsaanduidingen en nooit als kop/ai of de omschrijving een Nederlands anker hebben. Tests: `tests/regio.test.ts`.
- AI-samenvattingen worden gecontroleerd (#476, `worker/src/somcheck.ts`, `tests/somcheck.test.ts`): slechte kern/samenvatting = één herpoging via de externe keten, daarna extractief `ruw: true` (markering `st.somAfgekeurd` in DO-opslag, geen extra KV-write); gecachete slechte sommen worden genegeerd; slechte punten vallen weg.
- Rubriek Sport (#435): alle sport buiten Voetbal, F1 en Auto, via `worker/src/sportcat.ts` (volgorde F1 > voetbal > auto > sport); buitenlandse topclubs/competities zijn altijd Voetbal, Sport alleen voor cat nl/buitenland/tech (nooit uit autobronnen). Tests: `tests/sportcat-algemeen.test.ts`.
- Clusteren van feedberichten: pure module `worker/src/cluster.ts` (`toks`, `sim`, `gelijk`, `cluster`), getest in `tests/cluster.test.ts`. Titeltokens met lichte NL-stam, synoniemen (verbod/verbieden, basisschool/basisonderwijs), hulpwerkwoorden (wil, gaat, moet…) als stopwoord en hoofdletter-acroniemen van 2 letters (AI, EU, VN; niet in titels helemaal in kapitalen). Samen als overlap ≥2 woorden met Jaccard ≥0,45 (zonder acroniemen) of ≥4 woorden met Jaccard ≥0,3; minstens 1 (voor de ruime regels 2) gedeeld woord buiten de lijst `ALGEMEEN` (jaartallen en postcodedelen tellen niet). Een kandidaat wordt met elk clusterlid afzonderlijk vergeleken (max over leden, niet met de unie van de tokens) en voegt alle clusters samen waar hij bij past. Beschrijving alleen als extra bewijs: bij ≥2 eigen titelwoorden streng (≥8 woorden, Jaccard ≥0,5), of bij 1 eigen woord + gedeeld acroniem (AI, EU) + ≥2 gedeelde titelwoorden (≥9 woorden, Jaccard ≥0,25). Eigennamen-regel (#469, `namen`, `naamRegel`; tests `tests/cluster-eigennamen.test.ts`, fixture `tests/fixtures/wolf-bram-feeds.json`): ook zonder titel-overlap samen bij ≥2 gedeelde eigennamen (hoofdletter midden in de zin, titel + beschrijving; ≥1 daarvan in beide titels), een gedeeld gewoon titelwoord (ook als samenstelling: `probleemwolf` eindigt op `wolf`, ≥4 letters) en ≥5 gedeelde woorden met overlapcoëfficiënt ≥0,25 in titel + beschrijving. Namen die in meer dan 6 kandidaten van de run voorkomen (Verstappen, Trump, Ajax) tellen niet mee; dezelfde uitgever twee keer nooit (#443); de regel verbindt nooit twee clusters die onderling niet al bij elkaar horen (overzichtsberichten als brug), onafhankelijk van de binnenkomstvolgorde: een cluster dat via de naamregel groeide houdt een `kern` (de gedeelde namen) en een volgende naam-samenvoeging moet daar minstens twee namen mee delen (twee bruggen, bijv. Malen/Roma en Inter–Milan, verbinden zo nooit twee wedstrijden). Een kandidaat die via de titelregel bij een cluster met `kern` past moet minstens min(2, kernomvang) kernnamen hebben, en een naam-treffer op een kernloos cluster met meerdere leden moet bij elk lid passen (#1027: een brug tussen twee verhalen verbindt ze in geen enkele volgorde); "dezelfde uitgever" vergelijkt de genormaliseerde uitgever ("NU.nl Voetbal" = "NU.nl"); `namen()` normaliseert naar NFC; de naampass slaat kandidaten met <2 namen of zonder titelnaam over. Conservatief houden. Naspelen op echte data: `tests/live-cluster.ts`, feeds ophalen met `scripts/feedtitels.mts`.
- Alle teksten (UI, docs, commits, commentaar) zijn Nederlands.
- Externe `href`'s in de UI altijd via `veiligeUrl()` (`src/url.ts`); feed-links in de Worker via `absUrl()` (`worker/src/parse.ts`).
- Worker-endpoints `/run` en `/uur`: gebruik `Authorization: Bearer <RUN_KEY>`, nooit een URL-sleutel. `force=1` wordt binnen tien minuten na de laatste runstart geweigerd. Test dit zonder echte AI-aanroepen.
- Videoherstel: `src/stall.ts` stopt de balk na 600 ms stilstand en probeert herstel na 3 s met data klaar of na 10 s zonder data; zo nodig herladen na nog 3 s. Tests: `tests/stall.test.ts`.
- Videopool (#50): de feed gebruikt precies 3 vaste `<video>`-elementen (slot = slide-index % 3 voor slide i-1, i, i+1), één keer gemaakt in `Feed` en geparkeerd in `.f-park` als ze niet in een slide staan; ze worden nooit aangemaakt of verwijderd tijdens het swipen, alleen van bron gewisseld (hls.js-instantie of `src`) en verplaatst naar de host-div (`.f-slot`) van de nieuwe slide terwijl hun bron leeg is. Welke slots een bron krijgen staat in de pure module `src/videopool.ts`: maximaal 2 (actief + volgende), behalve bij Save-Data/2G. YouTube-iframes blijven per slide buiten de pool. `muted`/`playsinline`/`webkit-playsinline` staan vóór de bron. Tests: `tests/videopool.test.ts`. Op een iPhone is dit nog niet geverifieerd (alleen Playwright-WebKit op Linux, met hls.js/MSE en mp4).
- Direct starten (#51): de volgende speler staat vooraf in de slide; toetsen, swipe en beeldwissel starten hem direct. De poster blijft zichtbaar tot er beelddata is. HLS buffert op het laagste startniveau circa 4 s op wifi en 2 s bij een herkende mobiele verbinding; native HLS en mp4 gebruiken preload=auto. Bij Save-Data en 2G krijgt alleen de actieve speler een bron; de volgende wordt pas bij de swipe geladen. Bij 500 kbit/s is één ongezien volgend filmpje circa 0,25 MB op wifi en 0,125 MB mobiel; de richtgrenzen zijn 1,55 MB en 0,36 MB per bezoek. Dit is geen harde limiet: native browsers bepalen zelf hoeveel zij ophalen, HLS haalt hele segmenten op en het aantal ongeziene filmpjes varieert. De werkelijke datakosten kunnen dus hoger uitvallen; de verbinding is niet in alle browsers herkenbaar. Niet op een echte iPhone geverifieerd.
- Tijdlogica: gedeelde Amsterdamse middernacht in `src/tijd.ts`; test DST en de referentiedag `gegenereerd` in `tests/filters.test.ts`. Relatieve filters blijven tegen nu rekenen, berichttijden hebben 20 minuten toekomstmarge.
- Vooraf laden (issue #34): zie CLAUDE.md. Kort: `src/voorladen.ts` (keuzelogica + runner) en `src/usevoorladen.ts` (hook); alleen na load + idle, alleen bij een zichtbaar tabblad, op alle verbindingen (ook Save-Data), geen AI.

## Beveiligingsheaders

Houd de CSP-hash in `public/_headers` gelijk aan de exacte inhoud van het inline thema-script in `index.html`. Pages Functions zetten zelf `X-Content-Type-Options: nosniff` (ook bij foutantwoorden); `_headers` geldt alleen voor statische bestanden. Laat `prod-frozen/_headers` ongemoeid zolang die build niet gebruikt wordt.

### Budget-DO (`/samenvatting`)

De Durable Object `Budget` (`worker/src/budget.ts`, logica in `src/budget.ts`, binding `BUDGET_DO`, migratie `v2`) is de enige eigenaar van het slot per video, de video-neuronen per dag en de Whisper-rem (`MAX_WHISPER_UUR` = 30). Zet die niet terug in KV. De DO spiegelt het dagtotaal naar KV `vid-neurons:<datum>` (de uur-Worker leest dat); zonder binding valt `functions/samenvatting.ts` terug op KV. Deploy: Worker vóór Pages. Workers Issues staat aan via `[observability.issues]`.

### KV-schrijflimiet uur-Worker

KV-writes zijn de krapste gratis limiet (1.000/dag), dus (#452): `uur`, `data-vooraf` en `meer` alleen bij gewijzigde inhoud of na 50 minuten (hartslag, `worker/src/opslag.ts`); `state`, de og-/ig-caches, `vooraf-log` en de tellerregels staan in DO-opslag (KV-kopie van `state` hooguit elke 50 minuten); de Runner kent alleen de paden `/run` en `/info`. `meta.kvWritesRun` en `meta.kvSleutels` zijn de echte telling van de run (tellende proxy om `env.NIEUWS`). Voeg geen nieuwe periodieke KV-schrijver toe zonder deze regels; zie [architectuur](docs/architectuur.md#opslag-kv-alleen-bij-wijziging-452).

`uur` wordt eerst apart geschreven. KV-eindschrijffouten worden gelogd via `console.error`; ook bij fouten op `state` of `meer` wordt het video-alarm gezet. Bij een fout op `uur` blijft de eerder opgeslagen versie staan.

Deploy-integriteit: `deploy.sh` weigert een vuile werkboom en een na de build van HEAD
 afwijkende `public/bronnen.json`, tenzij bewust `ALLOW_DIRTY=1` is ingesteld.
Dit vervangt nooit de vereiste deploygoedkeuring. Pages krijgt de commit-hash mee.
`npm run build` schrijft `dist/version.json` met `commit`, `datum` en `bronnenSha256`;
ook bij `SKIP_BUILD=1` vernieuwt het deployscript deze metadata.
De bronnenlijst gebruikt standaard `scripts/pipeline/feeds.json` en `filmpjes.py` uit
 dezelfde map; een externe `FEEDS_JSON` geeft een waarschuwing. Een ongewijzigde
 lijst behoudt haar generatiedatum. Gewijzigde bronnen eerst beoordelen en committen.


## Signalering van runfouten

`Runner` logt mislukte runs met `console.error`. DO-storage en KV `run-status` bevatten `faalReeks`, `laatsteFout` en `laatsteOk` (ISO-tijdstippen, aanvankelijk `null`). Succes zet de reeks op 0; het laatste fouttijdstip blijft bewaard. Per gewijzigde status volgt één KV-write. Opslagfouten worden apart gelogd; de runrespons blijft behouden. De cron logt ook niet-succesvolle HTTP-responsen en transportfouten. Ingeslikte fouten in Pages Functions loggen vaste context zonder foutobjecten of verzoekgegevens. Tests gebruiken uitsluitend lokale doubles. Een Cloudflare Notification vereist apart akkoord en dashboardconfiguratie.

Video-debug (#50): open `/?debug=1#/dumpert` voor de verborgen diagnose-overlay; alternatief: zet localStorage `nieuwsinkort-debug` op `1`. De overlay toont spelers, balkstand en recente media-events.

Geluid (#66): `src/geluid.ts` onthoudt de keuze voor filmpjes, shorts en Dumpert in sessie- en localStorage, met een geheugenfallback. Bij een gebruikersgebaar worden alle drie poolelementen vrijgegeven; weigert autoplay geluid, dan verschijnt „Tik voor geluid” zonder de keuze te wissen. YouTube krijgt de keuze via zijn iframe. Dit is nog niet op een echte iPhone geverifieerd.

## Browserrookproef

`npm run e2e` gebruikt Playwright en axe; installatie, gemeten baseline en beperkingen staan in [docs/browser-tests.md](docs/browser-tests.md). WebKit en iPhone draaien met `PW_WEBKIT=1` wanneer de benodigde systeembibliotheken aanwezig zijn.

Elke door Joey gemelde bug krijgt een regressietest in `tests/regressie/` met een echte fixture zonder secrets of persoonsgegevens.
