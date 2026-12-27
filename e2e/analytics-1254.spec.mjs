import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

for (const modus of ["geblokkeerd", "stil"]) {
  test(`opt-out blijft behouden na navigatie en herladen bij opslag ${modus}`, async ({ page }) => {
    await page.addInitScript((m) => {
      Storage.prototype.setItem = function () { if (m === "geblokkeerd") throw new Error("opslag geblokkeerd"); };
      Storage.prototype.getItem = function () { if (m === "geblokkeerd") throw new Error("opslag geblokkeerd"); return null; };
    }, modus);
    // Pages serveert /over als statische pagina (public/over.html); de Vite-devserver doet dat niet.
    await page.route("**/over", async (route) => route.request().resourceType() === "document" ? route.fulfill({ contentType: "text/html", body: await readFile("public/over.html") }) : route.fallback());
    await page.goto("/?nietmeten=1");
    await expect(page.getByRole("status").filter({ hasText: "Opslag is geblokkeerd" })).toBeVisible();
    await page.locator('a[href="/over"]').click();
    await expect(page).toHaveURL(/\/over$/);
    await page.reload();
    await expect.poll(() => page.evaluate(() => window.name)).toBe("nik_nietmeten=1");
    await page.getByRole("link", { name: "Naar Nieuws in het kort" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => page.evaluate(() => window.name)).toBe("nik_nietmeten=1");
    await page.waitForLoadState("networkidle"); // een beacon zou na load worden toegevoegd
    await expect(page.locator('script[src*="cloudflareinsights.com"], script[data-cf-beacon]')).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState("networkidle"); // een beacon zou na load worden toegevoegd
    await expect(page.locator('script[src*="cloudflareinsights.com"], script[data-cf-beacon]')).toHaveCount(0);
  });
}
