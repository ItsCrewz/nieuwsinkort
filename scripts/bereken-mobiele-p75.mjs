import { readFileSync } from "node:fs";
import { build } from "esbuild";

const [bestand, ...overig] = process.argv.slice(2);
if (!bestand || overig.length) {
  console.error("Gebruik: node scripts/bereken-mobiele-p75.mjs <waarnemingen.json>");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/prestatiemeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const p75 = module.berekenMobieleP75(JSON.parse(readFileSync(bestand, "utf8")));
  console.log(JSON.stringify({ p75, oordeel: module.beoordeelMobielePrestaties(p75) }, null, 2));
} catch {
  console.error("Berekening mislukt: controleer het waarnemingenbestand.");
  process.exitCode = 1;
}
