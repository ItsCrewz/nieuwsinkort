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
  totaal: 5, werkend: 1, nietWerkend: 3, onbekend: 1, percentageWerkend: 20,
});
assert.deepEqual(meetBronlinks([], []), { totaal: 0, werkend: 0, nietWerkend: 0, onbekend: 0, percentageWerkend: null });
assert.throws(() => meetBronlinks(items, ["werkend"]));
assert.throws(() => meetBronlinks([{ bronnen: [{ href: "https://voorbeeld.nl/a" }] }], ["verrassing"] as never));
assert.equal(meetBronlinks([{ bronnen: [{ href: "https://voorbeeld.nl/a" }, { href: "https://voorbeeld.nl/b" }] }], ["niet-werkend", "onbekend"]).onbekend, 1);
