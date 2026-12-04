import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function bestanden(map: string): string[] {
  return readdirSync(map, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? bestanden(join(map, e.name)) : [join(map, e.name)]);
}
for (const bestand of bestanden("scripts").filter((p) => !p.includes("__pycache__"))) {
  assert.doesNotMatch(readFileSync(bestand, "utf8"), /kittygram|kg\.meowing\.de|fxtwitter|syndication/i, bestand);
}
const python = String.raw`
import sys
sys.path.insert(0, 'scripts/pipeline')
import filmpjes as f
for host in ('instagram.com', 'www.instagram.com', 'x.com', 'mobile.twitter.com'):
    for pad in ('/reel/123', '/p/123', '/account/status/123'):
        for veld in ('href', 'embed'):
            assert not f.toegelaten_filmpje({veld: 'https://' + host + pad})
for host in ('youtube.com', 'nos.nl', 'rtl.nl', 'instagram.com.example.nl', 'example-x.com'):
    assert f.toegelaten_filmpje({'href': 'https://' + host + '/video'})
assert f.soort_van({'href': 'https://youtube.com/shorts/abc'}) == 'short'
assert f.soort_van({'href': 'https://youtube.com/watch?v=abc'}) == 'journaal'
`;
const resultaat = spawnSync("python3", ["-c", python], { encoding: "utf8" });
assert.equal(resultaat.status, 0, resultaat.stderr);
