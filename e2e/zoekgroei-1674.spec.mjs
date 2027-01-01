import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { frames, layoutStil } from "./hulp.mjs";

const fixture = JSON.parse(readFileSync("tests/regressie/fixtures/zoeken-1629.json", "utf8"));
const basis = JSON.parse(readFileSync("public/data.json", "utf8"));

for (const width of [375, 768, 1280]) {
  for (const thema of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`Zoekstart op ${width}px, ${thema}, ${reducedMotion}, met toetsenbord`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ reducedMotion });
        await page.clock.install({ time: Date.parse(fixture.gegenereerd) });
        await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
        await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
        await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, ...fixture, filmpjes: [] } }));
        await page.goto("/#/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        const kaart = page.locator("article.verhaal").first();
        await expect(kaart).toBeVisible();
        const kop = await kaart.locator("h2").innerText();
        const desktop = width > 1020;
        const knop = page.getByRole("button", { name: desktop ? "Zoeken" : "Zoek", exact: true });
        const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
        await layoutStil(page);
        const plek = await page.evaluate((breed) => {
          if (breed) window.scrollTo(0, 330);
          return window.scrollY;
        }, desktop);

        if (desktop) {
          expect(plek).toBeGreaterThan(0);
          await page.keyboard.press("Control+k");
          await expect(veld).toHaveCSS("animation-name", reducedMotion === "reduce" ? "none" : "zoek-groei");
          if (reducedMotion !== "reduce") {
            await expect(veld).toHaveCSS("animation-duration", "0.24s");
            const groeitUitKnop = await veld.evaluate((el) => {
              const positie = el.getBoundingClientRect();
              const knop = document.querySelector(".zoek-knop").getBoundingClientRect();
              const matrix = new DOMMatrix(getComputedStyle(el).transform);
              const begin = new DOMMatrix(getComputedStyle(el).getPropertyValue("--zoek-groei"));
              return Math.abs(el.offsetWidth * begin.a - knop.width) < 1 &&
                Math.abs(positie.x + positie.width / 2 - matrix.e + begin.e - (knop.x + knop.width / 2)) < 1 &&
                Math.abs(positie.y + positie.height / 2 - matrix.f + begin.f - (knop.y + knop.height / 2)) < 1;
            });
            expect(groeitUitKnop).toBe(true);
          }
          await expect(kaart).toBeVisible();
          expect(await page.evaluate(() => scrollY)).toBe(plek);
        } else {
          for (let i = 0; i < 80 && !(await knop.evaluate((el) => el === document.activeElement)); i++) {
            await page.keyboard.press("Tab");
          }
          await expect(knop).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page.locator("main")).toBeHidden();
          await expect(page.getByRole("group", { name: "Rubrieken", exact: true })).toHaveCount(0);
        }

        await expect(veld).toBeFocused();
        await page.keyboard.type("vuurwerk");
        await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
        await expect(page).toHaveURL(/\?q=vuurwerk#\/$/);
        await page.keyboard.press("Control+a");
        await page.keyboard.press("Backspace");
        await expect(veld).toHaveValue("");
        await expect(page).not.toHaveURL(/\?q=/);
        if (desktop) {
          await expect(kaart.locator("h2")).toHaveText(kop);
          await frames(page);
          expect(await page.evaluate(() => scrollY)).toBe(plek);
          await page.keyboard.press("ArrowDown");
          const keuzes = page.getByRole("group", { name: "Rubrieken", exact: true }).getByRole("button");
          await expect(keuzes.nth(0)).toBeFocused();
          await page.keyboard.press("ArrowRight");
          await expect(keuzes.nth(1)).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(veld).toBeFocused();
          await expect(keuzes.nth(1)).toHaveAttribute("aria-pressed", "true");
          await expect(page.locator("#zoek-resultaten")).toBeVisible();
        } else await expect(page.locator("main")).toBeHidden();
        await page.keyboard.press("Escape");
        await expect(knop).toBeFocused();
        await expect(veld).toBeHidden();
        await expect(kaart).toBeVisible();
        if (desktop) expect(await page.evaluate(() => scrollY)).toBe(plek);
      });
    }
  }
}
