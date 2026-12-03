# Feitcontroles vastleggen

Voer een getallencheck, namencheck en handmatige steekproef uit aan de hand van de bronnen. Leg per uniek bericht-ID elk oordeel vast als `goed`, `fout` (kritieke feitfout) of `null` (nog onbekend). Gebruik geen persoonsgegevens in het bestand. Voorbeeld:

```json
[{"id":"bericht-1","getallen":"goed","namen":"goed","steekproef":null}]
```

Draai `node scripts/meet-feiten.mjs beoordelingen.json`. De telling geeft het aantal volledig en onvolledig beoordeelde berichten, berichten met minstens één kritieke fout, volledig foutloos beoordeelde berichten en het aantal uitgevoerde steekproefbeoordelingen. Een fout telt ook bij een verder onvolledig bericht; die categorieën overlappen dus. De steekproeftelling bevat ook onvolledige beoordelingen.

Dit hulpmiddel beoordeelt geen feiten zelf en trekt geen steekproef. Selecteer en documenteer onafhankelijk en representatief 30 berichten per dag en controleer ze handmatig. Een lege of onvolledige meting bewijst geen nul fouten; een steekproef bewijst evenmin dat alle berichten feitelijk juist zijn.

De indicator `steekproefOmvangGehaald` geeft aan of minstens 30 steekproefbeoordelingen zijn ingevuld, inclusief beoordelingen met een fout. Gebruik één bestand per dag; de tool controleert de dag of representativiteit niet. Deze indicator zegt niets over het aantal fouten of de kwaliteit van de selectie.

`doel` is `niet gehaald` zodra een kritieke fout is vastgesteld, ook als andere controles ontbreken. Zonder fout is het `gehaald` bij minstens 30 steekproefbeoordelingen en volledig ingevulde controles voor alle ingevoerde berichten; anders is het `onbekend`. Dit oordeel betreft alleen het aangeleverde bestand, niet de representativiteit, de juiste dag of alle berichten.
