import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const bewaard = JSON.parse(readFileSync(new URL("../tests/fixtures/1669-bewaard-cbs.json", import.meta.url), "utf8"));

for (const width of [375, 768, 1280]) {
  for (const colorScheme of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`bewaarde CBS-bronvermelding (${width}px, ${colorScheme}, ${reducedMotion})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme, reducedMotion });
        await page.clock.setFixedTime(new Date("2026-12-30T12:00:00Z"));
        await page.addInitScript(({ oud, thema }) => {
          localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify([oud]));
          localStorage.setItem("nieuwsinkort-thema", thema);
        }, { oud: bewaard, thema: colorScheme });
        await page.route(/^(?!http:\/\/127\.0\.0\.1:).*$/, (route) => route.abort());
        await page.route("**/data.json", (route) => route.fulfill({ json: {
          datum: "2026-12-30", gegenereerd: "2026-12-30T12:00:00Z", items: [], filmpjes: [],
        } }));
        await page.goto("/#/bewaard");
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        const artikel = page.getByRole("link", { name: bewaard.item.kop });
        await expect(artikel).toBeVisible();
        await artikel.focus();
        await page.keyboard.press("Enter");
        const bronnen = page.locator("#artikel-bronnen");
        await expect(bronnen).toBeVisible();
        await expect(bronnen).toContainText("Bron: CBS (Centraal Bureau voor de Statistiek), CC BY 4.0. De tekst is bewerkt door Nieuws in Kort.");
      });
    }
  }
}
