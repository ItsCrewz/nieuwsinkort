import assert from "node:assert/strict";
import { meetBeschikbaarheid } from "../src/beschikbaarheidsmeting";

assert.deepEqual(meetBeschikbaarheid([
  { tijd: 1, https: 200, http: 301 },
  { tijd: 2, https: 503, http: 302 },
  { tijd: 3, https: null, http: null },
]), { totaal: 3, httpsBereikbaar: 1, httpsOnbereikbaar: 1, httpsOnbekend: 1, http301: 1, httpAnders: 1, httpOnbekend: 1, percentage: 50 });
assert.equal(meetBeschikbaarheid([]).percentage, null);
assert.equal(meetBeschikbaarheid([{ tijd: 1, https: null, http: 301 }]).percentage, null);
for (const invoer of [null, [{}], [{ tijd: NaN, https: 200, http: 301 }], [{ tijd: 1, https: 99, http: 301 }], [{ tijd: 1, https: 200, http: 301.5 }], [{ tijd: 1, https: 200, http: 301 }, { tijd: 1, https: 200, http: 301 }]]) assert.throws(() => meetBeschikbaarheid(invoer));
