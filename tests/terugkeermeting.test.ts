import assert from "node:assert/strict";
import { meetTerugkerendeBezoekers } from "../src/terugkeermeting";

const venster = { van: "2025-11-01", tot: "2025-11-07" };
const bezoek = (bezoeker: string, dag: string) => ({ bezoeker, dag });

// Basis: a bezoekt twee dagen, b één dag, c drie dagen (waarvan één dubbel).
assert.deepEqual(meetTerugkerendeBezoekers({ venster, bezoeken: [
  bezoek("a", "2025-11-01"), bezoek("a", "2025-11-03"), bezoek("b", "2025-11-02"),
  bezoek("c", "2025-11-01"), bezoek("c", "2025-11-01"), bezoek("c", "2025-11-07"), bezoek("c", "2025-11-05"),
] }), { van: "2025-11-01", tot: "2025-11-07", bezoekers: 3, terugkerend: 2, aandeel: 2 / 3 });

// Meerdere bezoeken op één dag tellen niet als terugkeer.
assert.equal(meetTerugkerendeBezoekers({ venster, bezoeken: [bezoek("a", "2025-11-01"), bezoek("a", "2025-11-01")] }).terugkerend, 0);
// Randen van het venster doen mee; enkele-dagvenster werkt.
assert.equal(meetTerugkerendeBezoekers({ venster, bezoeken: [bezoek("a", "2025-11-01"), bezoek("a", "2025-11-07")] }).terugkerend, 1);
assert.equal(meetTerugkerendeBezoekers({ venster: { van: "2025-11-01", tot: "2025-11-01" }, bezoeken: [bezoek("a", "2025-11-01")] }).aandeel, 0);
// Schrikkeldag is geldig.
assert.equal(meetTerugkerendeBezoekers({ venster: { van: "2024-02-28", tot: "2024-03-01" }, bezoeken: [bezoek("a", "2024-02-29")] }).bezoekers, 1);
// Geen bezoeken: aandeel onbekend (null), geen deling door nul.
assert.deepEqual(meetTerugkerendeBezoekers({ venster, bezoeken: [] }), { van: "2025-11-01", tot: "2025-11-07", bezoekers: 0, terugkerend: 0, aandeel: null });

// Negatieve gevallen: ongeldige invoer geeft geen uitkomst.
const ongeldig: unknown[] = [
  null, [], "x", {}, { venster },
  { venster, bezoeken: "a" },
  { venster: null, bezoeken: [] },
  { venster: { van: "2025-11-07", tot: "2025-11-01" }, bezoeken: [] },
  { venster: { van: "2025-02-29", tot: "2025-03-01" }, bezoeken: [] },
  { venster: { van: "2025-11-01", tot: "2025-11-31" }, bezoeken: [] },
  { venster: { van: "2025-11-01", tot: "2026-03-01" }, bezoeken: [] },
  { venster, bezoeken: [bezoek("a", "2025-10-31")] },
  { venster, bezoeken: [bezoek("a", "2025-11-08")] },
  { venster, bezoeken: [bezoek("", "2025-11-02")] },
  { venster, bezoeken: [bezoek("a".repeat(129), "2025-11-02")] },
  { venster, bezoeken: [{ bezoeker: 1, dag: "2025-11-02" }] },
  { venster, bezoeken: [{ bezoeker: "a", dag: "2025-11-02T00:00:00Z" }] },
  { venster, bezoeken: [{ bezoeker: "a" }] },
  { venster, bezoeken: [null] },
];
for (const invoer of ongeldig) assert.throws(() => meetTerugkerendeBezoekers(invoer), `ongeldig: ${JSON.stringify(invoer)}`);
