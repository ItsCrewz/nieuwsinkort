# Mobiele prestaties beoordelen

Leg mobiele p75-waarden uit Cloudflare Web Analytics vast voor dezelfde representatieve periode en populatie. Gebruik milliseconden voor LCP en INP en de dimensieloze CLS-score; gebruik `null` voor een ontbrekende waarde. Documenteer afzonderlijk de periode, bron, steekproefomvang en eventuele beperkingen; neem geen persoonsgegevens op.

```json
{"lcpMs":2500,"inpMs":200,"cls":0.1}
```

Draai `node scripts/meet-mobiele-prestaties.mjs meting.json`. De beoordeling vergelijkt de aangeleverde p75-waarden met de doelen LCP ≤2500 ms, INP ≤200 ms en CLS ≤0,1. Een overschrijding maakt het totaaloordeel niet gehaald; anders is het bij een ontbrekende waarde onbekend. Ontbrekende, negatieve en niet-eindige waarden zijn ongeldig behalve expliciet `null`.

Dit hulpmiddel verzamelt geen gegevens en berekent geen percentielen. Combineer p75-waarden van verschillende periodes of populaties niet tot een nieuwe p75. Een Lighthouse-meting is een aanvullende laboratoriumcontrole, geen vervanging voor mobiele RUM-p75. Zonder representatieve echte meting zijn de doelen niet aangetoond.
