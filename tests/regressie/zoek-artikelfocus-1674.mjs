import { expect } from "@playwright/test";

export async function testZoekenVanuitArtikel(page, zoekFixture) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await zoekFixture(page);
  const link = page.locator("article.verhaal a.verhaal-link").first();
  await link.press("Enter");
  await expect(page).toHaveURL(/\/bericht\//);
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await expect(page.locator('style[data-vite-dev-id$="/uitgesteld.css"]:not([media="not all"]), link[href*="/uitgesteld-"]:not([media="not all"])')).toBeAttached();

  await page.keyboard.press("Control+k");
  await expect(page).toHaveURL(/\/#\/$/);
  await expect(link).toBeVisible();
  const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(veld).toBeFocused();
  await expect(veld).toHaveValue("");
}
