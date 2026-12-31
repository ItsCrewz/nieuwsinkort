import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const bewaard = JSON.parse(readFileSync(new URL("../tests/fixtures/1669-bewaard-cbs.json", import.meta.url), "utf8"));
const vermelding = "Bron: CBS (Centraal Bureau voor de Statistiek), CC BY 4.0. De tekst is bewerkt door Nieuws in Kort.";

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
        for (let i = 0; i < 30 && !(await artikel.evaluate((el) => el === document.activeElement)); i++) {
          await page.keyboard.press("Tab");
        }
        await expect(artikel).toBeFocused();
        await page.keyboard.press("Enter");
        const bronnen = page.locator("#artikel-bronnen");
        await expect(bronnen).toBeVisible();
        await expect(bronnen).toContainText(vermelding);
      });
    }
  }
}

for (const offline of [false, true]) {
  test(`CBS-bronvermelding in een gewoon artikel (${offline ? "offlinekopie" : "oud netwerkantwoord"})`, async ({ page }) => {
    const gegenereerd = `${bewaard.dag}T12:00:00Z`;
    const data = { datum: bewaard.dag, gegenereerd, items: [bewaard.item], filmpjes: [] };
    await page.clock.setFixedTime(new Date(gegenereerd));
    if (offline) await page.addInitScript((dagdata) => {
      localStorage.setItem("nieuwsinkort-laatste-data", JSON.stringify({ tijd: Date.now(), data: dagdata }));
    }, data);
    await page.route(/^(?!http:\/\/127\.0\.0\.1:).*$/, (route) => route.abort());
    await page.route("**/data.json", (route) => offline ? route.fulfill({ status: 503 }) : route.fulfill({ json: data }));
    await page.goto(`/#/bericht/${bewaard.item.id}`);
    const bronnen = page.locator("#artikel-bronnen");
    await expect(bronnen).toBeVisible();
    await expect(bronnen).toContainText(vermelding);
  });
}
