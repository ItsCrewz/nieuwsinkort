import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Controleer de onderling uitsluitende renderpaden voor laden, detail, nieuws en video.
const bron = readFileSync("src/App.tsx", "utf8");
const beginLaden = bron.indexOf("  if (!data || !raw)");
const laden = bron.slice(beginLaden, bron.indexOf("  if (selectedItem)", beginLaden));
const detailBron = readFileSync("src/detail.tsx", "utf8");
const detail = detailBron.slice(detailBron.indexOf("function DetailView"));
const naNieuws = bron.indexOf("  if (!isVideo) {", bron.indexOf("export default function App"));
const naVideo = bron.indexOf("  return (\n    <Frame top={top} feed>", naNieuws + 1);
const nieuws = bron.slice(naNieuws, naVideo);
const video = bron.slice(naVideo);
for (const [view, pad] of [["laden", laden], ["artikel", detail], ["home en rubrieken", nieuws], ["filmpjes", video]]) {
  assert.equal((pad.match(/<h1\b/g) ?? []).length, 1, `${view} heeft één h1`);
}
