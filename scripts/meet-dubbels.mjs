// Telt herkenbare dubbele gebeurtenissen in een opgeslagen datarespons op een expliciet tijdstip, zonder netwerk of systeemklok.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const [bestand, tijd, ...overig] = process.argv.slice(2);
if (!bestand || !tijd || overig.length || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(tijd) || !Number.isFinite(Date.parse(tijd))) {
  console.error("Gebruik: node scripts/meet-dubbels.mjs <respons.json> <meettijdstip met tijdzone>");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/dubbelmeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  console.log(JSON.stringify({ meettijdstip: tijd, ...module.meetDubbelsBestand(JSON.parse(readFileSync(bestand, "utf8")), Date.parse(tijd)) }, null, 2));
} catch {
  console.error("Meting mislukt: controleer responsbestand en meettijdstip.");
  process.exitCode = 1;
}
