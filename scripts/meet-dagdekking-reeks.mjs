// Meet opgeslagen responsen met expliciete tijdstippen, zonder netwerk of systeemklok.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

try {
  if (process.argv.length !== 3) throw new Error();
  const manifest = process.argv[2];
  const lijst = JSON.parse(readFileSync(manifest, "utf8"));
  if (!Array.isArray(lijst)) throw new Error();
  const opnamen = lijst.map(({ bestand, tijd }) => {
    if (typeof bestand !== "string" || !bestand || typeof tijd !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(tijd) || !Number.isFinite(Date.parse(tijd))) throw new Error();
    return { tijd: Date.parse(tijd), data: JSON.parse(readFileSync(resolve(dirname(manifest), bestand), "utf8")) };
  });
  const bundel = await build({ entryPoints: ["src/dagdekking-reeks.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  console.log(JSON.stringify(module.meetDagdekkingReeks(opnamen), null, 2));
} catch {
  console.error("Meting mislukt: controleer het manifest, de responsbestanden en meettijdstippen.");
  process.exitCode = 1;
}
