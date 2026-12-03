import assert from "node:assert/strict";
import { meetRedirects } from "../src/redirectmeting";

const basis = "http://voorbeeld.test/nieuws?a=1";
assert.deepEqual(meetRedirects(basis, [
  { status: 301, locatie: "https://voorbeeld.test/nieuws?a=1" },
  { status: 301, locatie: "https://ander.test/nieuws?a=1" },
  { status: 301, locatie: null },
  { status: null, locatie: null },
  { status: 302, locatie: "https://voorbeeld.test/nieuws?a=1" },
]), { totaal: 5, juist: 1, onjuist: 2, onbekend: 2 });
assert.deepEqual(meetRedirects(basis, []), { totaal: 0, juist: 0, onjuist: 0, onbekend: 0 });
assert.equal(meetRedirects(basis, [{ status: 301, locatie: "/nieuws?a=1" }]).onjuist, 1);
for (const [url, rijen] of [["https://voorbeeld.test/", []], ["geen-url", []], [basis, null], [basis, [{}]], [basis, [{ status: 301, locatie: "geen url" }]], [basis, [{ status: 99, locatie: null }]], [basis, [{ status: null, locatie: 4 }]]]) assert.throws(() => meetRedirects(url, rijen));
