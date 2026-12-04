import assert from "node:assert/strict";
import { dedupVideos } from "../../src/dedup";

// Terugkerende rubriek op twee verschillende videohosts; geen gedeelde identiteit of beschrijving.
const a = { titel: "Het laatste nieuws van vandaag", bron: "Een", href: "https://video-a.example/1", tijd: "08:00" };
const b = { titel: "Het laatste nieuws van vandaag", bron: "Twee", href: "https://video-b.example/2", tijd: "16:00" };
const c = { ...b, titel: "Het laatste nieuws van vandaag in beeld" };
assert.equal(dedupVideos([a, b]).list.length, 2);
assert.equal(dedupVideos([a, c]).list.length, 2);
assert.equal(dedupVideos([a], [b]).list.length, 1);
assert.equal(dedupVideos([a], [c]).list.length, 1);
const zelfde = { ...b, href: a.href };
assert.equal(dedupVideos([a, zelfde]).list.length, 1);
assert.equal(dedupVideos([a], [zelfde]).list.length, 0);
