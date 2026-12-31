// #1669: de sitenaam is overal "Nieuws in Kort". Domein, user-agent en opslagsleutels vallen erbuiten.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";

const bestanden = (pad: string): string[] => statSync(pad).isDirectory()
  ? readdirSync(pad).filter((n) => n !== "node_modules").flatMap((n) => bestanden(`${pad}/${n}`))
  : /\.(tsx?|mjs|html|webmanifest)$/.test(pad) ? [pad] : [];

for (const pad of ["index.html", "public", "src", "functions", "worker/src", "scripts/noscript-html.mjs"].flatMap(bestanden)) {
  assert.doesNotMatch(readFileSync(pad, "utf8"), /Nieuws in het kort(?!'\|)|Nieuws in kort|Nieuwsinkort|Nieuws kort/, pad);
}
const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
assert.equal(manifest.name, "Nieuws in Kort");
assert.equal(manifest.short_name, "Nieuws in Kort");
