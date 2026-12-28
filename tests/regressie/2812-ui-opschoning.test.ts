import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #2812: Ochtendbriefing-knop, ⌘K-hint bij Zoek en de Minuut-stepperbanner zijn weg (ook als CSS-pseudo-element).
const lees = (p: string) => readFileSync(`src/${p}`, "utf8");
const bron = ["index.css", "uitgesteld.css", "app-topbar.tsx", "redactie.tsx", "zoekbalk.tsx"].map(lees).join("\n");
assert.doesNotMatch(bron, /briefing-knop|Ochtendbriefing|Middagbriefing|Avondbriefing|Dagbriefing|nk-briefing/, "briefingknop");
assert.doesNotMatch(bron, /⌘\s*K|Ctrl\s*\+\s*K|<kbd/i, "⌘K-hint");
assert.doesNotMatch(bron, /content:\s*"Zoek\s+[^"]/, "zoek-pseudo-element met hint");
assert.doesNotMatch(bron, /Minuut|\.minuut|id="ochtendbriefing"|Lees het bericht|Volgende <Icon/, "Minuut-banner");
console.log("✓ #2812: briefingknop, ⌘K-hint en Minuut-banner zijn verdwenen");
