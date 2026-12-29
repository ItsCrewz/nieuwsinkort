import { expect } from "@playwright/test";

// Echte Chrome-bediening: de audit klikte naast het native kruisje en op mobiel op de verborgen kopknop.
export async function testZoekbediening(page, mobiel) {
  await page.goto("#/");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  await page.locator(mobiel ? "[data-zoek]" : ".zoek-knop").click();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await invoer.pressSequentially("ajax", { delay: 100 });
  await expect(invoer).toHaveValue("ajax");
  const r = await invoer.boundingBox();
  await page.mouse.click(r.x + r.width - 26, r.y + r.height / 2);
  await expect(invoer).toHaveValue("");
  await invoer.pressSequentially("a", { delay: 100 });
  await expect(page.locator(".zoek-terug")).toHaveCount(0);
  await invoer.blur();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  // #1629: de zoekbalk blijft staan bij scrollen (ook mobiel), dus geen zwevende terugknop nodig.
  await expect(invoer).toBeInViewport();
  await expect(page.locator(".zoek-terug")).toHaveCount(0);
  await invoer.press("ControlOrMeta+A");
  await invoer.press("Backspace");
  await expect(invoer).toHaveValue("");
  await page.getByRole("button", { name: "Sluiten", exact: true }).click();
  await expect(invoer).toHaveCount(0);
}
