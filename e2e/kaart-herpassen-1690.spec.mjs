import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { frames, openKaartFeed } from "./hulp.mjs";

const voorbeeld = JSON.parse(readFileSync("tests/regressie/fixtures/nieuws-676.json", "utf8"));
const foto = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";

for (const viewport of [{ width: 390, height: 600 }, { width: 1440, height: 900 }]) {
  for (const colorScheme of ["light", "dark"]) {
    test(`kaart past opnieuw als de foto verdwijnt (${viewport.width}, ${colorScheme})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const start = new Date("2026-12-30T12:00:00+01:00");
      await page.clock.install({ time: start });
      let metFoto = true;
      await page.route("**/media/beeld/**", (route) => route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"/>',
      }));
      await page.route("**/data.json*", (route) => route.fulfill({ json: {
        datum: "2026-12-30",
        gegenereerd: new Date(+start + (metFoto ? 0 : 240_000)).toISOString(),
        items: [{ ...voorbeeld, t: +start, ai: voorbeeld.samenvatting.repeat(4), punten: [], beelden: metFoto ? [foto] : [] }],
        filmpjes: [],
      } }));

      await openKaartFeed(page);
      const kaart = page.locator(".nf .nc-in");
      const samenvatting = kaart.locator(".nc-body:not(.nc-meet) .nc-sum");
      await expect(kaart).toHaveClass(/has-img/);
      await expect(kaart.locator(".nc-body:not(.nc-meet) .nc-img img.in")).toHaveCount(1);
      await page.evaluate(async () => { await document.fonts.ready; });
      await frames(page, 8);
      await expect(samenvatting).toHaveClass(/clamp/);

      metFoto = false;
      await page.clock.setSystemTime(+start + 240_000);
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(kaart).toHaveClass(/no-img/);
      await frames(page, 8);
      await expect(kaart.locator(".nc-img")).toHaveCount(0);
      await expect(kaart.locator(".nc-body:not(.nc-meet)").getByRole("link", { name: /Origineel bij/ })).toBeInViewport({ ratio: 1 });
    });
  }
}
