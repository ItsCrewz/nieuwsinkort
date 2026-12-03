import assert from "node:assert/strict";
import { bronVolgnummers } from "../src/bronnaam";

const b = (site: string) => ({ site, href: "https://example.com/" + site });
assert.deepEqual(bronVolgnummers([]), []);
assert.deepEqual(bronVolgnummers([b("NOS")]), [null]);
assert.deepEqual(bronVolgnummers([b("NOS"), b("RTL")]), [null, null]);
assert.deepEqual(bronVolgnummers([b("NOS"), b("RTL"), b("NOS")]), ["1 van 2", null, "2 van 2"]);
assert.deepEqual(bronVolgnummers([b("NOS"), b(" nos"), b("NOS")]), ["1 van 3", "2 van 3", "3 van 3"]);
assert.deepEqual(bronVolgnummers([b(""), b("  ")]), [null, null]);
assert.deepEqual(bronVolgnummers([b("A"), b("A"), b("B"), b("B")]), ["1 van 2", "2 van 2", "1 van 2", "2 van 2"]);
console.log("Bronnaam: volgnummers geslaagd");
