import { test, expect } from "@playwright/test";
import { animatiesKlaar } from "./hulp.mjs";
import { readFileSync } from "node:fs";
import { controleerKopknoppen } from "../tests/regressie/header-toggle-knoppen-2812.mjs";

// Echte feedfixture, zonder externe verzoeken of AI.
const data = readFileSync(new URL("../tests/fixtures/header-toggle-knoppen-2812.json", import.meta.url), "utf8");
for (const width of [320, 360, 390, 768, 1440]) for (const theme of ["light", "dark"]) {
  test(`kopknoppen ${width}px ${theme}: staten, contrast en tikvlakken`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(JSON.parse(data).gegenereerd));
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*", (r) => new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort());
    await page.route("**/data.json", (r) => r.fulfill({ contentType: "application/json", body: data }));
    await page.addInitScript((t) => {
      localStorage.setItem("nieuwsinkort-thema", t);
      localStorage.setItem("nieuwsinkort-focus-lezen-keuze", "uit");
    }, theme);
    await page.goto("/");
    await page.locator(".verhaal-link").first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator(".topbar .wx-knop")).toBeVisible();
    await expect(page.locator(".topbar .kop-bewaard")).toBeVisible();
    for (const aan of [false, true]) {
      const b = page.locator(".bionic-knop");
      await expect(b).toHaveAttribute("aria-pressed", String(aan));
      await controleerKopknoppen(page);
      await b.hover();
      await expect(b).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await page.mouse.move(0, 800);
      await animatiesKlaar(page);
      await controleerKopknoppen(page);
      await page.keyboard.press("Tab");
      await b.focus();
      expect(await b.evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle === "solid")).toBe(true);
      await b.click();
    }
    await page.locator(".leesinstellingen summary").click();
    await controleerKopknoppen(page);
    await page.keyboard.press("Escape");
    await expect(page.locator(".leesinstellingen")).not.toHaveAttribute("open");
    await page.locator(".tema").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "dark" ? "light" : "dark");
    await page.mouse.move(0, 800);
    await animatiesKlaar(page);
    await controleerKopknoppen(page);
  });
}
