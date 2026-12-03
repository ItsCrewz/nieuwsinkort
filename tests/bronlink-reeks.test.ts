import assert from "node:assert/strict";
import { meetBronlinkReeks } from "../scripts/bronlink-reeks.mjs";

const items = [{ bronnen: [{ href: "https://voorbeeld.nl/a" }] }, { bronnen: [] }];
const reeks = [
  { tijdstip: "2026-12-03T08:00:00Z", items, resultaten: ["werkend"] },
  { tijdstip: "2026-12-03T09:00:00Z", items, resultaten: ["onbekend"] },
];
assert.deepEqual(meetBronlinkReeks(reeks), {
  metingen: 2, totaalBerichten: 4, werkend: 1, nietWerkend: 2, onbekend: 1, percentageWerkend: 25, grenzen: { onder: 25, boven: 50 },
});
assert.throws(() => meetBronlinkReeks([]));
assert.throws(() => meetBronlinkReeks([reeks[0], reeks[0]]));
assert.throws(() => meetBronlinkReeks([...reeks].reverse()));
assert.throws(() => meetBronlinkReeks([{ ...reeks[0], tijdstip: "2026-12-03" }]));
assert.throws(() => meetBronlinkReeks([{ ...reeks[0], resultaten: [] }]));
assert.throws(() => meetBronlinkReeks([{ ...reeks[0], items: [] , resultaten: [] }]));
assert.deepEqual(meetBronlinkReeks([reeks[1]]).grenzen, { onder: 0, boven: 50 });
assert.deepEqual(meetBronlinkReeks([{ ...reeks[0], resultaten: ["niet-werkend"] }]).grenzen, { onder: 0, boven: 0 });
