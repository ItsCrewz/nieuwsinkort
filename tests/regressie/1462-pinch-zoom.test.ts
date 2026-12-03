import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const viewport = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i)?.[1] ?? "";
assert.ok(viewport, "viewport-meta ontbreekt");
assert.doesNotMatch(viewport, /user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0*)?(?:\s*[,;]|\s*$)/i);
const css = readFileSync("src/index.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
for (const selector of [".bl-track", ".topbar", ".tabs", ".feed"]) {
  const regels = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((regel) => regel[1].trim().split(",").map((s) => s.trim()).includes(selector));
  const waarden = regels.flatMap((regel) => [...regel[2].matchAll(/(?:^|;)\s*touch-action\s*:\s*([^;]+)/g)].map((match) => match[1]));
  assert.ok(waarden.length, `${selector} mist touch-action`);
  for (const waarde of waarden) {
    assert.match(waarde, /\bpinch-zoom\b/, `${selector} moet pinch-zoom toelaten`);
    assert.match(waarde, /\bpan-y\b/, `${selector} moet verticaal scrollen toelaten`);
    if (selector === ".bl-track") assert.match(waarde, /\bpan-x\b/, "foto's moeten horizontaal bladeren toelaten");
  }
}
console.log("✓ #1462: viewport, foto's en navigatie laten pinch-zoom toe");
