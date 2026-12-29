// Samenvoegcontrole (#1618) op de vastgelegde regressiesets; zonder netwerk, AI en systeemklok. Zie docs/samenvoegmeting.md.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const args = process.argv.slice(2);
try {
  if (args.some((a) => a !== "--json")) throw new Error("Gebruik: node scripts/samenvoegcontrole.mjs [--json]");
  const bundel = await build({ entryPoints: ["src/samenvoegregressie.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const m = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const lees = (pad) => JSON.parse(readFileSync(`tests/fixtures/${pad}.json`, "utf8"));
  const kaarten = {};
  for (const naam of ["1607", "1608-1130", "1608-1215"]) {
    const d = lees(`1616/bankkaarten-${naam}`);
    for (const [deel, items] of d.items ? [["", d.items]] : Object.entries(d)) kaarten[deel ? `${naam} ${deel}` : naam] = m.bankKaarten(items);
  }
  const rapport = {
    replay: Object.fromEntries(["dagontdubbel-2512", "dagontdubbel-algemeen-2512"].map((n) => [n, m.naspelen(lees(`joey/${n}`))])),
    tabel: m.bankTabel(lees("1616/dubbel-tabel")),
    kaarten,
  };
  process.stdout.write(args.length ? JSON.stringify(rapport, null, 2) + "\n" : m.regressieTekst(rapport));
} catch (e) {
  console.error(`Samenvoegcontrole mislukt: ${e.message}`);
  process.exitCode = 1;
}
