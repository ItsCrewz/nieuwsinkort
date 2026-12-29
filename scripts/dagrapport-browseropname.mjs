// Legt vast welke Home-kaarten de browser toont (390 en 1440 px) op een opgeslagen respons en vast tijdstip (#1616).
// Alleen lokaal: eigen Vite-build, eigen server op 127.0.0.1, al het andere verkeer geblokkeerd. Geen onderdeel van het rapport zelf.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";

const [respons, tijd, uit] = process.argv.slice(2);
if (!respons || !uit || !Number.isFinite(Date.parse(tijd))) {
  console.error("Gebruik: node scripts/dagrapport-browseropname.mjs <respons.json> <tijd met tijdzone> <uit.json>");
  process.exit(1);
}
const ruw = readFileSync(respons, "utf8");
const data = JSON.parse(ruw);
// Zelfde aanvulling als het rapport: een ingekorte opname mist velden die de client eist.
data.datum ??= "";
data.filmpjes ??= [];
data.items = data.items.map((i) => ({ punten: [], ai: "", samenvatting: "", tijd: "", ...i }));

const map = mkdtempSync(join(tmpdir(), "dagrapport-"));
const soort = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
let server, browser;
try {
  await build({ logLevel: "silent", build: { outDir: map, emptyOutDir: true } });
  server = createServer((req, res) => {
    const pad = new URL(req.url, "http://x").pathname;
    if (pad === "/data.json") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    let bestand = join(map, pad);
    try { if (!statSync(bestand).isFile()) throw new Error(); } catch { bestand = join(map, "index.html"); }
    res.writeHead(200, { "Content-Type": soort[extname(bestand)] || "application/octet-stream" }).end(readFileSync(bestand));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const basis = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.PW_CHROME || "/usr/bin/google-chrome" });
  const meet = async (width, height) => {
    const context = await browser.newContext({ viewport: { width, height }, timezoneId: "Europe/Amsterdam", locale: "nl-NL", serviceWorkers: "block" });
    const page = await context.newPage();
    await page.route("**/*", (route) => (route.request().url().startsWith(basis) ? route.continue() : route.abort()));
    await page.clock.setFixedTime(new Date(tijd));
    await page.goto(`${basis}/`);
    await page.locator(".redactie article[data-id]").first().waitFor();
    const ids = await page.locator(".redactie article[data-id]").evaluateAll((els) => [...new Set(els.filter((e) => e.getClientRects().length).map((e) => e.getAttribute("data-id")))]);
    await context.close();
    return ids;
  };
  writeFileSync(uit, JSON.stringify({
    responsSha256: createHash("sha256").update(ruw).digest("hex"), tijd,
    hoe: `scripts/dagrapport-browseropname.mjs: lokale Vite-build in ${browser.version().split(".")[0] ? "Chrome" : "Chromium"}, lege browseropslag, vaste klok, extern verkeer geblokkeerd; zichtbare [data-id] bij 390x844 en 1440x900`,
    mobiel: await meet(390, 844), desktop: await meet(1440, 900),
  }, null, 1) + "\n");
} finally {
  await browser?.close();
  server?.close();
  rmSync(map, { recursive: true, force: true });
}
