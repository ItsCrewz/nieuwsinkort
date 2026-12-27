// #2712: lijstminiaturen laden pas dichtbij het scherm en vragen een kleinere bron (Pubble: 400 px); hero's houden 840 px.
// Mocks zonder netwerk; tellingen van /media/beeld-verzoeken bij de eerste lading en na scrollen.
import { test, expect } from "@playwright/test";

const nu = Date.now();
const items = Array.from({ length: 36 }, (_, i) => ({
  id: i.toString(16).padStart(8, "0"), cat: ["nl", "tech", "voetbal", "buitenland", "showbizz", "sport"][i % 6],
  kop: `Kort nieuws nummer ${i} over de stad`, ai: `Dit is de eerste samenvattingszin van bericht ${i}. De tweede zin geeft iets meer uitleg.`,
  samenvatting: `Uitgebreidere samenvatting van bericht ${i}.`, punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 60000, meer: `meer-${i}`,
  beeld: `https://images.pubble.cloud/worker/jpg/quick/1920/${1000 + i}/648e3015/content/2025/01/foto-${i}`,
  bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }],
}));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#4a6fa5"/></svg>';

for (const [b, h] of [[390, 844], [1363, 936]]) test(`miniaturen ${b}x${h}: niet alles tegelijk, kleinere bron`, async ({ page }) => {
  const beelden = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.route("**/media/beeld/**", (r) => { beelden.push(new URL(r.request().url()).pathname); return r.fulfill({ contentType: "image/svg+xml", body: SVG }); });
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [], dumpert: [] } }));
  await page.setViewportSize({ width: b, height: h });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("#/");
  await expect(page.locator(".redactie .held")).toBeVisible();
  await page.waitForLoadState("load");
  await page.waitForTimeout(1500);
  const eerste = [...new Set(beelden)];
  const klein = eerste.filter((p) => p.includes("/quick/400/")), groot = eerste.filter((p) => p.includes("/quick/840/"));
  console.log(`METING ${b}x${h}: ${eerste.length} unieke beeldverzoeken bij eerste lading (${klein.length} miniatuur 400px, ${groot.length} groot 840px) van ${items.length} berichten`);
  expect(eerste.length).toBeLessThan(items.length);
  expect(eerste.filter((p) => p.includes("/quick/1920/")), "nooit de volle 1920 px").toEqual([]);
});
