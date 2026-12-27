import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openKaartFeed, positieStil } from "./hulp.mjs";

const voorbeeld = JSON.parse(readFileSync("tests/regressie/fixtures/nieuws-676.json", "utf8"));
// Alleen de 200%-zoomvariant: toetsenbordlezen bij normale zoom staat al in de kaartfeed-tests (kritiek-2612).
for (const zoom of [2]) {
  test(`lange kaart met toetsen lezen bij ${zoom * 100}%`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await page.route("**/data.json*", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.gegenereerd = new Date().toISOString();
      data.items = Array.from({ length: 3 }, (_, i) => ({ ...voorbeeld, t: Date.now() - i * 1000, kop: i === 0 ? "Een bijzonder lange nieuwskop met veel woorden voor een kleine viewport ".repeat(12) : `Kort nieuwsbericht ${i}`, bronnen: [{ ...voorbeeld.bronnen[0], href: `${voorbeeld.bronnen[0].href}?kaart=${i}` }], ai: "Kort nieuwsbericht.", beeld: undefined, beelden: [] }));
      await route.fulfill({ response, json: data });
    });
    if (zoom === 2) await page.addInitScript(() => { document.documentElement.style.zoom = "2"; });
    await openKaartFeed(page); // de kaartfeed is optioneel: "Lees kaart voor kaart"
    const kaarten = page.locator(".nf .nc");
    const inhoud = kaarten.nth(0).locator(".nc-in");
    // Kaarten worden pas gepast als ze binnen drie schermhoogtes komen (app-kaart.tsx, meetNabij): eerst naar de kaart, dan pas fit-scroll verwachten.
    await kaarten.nth(0).scrollIntoViewIfNeeded();
    await expect(inhoud).toHaveClass(/fit-scroll/);
    await expect.poll(() => kaarten.nth(0).evaluate((el) => Math.abs(el.offsetTop - el.parentElement.scrollTop) < 3)).toBe(true);
    await positieStil(page, ".nf .nc");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => inhoud.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => kaarten.nth(0).evaluate((el) => Math.abs(el.offsetTop - el.parentElement.scrollTop) < 3)).toBe(true);
    await page.keyboard.press("PageDown");
    const verder = await inhoud.evaluate((el) => el.scrollTop);
    await page.keyboard.press("Shift+Space");
    await expect.poll(() => inhoud.evaluate((el) => el.scrollTop)).toBeLessThan(verder);
    await inhoud.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.keyboard.press("PageDown");
    await expect.poll(() => kaarten.nth(1).evaluate((el) => Math.abs(el.offsetTop - el.parentElement.scrollTop) < 3)).toBe(true);
    await page.keyboard.press("PageDown");
    await expect.poll(() => kaarten.nth(2).evaluate((el) => Math.abs(el.offsetTop - el.parentElement.scrollTop) < 3)).toBe(true);
  });
}
