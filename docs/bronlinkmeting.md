# Bronlinkmeting (#1622, stap 7 van #1469)

De offline meting koppelt elk kaart-ID uit `items` van de opgeslagen publieke dagrespons aan de bronlinks en hun gedateerde uitslag. Alle kaarten tellen mee, inclusief alleen-linkkaarten. De JSON-uitvoer vermeldt de methode als `automatisch`. De meting doet zelf geen netwerkverzoeken.

```bash
node scripts/meet-bronlink-reeks.mjs tests/fixtures/1622/manifest.json
node scripts/meet-bronlink-reeks.mjs tests/fixtures/1616/manifest-2912.json
```

## Opname en controlebewijs

Gebruik een [dagrapportmanifest](dagrapport.md#manifest) met versie `1`. Voeg per opname desgewenst `"bronlinkbewijs": "controles.json"` toe naast `naam`, `tijd` en `respons`. Paden zijn relatief aan het manifest. Bij meer opnamen met hetzelfde tijdstip telt de eerste en vermeldt `dubbeleOpnamen` de overige namen. Ontbrekend bewijs geeft onbekende URL-uitkomsten. Bij een ontbrekende respons is ook de kaartnoemer onbekend.

Het bewijsbestand voor één opname bevat één record per gecontroleerde bron-URL. Gebruik publieke HTTP(S)-URL’s, zonder inloggegevens, op poort 80 of 443. Verzamel het bewijs uitsluitend via toegestane automatische controles buiten de publicatieroute. Respecteer bronvoorwaarden, toegangsbeperkingen en de controle op externe adressen bij elke redirect. Bewaar alleen de benodigde metadata.

```json
{
  "versie": 1,
  "opnametijd": "2026-12-29T12:00:00+01:00",
  "controles": [{
    "url": "https://omroep.example/kort/42",
    "verwachtArtikel": "https://omroep.example/artikel/42-brug-opent",
    "http": {
      "tijdstip": "2026-12-29T12:05:00+01:00",
      "status": 200,
      "eindUrl": "https://omroep.example/artikel/42-brug-opent",
      "pagina": "artikel",
      "artikelUrl": "https://omroep.example/artikel/42-brug-opent"
    }
  }]
}
```

- `opnametijd` komt overeen met de opname. Het controletijdstip mag later liggen en maakt zichtbaar wanneer de bestemming werkelijk is gecontroleerd. De resultaten gelden voor die controles.
- `eindUrl` is de werkelijk bereikte URL na eventuele redirects. `pagina` beschrijft het waargenomen type op die bestemming. Gebruik `artikel`, `foutpagina`, `homepage`, `zoekpagina`, `blokkade` of `onbekend`. Registreer `artikel` bij een herkenbare artikelpagina met eigen artikelmetadata. Registreer een foutpagina ook bij HTTP 200.
- `artikelUrl` is de canonieke artikelidentiteit uit de waargenomen pagina, bijvoorbeeld de canonieke URL uit artikelmetadata. Bij een alias of verhuisde URL kan `verwachtArtikel` de bekende canonieke URL uit onafhankelijk bewaard bronmateriaal vastleggen. Gebruik voor die verwachting bijvoorbeeld oorspronkelijke uitgeversmetadata. De bereikte pagina kan alleen de waarneming leveren. Bij ontbrekende `verwachtArtikel` geldt de bron-URL als verwachting. De meting verwacht dat de eindbestemming en de artikelidentiteit beide overeenkomen. Vergelijking behoudt pad, query en fragment en staat een upgrade van HTTP naar HTTPS voor dezelfde URL toe. Een afwijkende identiteit zonder onafhankelijke verwachting blijft onbekend.
- Registreer bij problemen `status: null` als de HTTP-status ontbreekt en eventueel `probleem: "timeout"`, `"blokkade"` of `"netwerkfout"`. Een toegestane automatische browsercontrole komt in `lezerscontrole` met dezelfde velden en `toegestaan: true`. Die controle krijgt voorrang en moet minstens zo recent zijn als de HTTP-controle. Een 403, timeout of blokkade zonder doorslaggevend leesbewijs blijft onbekend.
- #1604 kan deze metadata hergebruiken met `opnametijd`, `url`, controletijd, eindbestemming en artikelidentiteit als koppeling. Volledigheid van tekst vraagt eigen bewijs. Een beperkte artikelweergave kan de bestemming al aantonen als de artikelidentiteit herkenbaar is.

## Telling

`urls` bevat per opname één automatische uitslag per bron-URL. Elke kaart onder `kaarten` verwijst naar haar URL’s en krijgt `werkend` zodra minstens één bron werkt, ook als een eerdere bron kapot is. Zonder werkende bron blijft de kaart bij minstens één onbesliste link `onbekend`, anders is de kaart `niet-werkend`. Een HTTP 404 of 410, een foutpagina of een vastgestelde verkeerde bestemming levert een defecte link op. Een succesvolle status zonder artikelbewijs blijft onbekend. Kaarten zonder bruikbare link tellen mee als niet-werkend.

`perUitgever` telt per opname unieke kaart–uitgever–URL-combinaties. Een gedeelde URL krijgt één oordeel en telt bij elke kaart die ernaar verwijst. Ontbrekende of onbruikbare links tellen per kaart en uitgever als `ontbrekend`. Bij gebrek aan bron- of uitgevernaam staan ze onder ‘Onbekende uitgever’. `alleenLink` toont dezelfde kaarttelling voor de expliciet gemarkeerde kaarten en voor historische kaarten met ‘Lees bij ’ en een lege samenvatting.

De ondergrens is het aandeel kaarten met aantoonbaar werkende links. De bovengrens telt ook kaarten met een onbekende uitkomst mee. Het doel slaagt alleen bij een ondergrens van 100% en een aanwezige, niet-lege kaartnoemer voor elke opname. De reekstelling telt kaartwaarnemingen, dus dezelfde kaart kan op meerdere tijdstippen meetellen.

## Uitgevoerde meting

| Opname (Amsterdam) | Kaarten | Alleen-linkkaarten | URL’s | Werkende kaarten | Onbekende kaarten | Niet-werkende kaarten |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 december 2026, 09.23 | 182 | 0 | 204 | 0 | 182 | 0 |
| 25 december 2026, 11.15 (generatietijd) | 179 | 0 | 207 | 0 | 179 | 0 |
| 29 december 2026, 11.30 | 197 | 25 | 239 | 0 | 197 | 0 |
| 29 december 2026, 17.45 | 171 | 28 | 220 | 0 | 171 | 0 |
| 30 december 2026, 06.20 (openbare dagrespons) | 53 | 6 | 69 | 0 | 53 | 0 |
| Totaal | 782 | 59 | 939 | 0 | 782 | 0 |

De historische manifesten van #1616 en #1620 en de openbare dagrespons leverden kaart-ID’s en bronlinks. Bij deze opnamen ontbrak opgeslagen artikelbewijs. Alle 939 URL-waarnemingen bleven onbekend. Geen bronverwijzing ontbrak in deze opnamen. De ondergrens is 0%, de bovengrens 100%. Het doel van 100% aangetoonde dekking is open. [Openbare dagrespons](https://nieuwsinkort.nl/data.json)

## Bestaand invoerformaat

`node scripts/meet-bronlinks.mjs meting.json` accepteert nog steeds een object met `items` en `resultaten`. Geef per geldige HTTP(S)-link zonder inloggegevens, in kaart- en bronvolgorde, precies één uitslag. Gebruik `werkend`, `niet-werkend` of `onbekend`. Ongeldige links krijgen geen uitslag.

`node scripts/meet-bronlink-reeks.mjs reeks.json` accepteert ook de bestaande array van zulke objecten met `tijdstip` in strikt oplopende volgorde. Die telling beschrijft aangeleverde uitslagen. Gebruik het manifest met controlebewijs om bestemming en artikelidentiteit te toetsen.
