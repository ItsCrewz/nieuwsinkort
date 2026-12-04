import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// TODO: opnemen na de vervolgissues voor Reddit (#126) en Instagram/X (#1546).
const uitgesteldeBestanden: string[] = [
  "scripts/pipeline/feeds_detail.json",
  "scripts/pipeline/filmpjes.py",
];
assert.deepEqual(uitgesteldeBestanden, [
  "scripts/pipeline/feeds_detail.json",
  "scripts/pipeline/filmpjes.py",
]);

// Bestaande verwijzingen op main: socials en de Dumpert-proxy zijn nog actief.
// Per bestand en patroon begrensd; verwijder uitzonderingen zodra de code verdwijnt.
const uitzonderingen: Record<string, Record<string, number>> = {
  "src/videosoort.ts": { dumpert: 2 },
  "worker/src/videos.ts": { instagramEmbed: 3 },
  "worker/src/x.ts": { fxtwitter: 2, syndication: 2 },
  "functions/media/dumpert/[[path]].ts": { dumpert: 1 },
};
const patronen: Record<string, RegExp> = {
  kittygram: /kg\.meowing\.de/gi,
  fxtwitter: /api\.fxtwitter\.com/gi,
  syndication: /syndication\.twitter\.com/gi,
  twitterVideo: /video\.twimg\.com/gi,
  redlib: /(?:(?:redlib|libreddit)[a-z0-9.-]*\.[a-z]{2,}|red\.artemislena\.eu|safereddit\.com|l\.opnxng\.com)/gi,
  instagramEmbed: /instagram\.com\/(?:[^\s"'`]+\/)*embed\b/gi,
  dumpert: /\/media\/dumpert\b/gi,
};
function bestanden(map: string): string[] {
  return readdirSync(map, { withFileTypes: true }).flatMap((item) => {
    const pad = join(map, item.name);
    return item.isDirectory() ? bestanden(pad) : [pad];
  });
}
function controleer(pad: string, tekst: string) {
  for (const [naam, patroon] of Object.entries(patronen)) {
    const aantal = [...tekst.matchAll(patroon)].length;
    assert.ok(aantal <= (uitzonderingen[pad]?.[naam] ?? 0), `${pad}: ${naam} (${aantal}) overschrijdt de uitzondering`);
  }
}
for (const pad of ["public/bronnen.json", "scripts/pipeline/feeds.json", ...uitgesteldeBestanden, ...["worker/src", "functions", "src"].flatMap(bestanden)].filter((pad) => !uitgesteldeBestanden.includes(pad))) {
  controleer(pad, readFileSync(pad, "utf8"));
}
for (const voorbeeld of ["kg.meowing.de", "api.fxtwitter.com", "syndication.twitter.com", "video.twimg.com", "redlib.example.org", "libreddit.example.org", "red.artemislena.eu", "safereddit.com", "l.opnxng.com", "instagram.com/user/embed", "/media/dumpert"]) {
  assert.throws(() => controleer("nieuw-bestand", voorbeeld));
}
controleer("nieuw-bestand", "instagram.com/user/ en /media/dumpertje");
console.log("✓ bronbewaking controleert verboden patronen en bestaande uitzonderingen");
