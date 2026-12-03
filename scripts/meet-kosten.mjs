// Meet een opgeslagen respons en een afzonderlijk geteld aantal, zonder netwerk of klok.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const [bestand, aantal, ...overig] = process.argv.slice(2);
if (!bestand || !aantal || overig.length || !/^[1-9]\d*$/.test(aantal)) {
  console.error("Gebruik: node scripts/meet-kosten.mjs <respons.json> <aantal-berichten>");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/kostenmeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  console.log(JSON.stringify(module.meetKosten(JSON.parse(readFileSync(bestand, "utf8")), Number(aantal)), null, 2));
} catch {
  console.error("Meting mislukt: controleer respons en aantal berichten.");
  process.exitCode = 1;
}
