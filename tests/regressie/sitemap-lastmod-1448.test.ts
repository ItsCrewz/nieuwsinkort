import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { nieuwsSitemap } from "../../functions/sitemap-nieuws.xml";

const nu = Date.parse("2026-11-04T12:00:00Z"), t = Date.parse("2026-11-04T09:30:00Z");
const basis = { kop: "Rook & vuur", t, bronnen: [{ href: "https://nos.nl/a" }] };
const xml = nieuwsSitemap([
  { ...basis, gewijzigd: "2026-11-04T10:00:00Z" },
  { ...basis, kop: "Zonder wijziging", bronnen: [{ href: "https://nos.nl/b" }] },
  ...["ongeldig", "2026-11-04T09:29:59Z", "2026-11-04T12:20:01Z", "2026-11-04T09:30:00Z", "2026-11-04T12:00:00Z", null].map((gewijzigd, i) => ({ ...basis, gewijzigd, bronnen: [{ href: `https://nos.nl/${i}` }] })),
  { ...basis, ruw: true, bronnen: [{ href: "https://nos.nl/ruw" }] },
], "2026-11-04", nu);
const parsed = spawnSync("python3", ["-c", `
import json, sys, xml.etree.ElementTree as ET
root = ET.fromstring(sys.argv[1])
n = {'s':'http://www.sitemaps.org/schemas/sitemap/0.9','n':'http://www.google.com/schemas/sitemap-news/0.9'}
print(json.dumps([[u.findtext('s:loc', namespaces=n), u.findtext('s:lastmod', namespaces=n), u.findtext('n:news/n:publication_date', namespaces=n), u.findtext('n:news/n:title', namespaces=n)] for u in root.findall('s:url', n)]))
`, xml], { encoding: "utf8" });
assert.equal(parsed.status, 0, parsed.stderr);
const items = JSON.parse(parsed.stdout);
assert.equal(items.length, 8);
assert.equal(items[0][1], null, "ook een plausibele waarde heeft geen bewezen herkomst");
assert.ok(items[0][0].includes("/bericht/2026-11-04/"));
assert.equal(items[0][2], "2026-11-04T09:30:00.000Z");
assert.equal(items[0][3], "Rook & vuur");
for (const item of items.slice(1)) assert.equal(item[1], null);
