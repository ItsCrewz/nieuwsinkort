// Dagrapport (#1616) uit een manifest met opgeslagen responsen; zonder netwerk en systeemklok. Zie docs/dagrapport.md.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { laadDagrapport } from "./dagrapport-bundel.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const rest = args.filter((a) => a !== "--json");
try {
  if (rest.length !== 1) throw new Error("Gebruik: node scripts/dagrapport.mjs <manifest.json> [--json]");
  const module = await laadDagrapport();
  const manifest = module.controleerManifest(JSON.parse(readFileSync(rest[0], "utf8")));
  const lees = (pad) => {
    if (!pad) return null;
    try { return readFileSync(resolve(dirname(rest[0]), pad), "utf8"); } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  };
  const invoer = Object.fromEntries(manifest.opnamen.map((o) => {
    const respons = lees(o.respons);
    return [o.naam, {
      respons,
      sha256: respons === null ? null : createHash("sha256").update(respons).digest("hex"),
      kv: { uur: lees(o.kv?.uur), "data-vooraf": lees(o.kv?.["data-vooraf"]) },
      browseropname: lees(o.browseropname),
      statisch: lees(o.statisch),
    }];
  }));
  const dedup = lees(manifest.dedup1608);
  const rapport = module.maakDagrapport(manifest, invoer, dedup === null ? null : JSON.parse(dedup));
  process.stdout.write(json ? JSON.stringify(rapport, null, 2) + "\n" : module.rapportTekst(rapport));
} catch (e) {
  console.error(`Dagrapport mislukt: ${e.message}`);
  process.exitCode = 1;
}
