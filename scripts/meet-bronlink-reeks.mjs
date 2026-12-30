import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { meetBronlinkReeks } from "./bronlink-reeks.mjs";

const lees = async (pad) => JSON.parse(await readFile(pad, "utf8"));

async function uitManifest(bestand, manifest) {
  if (manifest?.versie !== 1 || !Array.isArray(manifest.opnamen) || !manifest.opnamen.length) {
    throw new Error("Manifest: versie 1 en minstens één opname verwacht");
  }
  const leesOpname = async (pad) => {
    if (!pad) return null;
    if (typeof pad !== "string") throw new Error("Manifest: bestandspad verwacht");
    try { return await lees(resolve(dirname(bestand), pad)); } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  };
  const namen = new Set();
  for (const o of manifest.opnamen) {
    if (typeof o?.naam !== "string" || !o.naam.trim() || namen.has(o.naam)) {
      throw new Error("Manifest: elke opname heeft een unieke naam nodig");
    }
    namen.add(o.naam);
  }
  const opnamen = await Promise.all(manifest.opnamen.map(async (o) => ({
    naam: o.naam, tijd: o.tijd, commit: o.commit,
    respons: await leesOpname(o.respons),
    bronlinkbewijs: await leesOpname(o.bronlinkbewijs),
  })));
  const bundel = await build({
    entryPoints: [fileURLToPath(new URL("../src/bronlinkmeting.ts", import.meta.url))],
    bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
  });
  const { meetBronlinkOpnamen } = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  return meetBronlinkOpnamen(opnamen);
}

try {
  if (process.argv.length !== 3) throw new Error("Gebruik: node scripts/meet-bronlink-reeks.mjs <manifest.json|reeks.json>");
  const bestand = process.argv[2];
  const invoer = await lees(bestand);
  const uitslag = Array.isArray(invoer) ? meetBronlinkReeks(invoer) : await uitManifest(bestand, invoer);
  console.log(JSON.stringify(uitslag, null, 2));
} catch (e) {
  console.error(e instanceof SyntaxError ? "Bronlinkmeting: ongeldige JSON" : e.code ? "Bronlinkmeting: bestand onleesbaar" : e.message);
  process.exitCode = 1;
}
