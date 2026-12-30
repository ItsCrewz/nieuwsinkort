// Meet een opgeslagen dagrespons met optionele brontekst per artikel-URL, zonder netwerk.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const lees = (pad) => JSON.parse(readFileSync(pad, "utf8"));
const leesOpname = (manifest, pad) => {
  if (!pad) return null;
  try { return lees(resolve(dirname(manifest), pad)); } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
};
const [bestand, bewijs, ...overig] = process.argv.slice(2);
if (!bestand || overig.length) {
  console.error("Gebruik: node scripts/meet-feiten.mjs <dagrespons.json|manifest.json> [brontekst.json]");
  process.exit(1);
}
try {
  const bundel = await build({ entryPoints: ["src/feitmeting.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const invoer = lees(bestand);
  const meting = (data, tekst = {}) => module.meetOpname(data, tekst);
  const uitvoer = Array.isArray(invoer) ? { methode: "aangeleverde beoordelingen", ...module.meetFeiten(invoer) } : Array.isArray(invoer.opnamen)
    ? invoer.opnamen.map((o) => {
      const dag = leesOpname(bestand, o.respons);
      const resultaat = dag ? meting(dag, leesOpname(bestand, o.brontekst) || {}) : { methode: "automatisch", doel: "onbekend", reden: "geen dagrespons" };
      return { naam: o.naam, tijd: o.tijd, ...resultaat };
    })
    : meting(invoer, bewijs ? lees(bewijs) : {});
  console.log(JSON.stringify(uitvoer, null, 2));
} catch {
  console.error("Meting mislukt: controleer de dagrespons, het manifest en de opgeslagen brontekst.");
  process.exitCode = 1;
}
