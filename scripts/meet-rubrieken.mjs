// Meet een opgeslagen set beoordelingen of speel de controles van #1620 na.
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { vergelijkHistorie } from "./rubriekhistorie.mjs";

const [bestand, ...overig] = process.argv.slice(2);
const historie = bestand === "--historie";
if (!bestand || (overig.length && !(historie && overig.length === 1 && overig[0] === "--herbouw"))) {
  console.error("Gebruik: node scripts/meet-rubrieken.mjs <beoordelingen.json> of --historie [--herbouw]");
  process.exit(1);
}
try {
  const bundel = await build({
    entryPoints: [historie ? "src/rubriekdagmeting.ts" : "src/rubriekmeting.ts"],
    bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
  });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const meting = historie ? await vergelijkHistorie(module.groepeerWissels, overig.length > 0) :
    module.meetRubrieken(JSON.parse(readFileSync(bestand, "utf8")));
  console.log(JSON.stringify(meting, null, 2));
} catch (e) {
  console.error(historie ? `Historische meting mislukt: ${e.message}` : "Meting mislukt: controleer het beoordelingenbestand.");
  process.exitCode = 1;
}
