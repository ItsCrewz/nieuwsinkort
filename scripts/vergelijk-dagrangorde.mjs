// Offline vergelijking van tijdvolgorde, huidige hoofdselectie en vaste dagrangorde (#1624). Zonder netwerk.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const args = process.argv.slice(2);
const tijd = args.find((a) => a.startsWith("--tijd="))?.slice(7);
const groepenPad = args.find((a) => a.startsWith("--groepen="))?.slice(10);
const bestanden = args.filter((a) => !a.startsWith("--"));
if (bestanden.length !== 1 || (tijd !== undefined && !Number.isFinite(Date.parse(tijd)))) {
  console.error("Gebruik: node scripts/vergelijk-dagrangorde.mjs <respons.json> [--tijd=<ISO-meettijd>] [--groepen=<dedup1608.json>]");
  process.exit(1);
}
function groepenUit(dedup, data) {
  const dag = typeof data.gegenereerd === "string" ? data.gegenereerd.slice(0, 10) : "";
  const opnamen = dedup?.opnamen && typeof dedup.opnamen === "object" ? dedup.opnamen : {};
  const naam = Object.keys(opnamen).find((n) => n.startsWith(dag)) ?? Object.keys(opnamen)[0];
  return naam && Array.isArray(opnamen[naam]?.groepen) ? opnamen[naam].groepen : [];
}
try {
  const data = JSON.parse(readFileSync(bestanden[0], "utf8"));
  if (!Array.isArray(data?.items)) throw new Error("geen items");
  const nu = tijd ? Date.parse(tijd) : Date.parse(data.gegenereerd);
  if (!Number.isFinite(nu)) throw new Error("geen meettijd");
  const groepen = groepenPad ? groepenUit(JSON.parse(readFileSync(groepenPad, "utf8")), data) : [];
  const bundel = await build({ entryPoints: ["src/dagrangorde.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  console.log(JSON.stringify({ meettijdstip: new Date(nu).toISOString(), ...module.vergelijkDagrangorde(data.items, nu, groepen) }, null, 2));
} catch {
  console.error("Vergelijking mislukt: controleer responsbestand, meettijd en groepenbestand.");
  process.exitCode = 1;
}
