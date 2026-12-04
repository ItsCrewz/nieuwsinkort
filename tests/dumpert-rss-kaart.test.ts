import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { parseDumpert, DUMPERT_URL } from "../worker/src/videos";
import { playerFor } from "../src/videosoort";

const rss = readFileSync("tests/fixtures/dumpert-rss.xml", "utf8");
const items = parseDumpert(rss, () => "10:10");
assert.match(DUMPERT_URL, /\/rss$/);
assert.equal(items.length, 2);
assert.equal(items[0].titel, "Een titel");
assert.equal(items[0].thumb, "https://img.dumpert.nl/test.jpg");
assert.equal(items[1].thumb, "");
assert.equal(playerFor(items[0]), null);
assert.throws(() => parseDumpert("<html>geen feed</html>", () => ""));

assert.equal(playerFor({ ...items[0], embed: "https://media.dumpert.nl/video.mp4" }), null);
assert.equal(playerFor({ ...items[0], embed: "https://www.youtube.com/watch?v=abcdefghijk" })?.kind, "youtube");
