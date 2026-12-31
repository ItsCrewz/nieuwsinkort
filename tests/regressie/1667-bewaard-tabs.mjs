import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

// #1667: op Bewaard stond Home als actieve rubriek gemarkeerd.
const fixture = JSON.parse(readFileSync(new URL("../fixtures/1469-meting/data.json", import.meta.url), "utf8"));
const MAP = process.env.BEWAARD_SCREENSHOTS;

test.describe("regressie #1667: geen rubriek op Bewaard", () => {
  test.beforeEach(async ({ page }) => {
    const nu = Date.now();
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    await page.route("**/data.json**", (r) => r.fulfill({ json: {
      ...fixture, datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(),
      items: fixture.items.map((item, i) => ({ ...item, geverifieerd: true, punten: item.punten ?? [], t: nu - i * 1000 })), filmpjes: [], dumpert: [],
    } }));
  });

  for (const [breedte, thema, beweging] of [[375, "light", "reduce"], [375, "dark", "no-preference"], [768, "light", "no-preference"], [768, "dark", "reduce"], [1280, "light", "reduce"], [1280, "dark", "no-preference"]]) {
    test(`${breedte}px ${thema} ${beweging}`, async ({ page, isMobile }) => {
      test.skip(isMobile, "Breedtes worden hier zelf gezet.");
      await page.setViewportSize({ width: breedte, height: 900 });
      await page.emulateMedia({ colorScheme: thema, reducedMotion: beweging });
      await page.addInitScript((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
      const tabs = page.getByRole("tablist", { name: "Rubrieken" });
      const gekozen = tabs.locator('[aria-selected="true"]');
      const home = tabs.getByRole("tab", { name: "Home", exact: true });
      const bewaard = page.getByRole("heading", { name: "Bewaard voor later", level: 1 });
      const geenRubriek = async () => {
        await expect(bewaard).toBeVisible();
        await expect(home).toBeVisible();
        await expect(gekozen).toHaveCount(0);
        await expect(tabs.locator('[tabindex="0"]')).toHaveCount(1);
        await expect(page.locator(".seg-ind")).toHaveCount(0);
        await expect(page.getByRole("tabpanel")).toHaveCount(0);
      };

      await page.goto("/#/bewaard");
      await geenRubriek();
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      if (MAP) await page.screenshot({ path: `${MAP}/${breedte}-${thema}.png` });
      // Toetsenbord: Home blijft bereikbaar en Enter gaat naar Home.
      await home.focus();
      await page.keyboard.press("Enter");
      await expect(home).toHaveAttribute("aria-selected", "true");
      await expect(bewaard).toHaveCount(0);

      // Ondernavigatie opent Bewaard zonder de hash te wijzigen; de eigen rubriektab brengt je terug.
      const nav = page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard", exact: true });
      if (await nav.isVisible()) {
        for (const naam of ["Home", "Sport"]) {
          const tab = tabs.getByRole("tab", { name: naam, exact: true });
          await tab.click();
          await expect(tab).toHaveAttribute("aria-selected", "true");
          await nav.click();
          await geenRubriek();
          await tab.focus();
          await page.keyboard.press("Enter");
          await expect(tab).toHaveAttribute("aria-selected", "true");
          await expect(bewaard).toHaveCount(0);
        }
      }
    });
  }

  test("directe link naar een bewaard bericht dat niet meer in het nieuws staat", async ({ page }) => {
    await page.goto("/#/");
    const held = page.locator(".redactie :is(.held,.held-tekst)");
    await held.locator(".bewaar").click();
    const id = (await held.locator("a.verhaal-link").getAttribute("href")).match(/\/bericht\/[^/]+\/([^-]+)/)[1];
    const kop = await page.evaluate(() => JSON.parse(localStorage.getItem("nieuwsinkort-bewaard-v3"))[0].item.kop);
    await page.route("**/data.json**", (r) => r.fulfill({ json: {
      datum: new Date().toISOString().slice(0, 10), gegenereerd: new Date().toISOString(), dag_samenvatting: "", items: fixture.items.filter((x) => x.kop !== kop).map((x) => ({ ...x, punten: x.punten ?? [], t: Date.now() })), filmpjes: [], dumpert: [],
    } }));
    await page.goto("about:blank");
    await page.goto(`/#/bericht/${id}`);
    const tabs = page.getByRole("tablist", { name: "Rubrieken" });
    await expect(page.locator(".redactie .detail h1")).toBeVisible();
    await expect(tabs.getByRole("tab", { name: "Home", exact: true })).toBeVisible();
    await expect(tabs.locator('[aria-selected="true"]')).toHaveCount(0);
  });
});
