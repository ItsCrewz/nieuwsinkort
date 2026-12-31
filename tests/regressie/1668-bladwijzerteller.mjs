import { test, expect } from "@playwright/test";
import voorbeeld from "./fixtures/nieuws-676.json" with { type: "json" };

for (const [width, height] of [[375, 667], [768, 1024], [1280, 800]]) {
  for (const thema of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`bladwijzerteller (${width}px, ${thema}, ${reducedMotion})`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: thema, reducedMotion });
        await page.addInitScript((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
        await page.route("**/*", (route) => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
        const datum = "2026-12-30";
        const nu = new Date(`${datum}T12:00:00+01:00`);
        await page.clock.setFixedTime(nu);
        const item = { ...voorbeeld, id: "00000001", t: nu.getTime() - 60_000 };
        await page.route("**/data.json", (route) => route.fulfill({ json: {
          datum, gegenereerd: nu.toISOString(), items: [item], filmpjes: [], dumpert: [],
        } }));

        await page.goto("/#/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        await expect(page.locator("article.verhaal").first()).toBeVisible();
        const link = page.locator("header .kop-bewaard");
        const teller = link.locator(".kop-bewaard-aantal");
        const controleerLeeg = async () => {
          await expect(link).toBeVisible();
          await expect(link).toHaveAccessibleName("Bewaard: 0 bewaarde berichten");
          await expect(teller).toHaveCount(0);
          await expect(link).toHaveText("");
        };
        const zetAantal = (aantal) => page.evaluate(({ aantal, item, datum }) => {
          const key = "nieuwsinkort-bewaard-v3";
          const lijst = Array.from({ length: aantal }, (_, i) => ({
            item: { ...item, id: (i + 1).toString(16).padStart(8, "0") }, dag: datum,
          }));
          localStorage.setItem(key, JSON.stringify(lijst));
          window.dispatchEvent(new StorageEvent("storage", { key }));
        }, { aantal, item, datum });
        const foto = async (aantal) => {
          const map = process.env.BLADWIJZER_SCREENSHOTS;
          if (map && width === 375 && reducedMotion === "no-preference") {
            await page.evaluate(() => document.fonts.ready);
            await page.locator(".topbar .bar").screenshot({ path: `${map}/${thema}-${aantal}.png` });
          }
        };
        await controleerLeeg();
        await foto(0);
        for (const aantal of [1, 12, 100]) {
          await zetAantal(aantal);
          await expect(teller).toHaveText(String(aantal));
          await expect(teller).toHaveAttribute("aria-hidden", "true");
          await expect(link).toHaveAccessibleName(`Bewaard: ${aantal} ${aantal === 1 ? "bewaard bericht" : "bewaarde berichten"}`);
          if (width !== 375) continue;

          // De opslag laat hoogstens 100 berichten toe. Pas alleen de getoonde tekst aan voor de proef met 120.
          const getoond = aantal === 100 ? 120 : aantal;
          if (getoond !== aantal) await teller.evaluate((el, tekst) => { el.textContent = tekst; }, String(getoond));
          const icoon = await link.locator("svg").boundingBox();
          const cijfer = await teller.boundingBox();
          expect(cijfer.x).toBeGreaterThanOrEqual(icoon.x + icoon.width);
          expect(Math.abs(cijfer.y + cijfer.height / 2 - (icoon.y + icoon.height / 2))).toBeLessThan(1);
          expect(cijfer.x + cijfer.width).toBeLessThanOrEqual(width);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          await foto(getoond);
        }
        await zetAantal(0);
        await controleerLeeg();
        for (let i = 0; i < 30 && !await link.evaluate((el) => el === document.activeElement); i++) {
          await page.keyboard.press("Tab");
        }
        await expect(link).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
      });
    }
  }
}
