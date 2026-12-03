import assert from "node:assert/strict";
import { soortVan as frontend } from "../src/videosoort";
import { soortVan as worker } from "../worker/src/videos";
import { artikelSlug } from "../src/slug";
import { ams } from "../src/tijd";
import { RATES, SAMENVATTING_MODELLEN, MAIN, SMALL } from "../src/ai-modellen";
import { UA, BR_UA, X_BR_UA, IG_UA } from "../worker/src/ua";
import type { Video } from "../src/types";

const fixtures = [
  [{}, "short"], [{ titel: "NOS Journaal", soort: "short" }, "short"],
  [{ titel: "Nieuwsuitzending" }, "journaal"], [{ titel: "uitzendingen" }, "short"],
  [{ href: "https://youtube.com/shorts/abc" }, "short"],
  [{ embed: "https://youtube-nocookie.com/embed/abc" }, "journaal"],
  [{ href: "https://youtube.com/watch?v=abc", bron: "Dumpert" }, "short"],
  [{ soort: "anders", titel: "bulletin" }, "journaal"],
] as const;
for (const [v, verwacht] of fixtures) {
  assert.equal(frontend(v as Video), verwacht);
  assert.equal(worker(v), verwacht);
}
assert.equal(artikelSlug("Één café, ÀÉÎ!"), "een-cafe-aei");
assert.equal(artikelSlug("???"), "");
assert.equal(artikelSlug("a".repeat(100)).length, 80);
for (const [tijd, iso, h] of [["2025-03-30T00:59:00Z", "2025-03-30", 1], ["2025-03-30T01:00:00Z", "2025-03-30", 3], ["2025-12-31T23:00:00Z", "2026-01-01", 0]] as const) {
  assert.equal(ams(Date.parse(tijd)).iso, iso); assert.equal(ams(Date.parse(tijd)).h, h);
}
assert.deepEqual(RATES[MAIN], [9091, 27273]);
assert.deepEqual(RATES[SMALL], [2457, 18252]);
assert.deepEqual(SAMENVATTING_MODELLEN.map((m) => RATES[m]), [[9091, 27273], [2457, 18252], [4625, 30475]]);
assert.equal(SAMENVATTING_MODELLEN.includes("onbekend"), false);
assert.ok(UA.startsWith("nieuwsinkort/1.0"));
assert.ok(IG_UA.includes("iPhone"));
assert.ok(BR_UA.includes("Chrome/130.0"));
assert.ok(X_BR_UA.includes("Chrome/130 Safari"));
assert.notEqual(BR_UA, X_BR_UA);
