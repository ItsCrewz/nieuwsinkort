import { readFileSync } from "node:fs";
import { build } from "esbuild";

const [bestand, ...overig] = process.argv.slice(2);
if (!bestand || overig.length) {
  console.error("Gebruik: node scripts/meet-mobiele-prestaties.mjs <meting.json>");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/prestatiemeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  console.log(JSON.stringify(module.beoordeelMobielePrestaties(JSON.parse(readFileSync(bestand, "utf8"))), null, 2));
} catch {
  console.error("Meting mislukt: controleer het metingenbestand.");
  process.exitCode = 1;
}
