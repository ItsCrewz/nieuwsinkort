- LLM-fallbackketen vastgelegd en geborgd met tests; foutcodes LLM_TIMEOUT, LLM_HTTP_5XX, LLM_RATE_LIMIT, LLM_PARSE, LLM_BUDGET en LLM_OVERIG worden samen met bron, model en duur gelogd (#874).
- Budgettrap en modelkeuze (hoofdmodel → klein model) zijn pure, geteste functies; een leeg Cloudflare-antwoord geeft één LLM_PARSE-regel en bij ≥100% van het neuronbudget volgt één LLM_BUDGET-regel per run (#874).

- Probeer bij een fout of onbruikbare JSON eerst het kleine model binnen het resterende AI-budget.
