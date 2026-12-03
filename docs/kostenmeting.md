# Verbruik per 1.000 berichten

Bewaar een respons met `meta.budgetDag` en `meta.dag` en tel afzonderlijk het aantal berichten dat in dezelfde UTC-periode tot en met het meetmoment is verwerkt. Voer uit: `node scripts/meet-kosten.mjs <respons.json> <aantal-berichten>`. Bewaar ook de telmethode, opname en het meetmoment. De tool deelt de dagtellers voor neuronen en aanroepen door dit aantal en vermenigvuldigt met 1.000; `geschat` is het aantal geschatte aanroepen. Ontbrekende of ongeldige tellers en nul berichten leveren geen uitkomst.

Dit is een verbruiksindicator, geen geldbedrag of volledige kostenmeting. De teller gebruikt een UTC-dag, kan schattingen bevatten en omvat niet alle aanbieders of videoverbruik; zie [AI-budget](ai-budget.md). Een feedmomentopname is geen betrouwbare telling van alle verwerkte berichten in dezelfde periode. Zonder passende onafhankelijke telling is de indicator onbekend. Er is nog geen echte meting uitgevoerd.
