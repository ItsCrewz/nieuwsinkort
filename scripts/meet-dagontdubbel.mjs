// Naspelen zonder netwerk/AI: node scripts/meet-dagontdubbel.mjs /pad/naar/data.json
import { build } from "esbuild";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const pad = process.argv[2] || "tests/fixtures/joey/dagontdubbel-2512.json";
const origineel = await readFile(pad, "utf8"), data = JSON.parse(origineel);
const oracle = JSON.parse(await readFile("tests/fixtures/joey/dagontdubbel-2512.json", "utf8"));
assert.deepEqual(data.items, oracle.items, "Deze beoordeling geldt alleen voor de volledig gelabelde snapshot van 25-12");
const map = await mkdtemp(join(tmpdir(), "dagontdubbel-"));
try {
  const modulePad = join(map, "dag.mjs");
  await build({ entryPoints: ["src/dagontdubbel.ts"], outfile: modulePad, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const { ontdubbelDag } = await import(pathToFileURL(modulePad).href);
  const label = (id) => oracle.groepen.find((g) => g.ids.includes(id))?.naam || id;
  const begin = performance.now();
  const uit = ontdubbelDag(data.items);
  const ms = performance.now() - begin;
  const groepen = uit.map((i) => data.items.filter((x) => x.bronnen.some((b) => i.bronnen.some((a) => a.href === b.href))));
  assert.equal(groepen.flat().length, data.items.length, "Elke invoerkaart moet precies eenmaal vertegenwoordigd zijn");
  const vals = groepen.filter((g) => new Set(g.map((i) => label(i.id))).size > 1);
  console.log(`Snapshot: ${pad}\nSHA-256: ${createHash("sha256").update(origineel).digest("hex")}`);
  console.log(`${data.items.length} -> ${uit.length} kaarten; ${data.items.length - uit.length} opgeruimd; ${groepen.filter((g) => g.length > 1).length} groepen; ${ms.toFixed(2)} ms (één lokale run).`);
  console.log(`Valse merges: ${vals.length}, tegen handmatig beoordeelde groepen en alle overige kaarten als singleton.`);
  for (const [n, g] of groepen.entries()) if (g.length > 1) {
    console.log(`\n${label(g[0].id)}: ${g.length} -> 1; ${uit[n].bronnen.length} bronlinks; ${uit[n].beelden?.length || 0} beelden`);
    for (const i of g) console.log(`  ${i.id}: ${i.kop}`);
    assert.deepEqual(new Set(uit[n].bronnen.map((b) => b.href)), new Set(g.flatMap((i) => i.bronnen.map((b) => b.href))));
    assert.deepEqual(new Set(uit[n].beelden), new Set(g.flatMap((i) => [...(i.beelden || []), ...(i.beeld ? [i.beeld] : [])])));
  }
  assert.equal(vals.length, 0, "Geen valse merges in de snapshot");
  assert.equal(uit.length, 160, "Alle negen beoordeelde positieve groepen samen");
  assert.deepEqual(ontdubbelDag(JSON.parse(JSON.stringify(uit))), uit, "Idempotent na serialisatie");
  console.log("\nBronlinks en beelden volledig behouden; idempotentie geslaagd. Geen AI- of netwerkaanroepen.");
  console.log("Beperking: nul valse merges is vastgesteld voor deze beoordeelde snapshot, geen garantie voor alle toekomstige nieuwsfeiten.");
  console.log("Bewust los: Trump/ASML/Match Act versus generieke AI-chipwet, Horner/Steiner, KSI-uitdaging, Oekraïne-aanvallen zonder gedeelde plaats, weerberichten en Anacron-achtergrond.");
} finally { await rm(map, { recursive: true, force: true }); }
