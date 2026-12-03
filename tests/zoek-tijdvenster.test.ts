import assert from "node:assert/strict";
import { filterZoekTijd, valideerZoekTijd } from "../src/zoek-tijdvenster";
import type { Item } from "../src/types";

const nu = Date.parse("2026-12-03T12:00:00Z");
const items = ["09:59", "10:00", "11:00", "11:01", ""].map((tijd) => ({ cat: "nl", kop: tijd, tijd: "", ...(tijd ? { t: Date.parse(`2026-12-03T${tijd}:00Z`) } : {}) } as Item));
const begin = "2026-12-03T10:00:00Z", einde = "2026-12-03T11:00:00Z";
assert.equal(filterZoekTijd(items, "", "", nu, nu), items);
assert.deepEqual(filterZoekTijd(items, begin, einde, nu, nu).map((i) => i.kop), ["10:00", "11:00"]);
assert.deepEqual(filterZoekTijd(items, "2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", nu, nu), []);
assert.ok(valideerZoekTijd("ongeldig", einde));
assert.ok(valideerZoekTijd(einde, begin));
assert.equal(filterZoekTijd(items, einde, begin, nu, nu), items);
