// Tel opgeslagen beoordelingen of controleer alle selectie-ID's automatisch, zonder netwerk.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const args = process.argv.slice(2);
const automatisch = args[0] === "--automatisch";
const [bestand, ...overig] = automatisch ? args.slice(1) : args;
if (!bestand || overig.length) {
  console.error("Gebruik: node scripts/meet-handmatige-ruis.mjs <beoordelingen.json> of --automatisch <respons.json>");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/handmatige-ruismeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const data = JSON.parse(readFileSync(bestand, "utf8"));
  const meting = automatisch ? module.meetAutomatischeSelectieruis(data) : module.meetHandmatigeRuis(data);
  console.log(JSON.stringify(meting, null, 2));
} catch {
  console.error("Meting mislukt: controleer het invoerbestand.");
  process.exitCode = 1;
}
