// #564 punt 10: de UA-constanten van de Worker staan in worker/src/ua.ts; de waarden blijven letterlijk gelijk.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UA, BR_UA, BR_UA_X, IG_UA, UA_VOORAF } from "../worker/src/ua";

assert.equal(UA, "nieuwsinkort/1.0 (+https://nieuwsinkort.pages.dev)");
// Beide BR_UA-varianten blijven letterlijk zoals ze waren (gelijktrekken hoort in een apart issue): ophalen.ts "130.0" (was index.ts), x.ts "130".
assert.equal(BR_UA, "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36");
assert.equal(BR_UA_X, "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36");
assert.notEqual(BR_UA, BR_UA_X);
assert.equal(IG_UA, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
assert.equal(UA_VOORAF, "nieuwsinkort-uur/vooraf");
console.log("✓ ua: waarden letterlijk ongewijzigd");

// Geen letterlijke UA-strings meer buiten ua.ts.
for (const bestand of ["ophalen", "x", "llm", "vooraf"]) {
  const bron = readFileSync(`worker/src/${bestand}.ts`, "utf8");
  assert.ok(!/Mozilla\/5\.0|nieuwsinkort\/1\.0|nieuwsinkort-uur\/vooraf/.test(bron), `worker/src/${bestand}.ts bevat geen letterlijke UA`);
  assert.match(bron, /from "\.\/ua"/, `worker/src/${bestand}.ts importeert ./ua`);
}
console.log("✓ ua: aanroepers gebruiken ./ua");
