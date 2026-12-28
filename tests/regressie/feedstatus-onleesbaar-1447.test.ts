import assert from "node:assert/strict";
import { herstelFeed, leesFeed, type FeedStatus } from "../../src/feedstatus";
import { videoSlug } from "../../src/slug";
import type { Video } from "../../src/types";

const video = { titel: "Terugkeer", href: "https://voorbeeld.nl/terugkeer", bron: "test" } as Video;
const geschiedenis: FeedStatus = { cat: "filmpjes", slug: videoSlug(video), soort: "short", positie: 42, speelt: true, lijst: [video] };
const sessie = { ...geschiedenis, positie: 17 };
const stelIn = (getItem: () => string | null, feed: unknown) => Object.assign(globalThis, { sessionStorage: { getItem }, history: { state: { feed } } });
for (const getItem of [() => "{", () => { throw new Error("geblokkeerd"); }]) {
  stelIn(getItem, geschiedenis);
  assert.deepEqual(leesFeed(), geschiedenis);
  assert.deepEqual(herstelFeed(leesFeed(), "filmpjes", geschiedenis.slug, null), { lijst: [video], slug: geschiedenis.slug });
}
stelIn(() => JSON.stringify(sessie), geschiedenis);
assert.deepEqual(leesFeed(), sessie);
for (const ongeldig of [{ ...geschiedenis, lijst: [null] }, { ...geschiedenis, positie: "42" }, { ...geschiedenis, speelt: null }, { ...geschiedenis, soort: "anders" }]) {
  stelIn(() => "{", ongeldig);
  assert.equal(leesFeed(), null);
  assert.deepEqual(herstelFeed(leesFeed(), "filmpjes", geschiedenis.slug, null), { lijst: [], slug: geschiedenis.slug });
  stelIn(() => JSON.stringify(ongeldig), geschiedenis);
  assert.deepEqual(leesFeed(), geschiedenis);
}
stelIn(() => "{", null);
assert.equal(leesFeed(), null);
assert.deepEqual(herstelFeed(leesFeed(), "filmpjes", geschiedenis.slug, null), { lijst: [], slug: geschiedenis.slug });
