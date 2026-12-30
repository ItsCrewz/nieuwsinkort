import { test, expect } from "@playwright/test";
import { animatiesKlaar } from "./hulp.mjs";

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`mobiel bronblad volgt de sleepbeweging (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion });
    await page.goto("#/");
    const instellingen = page.locator(".leesinstellingen summary");
    await instellingen.click();
    const bronnen = page.getByRole("button", { name: "Bronnen", exact: true });
    await bronnen.click();
    const blad = page.getByRole("dialog", { name: "Bronnen" });
    const panel = blad.locator(".sheet");
    const greep = blad.locator(".grab");
    await expect(greep).toBeVisible();
    await animatiesKlaar(page);
    const sleep = async (afstand) => {
      const box = await greep.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + afstand, { steps: 4 });
      await expect.poll(() => panel.evaluate((el) => el.style.transform))
        .toBe(reducedMotion === "reduce" ? "" : `translateY(${afstand}px)`);
      await page.mouse.up();
    };
    await sleep(36);
    await expect(blad).toBeVisible();
    await animatiesKlaar(page);
    await sleep(108);
    await expect(blad).toHaveCount(0);
    await expect(instellingen).toBeFocused();
  });
}
