// Puzzelpagina's (NRC /puzzels/) zijn geen nieuws en tellen als ruis in de hoofdfeed (#1469).
import assert from "node:assert/strict";
import { isPuzzelLink } from "../worker/src/puzzel";

// positief: dagpuzzels van NRC, ook met subdomein, hoofdletters en zonder slot-slash
assert.equal(isPuzzelLink("https://www.nrc.nl/puzzels/briljant/2026/12/04/"), true);
assert.equal(isPuzzelLink("https://nrc.nl/puzzels/vorto"), true);
assert.equal(isPuzzelLink("https://WWW.NRC.NL/Puzzels/Cinco/2026/12/04/"), true);
assert.equal(isPuzzelLink("https://www.nrc.nl/puzzels/"), true);

// negatief: nieuws op dezelfde site, lookalike-hosts, andere sites en ongeldige invoer
assert.equal(isPuzzelLink("https://www.nrc.nl/nieuws/2026/12/04/puzzels-in-de-krant-a1"), false);
assert.equal(isPuzzelLink("https://www.nrc.nl/puzzelsite/nieuws/"), false);
assert.equal(isPuzzelLink("https://www.nrc.nl/nieuws/puzzels/"), false);
assert.equal(isPuzzelLink("https://nrc.nl.evil.example/puzzels/briljant/"), false);
assert.equal(isPuzzelLink("https://evilnrc.nl/puzzels/briljant/"), false);
assert.equal(isPuzzelLink("https://www.nu.nl/puzzels/sudoku/"), false);
assert.equal(isPuzzelLink("https://www.nrc.nl/?x=/puzzels/"), false);
assert.equal(isPuzzelLink(""), false);
assert.equal(isPuzzelLink("geen url"), false);
assert.equal(isPuzzelLink(undefined as unknown as string), false);
