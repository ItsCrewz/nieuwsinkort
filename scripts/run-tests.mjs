// Draait elk tests/**/*.test.ts als eigen Node-proces (procesisolatie, want veel tests vervangen globals).
// Bestanden lopen in een begrensde pool (TEST_WORKERS, standaard 4); de uitvoer per bestand wordt gebundeld
// geprint zodra het klaar is. Tests die een eigen vite-build of git-repo draaien lopen daarna serieel.
// TEST_TIMINGS=<pad> schrijft de tijd per bestand als JSON; een argument filtert op (deel van) het pad.
import { build } from "esbuild";
import { readdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir, availableParallelism } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const SERIEEL = new Set([
  "tests/build-assets.test.ts",
  "tests/css-kritiek.test.ts",
  "tests/deploy-integriteit.test.ts",
]);

async function testbestanden(map) {
  const items = await readdir(map, { withFileTypes: true });
  return (await Promise.all(items.map((item) => item.isDirectory()
    ? testbestanden(join(map, item.name))
    : item.name.endsWith(".test.ts") ? [join(map, item.name)] : []))).flat().sort();
}

const filters = process.argv.slice(2);
const alle = (await testbestanden("tests")).filter((b) => !filters.length || filters.some((f) => b.includes(f)));
const gevraagd = Number(process.env.TEST_WORKERS);
const werkers = Math.max(1, Math.min(gevraagd > 0 ? gevraagd : 4, availableParallelism()));
const tijdelijk = await mkdtemp(join(tmpdir(), "nieuwsinkort-tests-"));
const resultaten = [];
let mislukt = false;

async function draai(bestand, nr) {
  const start = performance.now();
  {
    let uitvoer = "";
    let geslaagd = false;
    try {
      const bundel = join(tijdelijk, `${nr}.mjs`);
      await build({
        entryPoints: [bestand],
        bundle: true,
        platform: "node",
        format: "esm",
        alias: { "cloudflare:workers": "./tests/worker-mock.ts" },
        // Wasm-modules (#1611) kan esbuild niet bundelen; tests voeren de og-generator niet uit.
        plugins: [{ name: "wasm-stub", setup(b) { b.onResolve({ filter: /\.wasm$/ }, (a) => ({ path: a.path, namespace: "wasm-stub" })); b.onLoad({ filter: /.*/, namespace: "wasm-stub" }, () => ({ contents: "export default {};", loader: "js" })); } }],
        outfile: bundel,
        logLevel: "warning",
      });
      const kind = spawn(process.execPath, [bundel], { stdio: ["ignore", "pipe", "pipe"] });
      kind.stdout.on("data", (d) => { uitvoer += d; });
      kind.stderr.on("data", (d) => { uitvoer += d; });
      await new Promise((ok) => {
        kind.on("error", (f) => { uitvoer += `${f}\n`; ok(); });
        kind.on("close", (code) => { geslaagd = code === 0; if (!geslaagd) uitvoer += `Afgesloten met code ${code}\n`; ok(); });
      });
    } catch (fout) {
      uitvoer += `Bundelen van ${bestand} mislukt: ${fout?.message ?? fout}\n`;
    }
    const sec = (performance.now() - start) / 1000;
    resultaten.push({ bestand, sec, geslaagd });
    if (!geslaagd) mislukt = true;
    // Eén write per bestand houdt de uitvoer van parallelle tests leesbaar.
    process.stdout.write(`\n${bestand}\n${uitvoer}${uitvoer && !uitvoer.endsWith("\n") ? "\n" : ""}${geslaagd ? "" : "MISLUKT: "}${bestand} ${sec.toFixed(2)} s\n`);
  }
}

const start = performance.now();
try {
  const parallel = alle.filter((b) => !SERIEEL.has(b));
  let volgende = 0;
  await Promise.all(Array.from({ length: werkers }, async () => {
    while (volgende < parallel.length) { const i = volgende++; await draai(parallel[i], i); }
  }));
  for (const [i, b] of alle.filter((x) => SERIEEL.has(x)).entries()) await draai(b, parallel.length + i);
} finally {
  await rm(tijdelijk, { recursive: true, force: true });
}
const totaal = (performance.now() - start) / 1000;
const traagst = [...resultaten].sort((a, b) => b.sec - a.sec).slice(0, 10);
console.log(`\n${resultaten.length} testbestanden in ${totaal.toFixed(1)} s (${werkers} werkers). Traagste:`);
for (const r of traagst) console.log(`  ${r.sec.toFixed(2)} s  ${r.bestand}`);
const gefaald = resultaten.filter((r) => !r.geslaagd);
if (gefaald.length) console.log(`\n${gefaald.length} bestand(en) mislukt:\n${gefaald.map((r) => `  ${r.bestand}`).join("\n")}`);
if (process.env.TEST_TIMINGS) await writeFile(process.env.TEST_TIMINGS, JSON.stringify(Object.fromEntries(resultaten.sort((a, b) => a.bestand.localeCompare(b.bestand)).map((r) => [r.bestand, +r.sec.toFixed(3)])), null, 1));
if (mislukt || !resultaten.length) process.exitCode = 1;
