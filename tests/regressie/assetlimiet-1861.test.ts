import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error Het deployscript draait rechtstreeks in Node als JavaScript.
import { behoudAssets } from "../../scripts/behoud-assets.mjs";
import productie from "./fixtures/asset-manifest-1861.json";

const nu = Date.parse("2027-01-01T21:34:00Z");
const week = 7 * 86400_000;
const nieuw = "index-nieuw001.js";
const vervallen = "index-verval01.js";
const recent = "index-recent01.js";
// Breid de 508 echte productieregels uit, met de oudste versies in gemengde volgorde.
const ouder = [6, 1, 4, 2, 5, 3].map((nr) => [`oud-0000000${nr}.js`, nu + nr] as const);
const invoer = {
  ...Object.fromEntries(ouder),
  ...productie.assets,
  [vervallen]: nu,
  [recent]: nu + week,
  [nieuw]: null,
};
assert.ok(Object.keys(invoer).length > 512);

const verwacht = {
  ...Object.fromEntries(Object.entries(productie.assets).map(([naam, vervalt]) => [naam, vervalt ?? nu + week])),
  "oud-00000005.js": nu + 5,
  "oud-00000006.js": nu + 6,
  [recent]: nu + week,
  [nieuw]: null,
};
assert.equal(Object.keys(verwacht).length, 512);

const opgehaald: string[] = [];
const typen: Record<string, string> = {
  js: "text/javascript", css: "text/css", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", avif: "image/avif", woff2: "font/woff2",
};
const haal: typeof fetch = async (url) => {
  const pad = new URL(String(url)).pathname;
  if (pad === "/asset-manifest.json") return Response.json({ versie: 1, assets: invoer });
  const naam = pad.replace(/^\/assets\//, "");
  opgehaald.push(naam);
  const type = typen[naam.split(".").at(-1) ?? ""];
  assert.ok(type, `Onbekend assettype: ${naam}`);
  return new Response("testinhoud", { headers: { "content-type": type } });
};

const map = await mkdtemp(join(tmpdir(), "nik-assetlimiet-"));
try {
  const assetmap = join(map, "assets");
  await mkdir(assetmap);
  await writeFile(join(assetmap, nieuw), "nieuwe build");
  await behoudAssets(map, haal, nu);
  assert.deepEqual(JSON.parse(await readFile(join(map, "asset-manifest.json"), "utf8")), { versie: 1, assets: verwacht });
  assert.deepEqual((await readdir(assetmap)).sort(), Object.keys(verwacht).sort());
  assert.deepEqual(opgehaald.sort(), Object.keys(verwacht).filter((naam) => naam !== nieuw).sort());
  assert.equal(await readFile(join(assetmap, nieuw), "utf8"), "nieuwe build");
} finally {
  await rm(map, { recursive: true, force: true });
}
console.log("✓ #1861: oude assets snoeien met behoud van productie en nieuwe build");
