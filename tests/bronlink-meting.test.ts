import assert from "node:assert/strict";
import { meetBronlinks } from "../scripts/bronlink-meting.mjs";

const items = [
  { bronnen: [{ href: "https://voorbeeld.nl/a" }, { href: "https://voorbeeld.nl/b" }] },
  { bronnen: [{ href: "https://voorbeeld.nl/c" }] },
  { bronnen: [] },
  { bronnen: [{ href: "geen-link" }] },
  { bronnen: [{ href: "https://voorbeeld.nl/d" }] },
];
assert.deepEqual(meetBronlinks(items, ["werkend", "onbekend", "niet-werkend", "onbekend"]), {
  totaal: 5, werkend: 1, nietWerkend: 3, onbekend: 1, percentageWerkend: 20, grenzen: { onder: 20, boven: 40 },
});
assert.deepEqual(meetBronlinks([], []), { totaal: 0, werkend: 0, nietWerkend: 0, onbekend: 0, percentageWerkend: null, grenzen: null });
assert.throws(() => meetBronlinks(items, ["werkend"]));
assert.throws(() => meetBronlinks([{ bronnen: [{ href: "https://voorbeeld.nl/a" }] }], ["verrassing"] as never));
assert.equal(meetBronlinks([{ bronnen: [{ href: "https://voorbeeld.nl/a" }, { href: "https://voorbeeld.nl/b" }] }], ["niet-werkend", "onbekend"]).onbekend, 1);
// Onbekende uitslagen verschuiven alleen de bovengrens; een werkende link wint van een onbekende.
const twee = [{ bronnen: [{ href: "https://voorbeeld.nl/a" }, { href: "https://voorbeeld.nl/b" }] }, { bronnen: [{ href: "https://voorbeeld.nl/c" }] }];
assert.deepEqual(meetBronlinks(twee, ["werkend", "onbekend", "onbekend"]).grenzen, { onder: 50, boven: 100 });
assert.deepEqual(meetBronlinks(twee, ["niet-werkend", "niet-werkend", "niet-werkend"]).grenzen, { onder: 0, boven: 0 });
assert.deepEqual(meetBronlinks(twee, ["werkend", "werkend", "werkend"]).grenzen, { onder: 100, boven: 100 });
assert.deepEqual(meetBronlinks(twee, ["onbekend", "onbekend", "onbekend"]).grenzen, { onder: 0, boven: 100 });
assert.throws(() => meetBronlinks(twee, ["werkend", "onbekend", "kapot"] as never));
