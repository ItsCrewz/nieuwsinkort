import { test, expect } from "@playwright/test";
import voorbeeld from "./fixtures/nieuws-676.json" with { type: "json" };

for (const [width, height] of [[375, 667], [768, 1024], [1280, 800]]) {
  for (const colorScheme of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`lege melding tijdens laden en toetsenbordmelding (${width}px, ${colorScheme}, ${reducedMotion})`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme, reducedMotion });
        await page.addInitScript((thema) => localStorage.setItem("nieuwsinkort-thema", thema), colorScheme);
        await page.route("**/*", (route) => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
        const datum = "2026-12-30";
        const nu = new Date(`${datum}T12:00:00+01:00`);
        await page.clock.setFixedTime(nu);
        await page.route("**/data.json", (route) => route.fulfill({ json: {
          datum, gegenereerd: nu.toISOString(), items: [{ ...voorbeeld, id: "00000001", t: nu.getTime() - 60_000 }], filmpjes: [], dumpert: [],
        } }));

        const vrijgave = Promise.withResolvers();
        const aangevraagd = Promise.withResolvers();
        // Houd alleen de uitgestelde CSS tegen, zowel in Vite dev als in de productiebuild.
        await page.route(/\/uitgesteld(?:-[\w-]+)?\.css(?:\?|$)/, async (route) => {
          aangevraagd.resolve();
          await vrijgave.promise;
          await route.continue();
        });
        const melding = page.locator(".melding[role=status][aria-live=polite]");
        const knop = page.getByRole("button", { name: `Bewaar bericht: ${voorbeeld.kop}` }).first();
        let stopMeting;
        try {
          await page.goto("/#/", { waitUntil: "domcontentloaded" });
          await aangevraagd.promise;
          await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
          await expect(melding).toBeEmpty();
          await expect(melding).toHaveCSS("opacity", "0");

          await expect(knop).toBeVisible();
          for (let i = 0; i < 50 && !await knop.evaluate((el) => el === document.activeElement); i++) {
            await page.keyboard.press("Tab");
          }
          await expect(knop).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(melding).toHaveText("Bewaard voor later");
          await expect(melding).toHaveCSS("opacity", "1");
          await expect(melding).toHaveCSS("position", "fixed");
          await expect(melding).toBeInViewport();
          await expect(melding).toBeEmpty();
          await expect(melding).toHaveCSS("opacity", "0");
          // Bewaar elke zichtbare tussenstand, ook als de lege pil meteen weer verdwijnt.
          stopMeting = await melding.evaluateHandle((el) => {
            let hoogsteOpacity = 0;
            let frame;
            function meet() {
              hoogsteOpacity = Math.max(hoogsteOpacity, Number(getComputedStyle(el).opacity));
              frame = requestAnimationFrame(meet);
            }
            meet();
            return async () => {
              await new Promise((klaar) => requestAnimationFrame(klaar));
              cancelAnimationFrame(frame);
              return hoogsteOpacity;
            };
          });
        } finally {
          vrijgave.resolve();
        }

        await expect(melding).toHaveCSS("transition-property", "opacity, transform");
        expect(await stopMeting.evaluate((stop) => stop()), "de lege melding blijft verborgen tijdens het toepassen van de CSS").toBe(0);
        await stopMeting.dispose();
        if (reducedMotion === "reduce") {
          const duur = await melding.evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
          expect(duur).toBeLessThan(0.001);
        }
        await expect(page.getByRole("button", { name: `Verwijder bewaard bericht: ${voorbeeld.kop}` }).first()).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(melding).toHaveText("Verwijderd uit bewaard");
        await expect(melding).toHaveCSS("opacity", "1");
      });
    }
  }
}
