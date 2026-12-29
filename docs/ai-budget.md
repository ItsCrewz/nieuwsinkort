# AI-budget en meting (#79)

Workers AI geeft 10.000 gratis neuronen per **UTC-dag** (reset 00:00 UTC, in de winter 01:00 en in de zomer 02:00 Amsterdamse tijd). Wij houden een eigen teller bij met plafond `BUDGET` (9000). Dit document beschrijft wat die teller meet, wat hij mist en hoe een quotafout wordt herkend. Gedrag per trap (70/90/100%): zie [architectuur](architectuur.md#tekst-ai-en-budget).

## Hoe er gemeten wordt

Pure logica in `src/budget.ts` (ook geëxporteerd door `worker/src/budget.ts`), getest in `tests/budget-meting.test.ts`.

- **Per aanroep** (`meetChat`): `r.usage.neurons` als Workers AI die meldt; anders `prompt_tokens`/`completion_tokens` × tarief (`RATES` in `worker/src/ai.ts`); ontbreken ook de tokens, dan 3,5 tekens per token. Elke aanroep zonder echte `usage.neurons` telt in `geschat`, zodat zichtbaar is hoeveel van de teller een schatting is.
- **Mislukte aanroep** (`meetFout`): een fout kan toch neuronen kosten. Geteld wordt de invoer volledig en de uitvoer als de helft van `max_tokens`. Een afgewezen aanroep (dagquota of tijdelijke fout) kost alleen invoer. Deze neuronen staan ook apart in `foutN`. De fout wordt doorgegooid; de aanroeper handelt hem af.
- **Per run** (`uur` → `meta`): `neuronenRun`, `tokensRun {in, uit}`, `aiCalls`, `aiFouten` (+ `aiFoutenAanroep`, `aiFoutenOutput`, `aiLaatsteFout`, `aiTerugval`, `aiTerugvalGroq`, `groqTokensVandaag`), `aiGeschat`, `neuronenFoutRun`, `aiTijdelijk`, `quotaReden` (`null`, `budget` of `dagquota`), `neuronFactor`, `budgetDag` (UTC-dag) en `dag {neuronen, calls, tokensIn, tokensUit, geschat, neuronenFout}`. Bestaande velden (`neuronenVandaag`, `neuronenVideo`, `quotaOp`) blijven.
- **AI-fouten (#431)**: `aiFouten` is de som van `aiFoutenAanroep` (aanroep of keten mislukt: exception, HTTP-fout, keten uitgeput) en `aiFoutenOutput` (antwoord ontvangen maar leeg, geen geldige JSON of nul bruikbare items). Het zijn fouten per stap (een groep berichten, de dagtekst, het weer), niet per providerverzoek; `aiCalls` telt gemeten Cloudflare-aanroepen en geslaagde externe aanroepen. `/status` toont alle velden (het leest `uur.meta`). Bij een externe fout logt de Worker aanbieder, model en HTTP-status of een vaste foutcategorie, zonder verzoekgegevens.
- `aiLaatsteFout` `{soort: "aanroep"|"output", bericht, tijd, bron?: "cloudflare"|"groq"|"mistral"}`: de laatste fout van de run, of `null`. Het bericht is kort (max 160 tekens) en opgeschoond (`schoonBericht` in `worker/src/ai.ts`: geen URL's of querystrings, sleutels of lange tokens); nooit prompt, artikeltekst of headers.
- **Terugval**: geeft Cloudflare bij `summarize` of `verdiep` een leeg of onbruikbaar antwoord, dan volgt precies één nieuwe poging via de bestaande externe keten (Groq eerst, daarna Mistral als die is ingesteld), alleen als daar nog ruimte is binnen de limieten (o.a. 200.000 tokens per dag per Groq-model). Geen extra Cloudflare-aanroep en geen lus. `aiTerugval` telt de pogingen (ook een leeg Cloudflare-antwoord dat `chat` zelf naar de keten doorzet), `aiTerugvalGroq` de geslaagde via Groq. Mislukt de poging ook, dan telt dat als `aiFoutenOutput` (of `aiFoutenAanroep` als de keten zelf faalt) en gaat de run door.
- **Groq-dagtotaal**: Worker (`state.llm["groq:<model>"]`) en Function houden elk een stand bij. Elke keten start met de som van beide; de bestaande Budget-DO telt verschillen van de Function atomair op en spiegelt wijzigingen naar KV `groq-chat:<UTC-dag>`. Bij de eerste wijziging neemt de DO de bestaande KV-stand over; na een mislukte spiegel volgt herstel bij de volgende wijziging. Zonder DO-binding blijft de KV-terugval per isolate serieel en is tussen isolates een race mogelijk. De Worker schrijft zijn verbruik ook bij als de run halverwege faalt of `state` niet wegschrijft. `groqTokensVandaag` in de run-meta is de som over modellen en beide bronnen, gelezen uit KV; KV-lezingen en gelijktijdige modelkeuze kunnen achterlopen.
- **Uitrol Groq-teller**: zet eerst de Worker met de uitgebreide Budget-DO klaar en daarna Pages. Zolang oude Pages-instanties nog rechtstreeks naar KV schrijven kan hun verbruik buiten de DO-stand vallen.
- **`vid-neurons`**: de Budget-DO is leidend; de KV-spiegel wordt bij een mislukte schrijfactie bij de volgende aanroep (ook `stand`) hersteld; de achterstand staat duurzaam in DO-opslag (`videovuil:<datum>`, geschreven vóór `video:<datum>` en vóór de KV-aanroep, gewist bij een geslaagde spiegel; de markering van gisteren ruimt de dagwissel op, een achterstand van een vorige dag wordt dus niet meer hersteld) en overleeft dus een herstart, de Function probeert een mislukte verrekening één keer opnieuw, en de KV-terugval (zonder binding) serialiseert lezen-en-schrijven per isolate; tussen isolates blijft een race mogelijk. De uur-Worker leest de spiegel bij de start en ververst hem vóór de AI-uitleg.
- **Per dag** (`state`, primair in DO-opslag van de Runner, KV-kopie hooguit ±50 minuten oud, zie architectuur #452): `neurons`, `calls`, `inTok`, `outTok`, `geschat`, `foutN`, met `neuronDag` (UTC-datum). Video: KV `vid-neurons:<UTC-dag>` (gespiegeld uit de Durable Object `Budget`).

## UTC-dag

De teller (`state.neurons`, `vid-neurons:<dag>`, de dagsleutels van de `Budget`-DO) loopt op `utcDag()`. De cache van samenvattingen in `state` blijft op de Amsterdamse dag (zoals #56); alleen de teller heeft een eigen `neuronDag`. Bij een nieuwe Amsterdamse dag blijft de teller staan zolang de UTC-dag gelijk is (tussen 00:00 en 01:00/02:00 Amsterdamse tijd is de oude UTC-dag nog actief); `zetDagTeller` nult hem pas bij een nieuwe UTC-dag. Een oude `state` zonder `neuronDag` telt als `datum`. De Amsterdamse datum blijft voor weergave, het dagfilter en de uurrem (`vs-uur:`).

## Veiligheidsfactor

Env `NEURON_FACTOR` (optioneel, standaard 1,12, begrensd op 0,5–5; niet in `wrangler.toml`) deelt het budget: effectief budget = `BUDGET / NEURON_FACTOR`. Standaard stopt AI bij circa 8036 eigen neuronen; met 1 als expliciete waarde bij 9000. De meting van 02-11 gaf 5424,5 neuronen bij Cloudflare tegenover 5116 intern (1,06×); per nieuwsrun waren de tellers gelijk. Het verschil komt uit video/Whisper en lokale wrangler-dev-harnassen. Bij dezelfde verhouding komt 8036 intern overeen met circa 8520 bij Cloudflare; lopende aanroepen kunnen het totaal nog verhogen. De factor geldt in de Worker (run en alarm) en in `functions/samenvatting.ts`. Instellen kan alleen door Joey (dashboard of `wrangler secret`/vars); dat valt onder de deploygoedkeuring.

## Quotafout herkennen

`aiFout(e)` geeft `dagquota`, `tijdelijk` of `overig`.

| Soort | Herkenning | Gevolg |
|---|---|---|
| `dagquota` | code `4006`, "daily free allocation", "used up your daily…", neuronen + daily/exceed | `quotaOut` voor de rest van de UTC-dag; KV-vlag `ai-quota:<UTC-dag>` (TTL 2 dagen) zodat Worker én Function stoppen; `/samenvatting` meldt "dagruimte op" |
| `tijdelijk` | 429, rate limit, capacity (3040), overloaded, time-out | alleen de rest van déze run geen AI (Worker, fallback `ruw`) of een 503 zonder cache (Function); volgende run probeert het opnieuw |
| `overig` | de rest | telt als mislukt (`aiFoutenAanroep`); Function cachet de fout 30 minuten |

Eerder gold elke fout met "limit", "429", "quota", "neuron" of "exceed" als dagquota; één tijdelijke 429 zette dus de hele dag AI uit.

## Alle plekken die Workers AI aanroepen

Alleen `env.AI.run` telt; vijf onderdelen praten er rechtstreeks of via `chat()` mee.

| Plek | Model | Meting | Opmerkingen |
|---|---|---|---|
| `worker/src/ai.ts` `chat()` (via `summarize`, `inHetKort`, `simpelWeer`, `verdiep`; aangeroepen vanuit `worker/src/index.ts`) | gemma-4-26b of granite-4.0-h-micro | `usage` → `state` + `meta` | succes én fout geteld sinds #79 |
| `functions/samenvatting.ts` `chat()` (video-punten) | idem | `u` → `vid-neurons:<UTC-dag>` via DO | succes én fout geteld sinds #79 |
| `functions/samenvatting.ts` Whisper (`whisper-large-v3-turbo`) | Whisper | duur × 46,64 neuronen/min; vooraf gereserveerd, achteraf verrekend | geen `usage` in de respons; duur uit `transcription_info`, anders schatting (`geschat`) |
| `worker/src/vooraf.ts` | geen eigen AI | roept `/samenvatting` met `pre:true` aan; neuronen komen uit het antwoord (`neuronen`) en dit is alleen een lokale rem per alarm | telt dus via de Function, niet dubbel |

`worker/src/filmgroep.ts` (#459) gebruikt `chat()` voor de indeling van Filmpjes in onderwerpgroepen; zie hieronder. Geen andere gebruikers van `env.AI` (`functions/meer.ts`, `data.json.ts` en de proxy gebruiken geen AI).

## Wat de teller nog steeds mist of onderschat (bevindingen)

1. **Verbruik buiten deze code.** Andere Workers of apps op hetzelfde account, het dashboard (Playground), AI Gateway of `wrangler dev` met remote AI (`npx wrangler dev` kost echte neuronen) delen hetzelfde dagquotum maar staan nergens in onze teller. Dit kan een deel van het verschil op 30-10 ±12:01 verklaren (±3.700 geschat tegen een vol quotum).
2. **De 3,5-tekens-per-token-schatting.** Zonder `usage.tokens` wordt de invoer onderschat bij Nederlandse tekst, JSON, getallen en URL's (vaak 2,5–3 tekens per token). Of `r.usage.neurons` echt voorkomt is niet bevestigd (geen echte aanroepen gedaan); is dat niet zo, dan is bijna elke aanroep een schatting. Check `meta.aiGeschat` tegenover `aiCalls`.
3. **Tarieven in `RATES`** staan hard in de code (en nogmaals, deels onvolledig, in `functions/samenvatting.ts`); een onbekend model valt terug op 10.000/30.000 per miljoen tokens. Wijzigt Cloudflare tarieven, dan loopt de teller scheef.
4. **Mislukte of afgebroken aanroepen** kosten mogelijk meer dan de schatting (half `max_tokens` aan uitvoer); een gegooide fout geeft geen `usage`. Sinds #79 geschat meegeteld, maar niet exact.
5. **Whisper:** de duurschatting zonder `transcription_info` (`bytes / 1,2 MB` per minuut voor mp4) en het aannemen van 46,64 neuronen/min kunnen afwijken; `vad_filter` verandert mogelijk wat Cloudflare factureert. Een Whisper-aanroep die faalt houdt de vooraf gemaakte reservering (de schatting) in `vid-neurons`; een gefaalde YouTube-ondertitelketen kost niets (geen AI).
6. **Worker schrijft de dagteller pas aan het einde van de run** (`st.neurons += usage.neurons` vlak vóór `schrijfRun`). Faalt de run daarvoor (exception, time-out, KV-fout op `state`), dan zijn de neuronen van die run kwijt, terwijl de AI-aanroepen wel gebeurd zijn. Open punt: de teller in de DO of per groep wegschrijven.
7. **Gelijktijdigheid:** de Worker leest `vid-neurons` één keer aan het begin van de run (`vidN`); video-verbruik tijdens de run telt pas in de volgende. Ook de reservering van `/samenvatting` kent het nieuwsverbruik van de lopende run niet. De `reserve` (260 per resterend uur) en de `PRE_MARGE` vangen dat deels op.
8. **Retries:** onze code doet zelf geen AI-retries. Cloudflare kan intern herhalen zonder dat wij het zien; dat staat dan alleen in de echte teller.
9. **Uurrem:** de rem van 30 Whisper-aanroepen per uur is een aantal, geen neuronen; het neuronbudget bewaakt de reservering vooraf.

## Controleren

1. Vergelijk `meta.dag.neuronen + meta.neuronenVideo` met de teller in het Cloudflare-dashboard (Workers AI) op hetzelfde UTC-tijdstip.
2. Is het verschil structureel groter dan 0%, stel dan `NEURON_FACTOR` in op (dashboard ÷ onze teller), bijvoorbeeld 1,3.
3. Staat `meta.quotaReden` op `dagquota`, dan zit er een KV-vlag `ai-quota:<UTC-dag>`; hij verloopt vanzelf en een nieuwe UTC-dag gebruikt een nieuwe sleutel.

## Samenvattingen per tab (#134)

Na de gewone berichtsamenvattingen gebruikt Home de bestaande briefing. Voor elke andere nieuwstab gebruikt de Worker maximaal tien berichten, met per bericht een korte kop en tekst. Een succesvolle AI-tekst blijft bij gewijzigde inhoud minstens zes uur staan; ongewijzigde inhoud blijft tot zeven dagen in de cache. Bij trap 3 of 4, quota of een vol runbudget gaat de keten via Groq en Mistral; zonder beschikbare aanbieder volgt extractieve tekst. Tijdelijke fouten stoppen AI voor de run. De bestaande `usage`, `state` en `meta` tellen het verbruik mee.

Schatting: 24 uurruns per dag, acht rubrieken met artikelen, gemiddeld 600 invoer- en 100 uitvoertokens per aanroep en gemiddeld vier vernieuwingen per rubriek per dag (bij ongewijzigd nieuws minder). Dat zijn 32 aanroepen per dag, gemiddeld 1,33 per run. Met het hoofdmodel en de tarieven uit `RATES` (9.091 en 27.273 neuronen per miljoen invoer- en uitvoertokens) is dat circa 8,2 neuronen per run en 262 per dag. Met het kleine model (2.457 en 18.252) is dat circa 4,4 per run en 106 per dag. Als alle aanroepen via Groq of Mistral gaan, zijn dat gemiddeld 800 invoer- en 133 uitvoertokens per run, oftewel 19.200 en 3.200 per dag. Dit is een schatting, geen harde grens: cacheverval, fouten, tokengebruik en wisselende tabs kunnen de uitkomst veranderen.

## Nieuwsstijl van kop en samenvatting (#427)

De prompt van `summarize` in `worker/src/ai.ts` vraagt per bericht twee velden in nieuwsstijl, zonder extra aanroepen of extra neuronen:

- **`kop`**: wie/wat/waar met de kern van het nieuws, concreet en feitelijk.
- **`ai`**: één à twee zinnen met de kern, met data, plaatsen en namen uit de bron behouden. Geen opvulzinnen en geen interpretatie of duiding die niet in de bron staat. Afkortingen blijven neutraal (niet uitgeschreven of aangevuld op eigen gezag).

## Aandeel per run, run-slot en alarmteller (#451)

- **Tijdsgebaseerd aandeel**: `runsLeft` komt uit `worker/src/runslot.ts`, niet meer uit het uur. Interval = werkelijke tijd sinds de start van de vorige geplande run (DO-opslag `vorigeRunStart`), afgerond op 5 minuten, begrensd op 5..60; onbekend = 60. `runsLeft = max(1, minuten van het huidige slot tot 24:00 Amsterdam / interval)`. Bij interval 60 is dat exact `23 - uur + 1`, dus uurlijks draaien rekent hetzelfde als voorheen. `runBudget` en `diepRun` houden hun formules (factor 2, max 700); de ondergrenzen 300 en 120 schalen mee met `interval / 60` (bij 60 ongewijzigd), anders kan een cron van 5 minuten met alleen de ondergrens het dagbudget in de ochtend opmaken. Een handmatige `force`-run hergebruikt het laatst gemeten interval en verschuift de meting niet. `meta` bevat `runInterval` en `runsLeft`.
- **Run-slot**: `Runner.fetch` reserveert `runSlot` (starttijd) in DO-opslag. Is het slot jonger dan 10 minuten, dan volgt 409 `{ ok:false, overgeslagen:"vorige run nog bezig" }`; dat telt niet als mislukte run (geen `run-status`, geen `faalReeks`) en `scheduled()` logt het met `console.log`. Een ouder slot geldt als crash en wordt overgenomen. Het slot wordt in `finally` vrijgegeven. De force-regel (`laatsteRun`, 10 minuten, 429) is ongewijzigd.
- **Alarmteller per uur**: `vooraf = { uur, n }` wordt alleen gereset als het Amsterdamse uur verandert, en een nieuw alarm wordt alleen gezet als er geen eerder of gelijk alarm gepland staat. `MAX_ALARMS_PER_UUR` (3) geldt dus per uur, ook bij runs elke 5 minuten. De alarmformule blijft per uur.

## AI bundelen en "In het kort" begrenzen (#453)

Bij een cron van elke 5 minuten (`runInterval` = 5, #451) mag de AI niet elke run losse aanroepen doen. Logica in `worker/src/bundel.ts`, aangeroepen vanuit `runBinnen`:

- **Alleen nieuwe items**: de AI-kandidaten (`todo`) zijn clusters zonder bewaarde samenvatting (per link of titelhash). Bewaarde samenvattingen worden nooit opnieuw gemaakt.
- **Bundelen**: de AI-stap voor de gekozen clusters (`pick`) loopt alleen als (a) `pick.length` ≥ `BATCH` (5, de batchgrootte van één aanroep), of (b) het oudste wachtende cluster bij wachten tot de volgende run (`now + runInterval`) langer dan 10 minuten zonder AI-tekst zou zijn, of (c) het een force-run is. Anders wachten de clusters: zelfde terugval als bij een vol run-budget (`noAI`: extractieve tekst met `ruw: true`, geen andere weergave).
- **Eerst gezien**: `state.aiGezien` (sleutel = clustersleutel, waarde = ms). Alleen clusters van vandaag zonder samenvatting; een cluster verdwijnt zodra hij een samenvatting heeft of uit de feeds is. De state wordt per Amsterdamse dag opnieuw opgebouwd, dus de lijst groeit niet.
- **Uurlijks (interval 60)**: voorwaarde (b) is altijd waar, dus alles gaat direct zoals voorheen (zelfde aanroepen, items en teksten).
- **Bij */5**: een los nieuw cluster krijgt AI na 10 minuten (de tweede run erna), meerdere nieuwe clusters delen één aanroep. Grofweg 1 aanroep per 3 nieuwe clusters bij één nieuw bericht per run, in plaats van 1 per cluster.
- **"In het kort"**: hooguit eens per 30 minuten (`now - st.kortAt >= 30 min`, `kortAt` wordt alleen bij succes gezet), behalve bij force. Daarbovenop gelden de bestaande regels (alleen bij gewijzigde berichten, trap 2 hooguit eens per 3 uur). Bij runs ±60 minuten uit elkaar verandert er niets.
- **Taboverzichten en "diep"** doen al alleen werk bij wijziging (taboverzicht: gecachet tot 6 uur of zolang de berichten gelijk zijn; uitleg: alleen berichten zonder `st.diep`, begrensd door `diepRun`) en zijn niet aangepast.
- **Grenzen blijven gelden**: de bundeling beslist alleen óf de bestaande AI-stap loopt. Run-budget (`runBudget`, #451), dagbudget en quota, de trappen (`capN`), `PRE_MAX` = 0,85 in `functions/samenvatting.ts` en de 85%-grens van de vooraf-alarmen in `Runner.alarm` zijn ongewijzigd (`tests/ai-bundel.test.ts`).
- **Meta in `uur`**: `aiWachtend` (aantal clusters dat deze run bewust wacht) en `aiGebundeld` (true als de AI deze run is uitgesteld).

## Filmpjes in onderwerpgroepen (#459)

- **Eén call per run, alleen voor nieuwe filmpjes**: `groepeerFilmpjes` (`worker/src/filmgroep.ts`) stuurt alleen filmpjes zonder bewaarde groep, maximaal 40 per call (`GROEP_MAX`; de rest volgt in de volgende run). Zonder nieuwe filmpjes geen call. Prompt per filmpje: titel, korte tekst, kanaal en kanaalbeschrijving; antwoord strikt JSON `{"items":[{"id":1,"groep":"Sport"}]}`, geen JSON-modus-terugval en geen herhaalpoging (`chat()` zelf valt wel terug op Groq/Mistral als Cloudflare faalt).
- **Budget**: dezelfde poort als de taboverzichten (`tabAiRoute` met `tier()`, `quotaOut`, `runCapped`/`runBudget`, `tijdelijk`); de call staat ná het nieuws, de "In het kort" en de taboverzichten, dus hij gebruikt alleen wat die overlaten. Neuronen gaan via `usage` mee in `meta.neuronenRun` en de dagteller.
- **Kosten**: ongeveer 4 tot 8 neuronen bij een paar nieuwe filmpjes (±350 tokens vaste instructie, ±70 tokens per filmpje, ±15 tokens uitvoer per filmpje); een volle call van 40 filmpjes ongeveer 40 neuronen. In een gewone dag ligt het totaal ruim onder 100 neuronen (<1% van `BUDGET`).
- **Terugval**: geen budget, AI-fout, time-out (25 s) of ongeldige JSON geeft de deterministische kanaalregel (`terugvalGroep`: sportkanalen Sport, RTL Boulevard/Shownieuws Showbizz, PowNews/AutoWeek e.d. Opvallend, Politiek-kanalen uit `bronnen.json` Politiek, de rest Nieuws). Die terugval wordt niet bewaard, een volgende run probeert opnieuw. Een geldig antwoord waarin één filmpje ontbreekt of een onbekende groep krijgt, telt als poging; na 3 pogingen (`GROEP_POGINGEN`) wordt de terugval bewaard, zodat één onbruikbaar filmpje niet elke run een call kost.
- **Meta in `uur`**: `filmGroepNieuw` (aantal nieuw en definitief ingedeeld) en `filmGroepAi` (true als er deze run een call was).

## Timeout en retry van LLM-aanroepen (#873)

`src/llm-aanroep.ts` (gedeeld door `worker/src/ai.ts` en `functions/samenvatting.ts`):

- **Timeout**: elke Cloudflare-chataanroep krijgt een timeout uit env `LLM_TIMEOUT_MS` (standaard 45 s, begrensd op 1–120 s; ongeldig = standaard). `wrangler.toml` zet de variabele niet; de standaard staat in de code.
- **Retry**: hooguit één, na 1,5 s backoff, alleen bij een timeout of 5xx. 429, capaciteit (3040) en dagquota (4006) worden niet opnieuw geprobeerd; de aanroeper valt dan terug op Groq/Mistral zoals voorheen.
- **Foutclassificatie** (`classificeer`): alleen `status`/`statusCode`, de Workers AI-codes (`3040:`, `3043:`, `4006`) en "HTTP 503"/"status 503". Een los getal in vrije tekst is nooit een status. `aiFout` in `src/budget.ts` blijft ongewijzigd voor het quotabeleid.
- **Logs**: `llm: <soort> model=<model> duur=<ms>ms poging=<n>`; nooit prompt, antwoord of sleutel.
- **Budgetmeting**: elke mislukte poging gaat apart door `meetFout` (invoer plus de helft van `max_tokens`), ook de retry en ook een timeout. Het timeoutbericht bevat bewust niet het woord "timeout", zodat de meting het niet als afgewezen aanroep (zonder uitvoerkosten) telt.
- **Whisper**: wel een timeout (60 s), geen retry. De vooraf gereserveerde neuronen blijven staan en bij een timeout wordt niets extra verrekend, dus er komt geen dubbele kost bij.
- **Budgetcheck vóór de retry (timeout)**: `ai.run` kent geen annuleersignaal, dus na een timeout loopt de eerste call door en kan hij toch neuronen kosten. Een retry na een timeout mag daarom alleen als de aanroeper die toestaat (`magRetry` in `metRetry`); zonder callback of bij weigering volgt direct de terugval op Groq/Mistral. Worker: `usage.magRetry` staat alleen een retry toe in tier 1 (<70%) en onder het run-plafond (`runBudget`); de eerste poging is dan al gemeten. `/samenvatting`: alleen als de ruimte min wat deze aanroep al kostte nog minstens 60 neuronen is. Een 5xx-fout is een afgeronde mislukking en houdt de retry zonder deze check.
- **Meting vóór/na (#285)**: bewust overgeslagen. Echte AI-aanroepen zijn hier verboden en een mock-simulatie van neuronenverbruik bij timeouts zou alleen de eigen aannames bevestigen. Het gedrag is vastgelegd in `tests/llm-aanroep.test.ts` (retry wel/niet bij ruimte, meting van de timeoutpoging). De dagelijkse Cloudflare-teller blijft de eindwaarheid (`NEURON_FACTOR`).

Externe chatverzoeken krijgen naast de abortsignal ook een harde timeout rond de volledige aanbieder-aanroep, inclusief uitlezen van het antwoord. Een transport dat de abort negeert kan zo de keten niet laten hangen; de gereserveerde externe tokens blijven conservatief geteld.

## Afgeschaft of onbekend model (#1642)

Sinds #1642 is het spaarmodel `@cf/ibm-granite/granite-4.0-h-micro` (1542 neuronen per 1M invoertokens, 10158 per 1M uitvoertokens). Het vorige spaarmodel `@cf/meta/llama-3.2-1b-instruct` (2457 / 18252) is door Cloudflare afgeschaft en gaf sindsdien bij elke aanroep een fout, waardoor er boven 70% budget geen nieuwe samenvattingen meer kwamen zodra de externe terugval (Groq/Mistral) op was.

Faalt een Workers AI-model omdat het afgeschaft (HTTP 410 of foutcode 5028) of onbekend is, dan logt `chat()` in `worker/src/ai.ts` de regel `llm: model afgeschaft of onbekend model=<model>; terugval naar volgend model` en probeert het de modellen uit `MODELLEN_TERUGVAL` (`src/modellen.ts`): eerst het spaarmodel, dan het hoofdmodel, zonder het mislukte model zelf. Dat gebeurt alleen als het budget nog ruimte geeft (`magKlein`). Daarna volgt de gewone externe keten. Andere fouten houden de bestaande terugval.
