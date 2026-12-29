import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const film = JSON.parse(readFileSync(new URL("../tests/regressie/fixtures/video-miniatuur-790.json", import.meta.url), "utf8"));
const youtube = "https://www.youtube-nocookie.com";

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.route(`${youtube}/embed/**`, (route) => route.fulfill({ contentType: "text/html", body: "<button>Afspelen</button>" }));
  await page.route("**/data.json*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.gegenereerd = new Date().toISOString();
    data.filmpjes = [{ ...film, soort: "short", t: Date.now() }];
    await route.fulfill({ response, json: data });
  });
});

for (const breedte of [390, 1440]) {
  const touch = breedte === 390;
  test.describe(`${breedte} px`, () => {
    test.use({ viewport: { width: breedte, height: 900 }, hasTouch: touch });

    for (const thema of ["light", "dark"]) {
      test(`speelt op de site af in thema ${thema}`, async ({ page }) => {
        await page.addInitScript((keuze) => localStorage.setItem("nieuwsinkort-thema", keuze), thema);
        const aanvragen = [];
        const popups = [];
        page.on("request", (r) => { if (r.url().startsWith(`${youtube}/embed/`)) aanvragen.push(r); });
        page.on("popup", (p) => popups.push(p));
        await page.goto("/#/filmpjes");
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        const knop = page.getByRole("button", { name: `Speel af: ${film.titel}`, exact: true });
        await expect(knop).toBeVisible();
        const speler = page.locator(`iframe[src^="${youtube}/embed/"]`);
        await expect(speler).toHaveCount(0);
        expect(aanvragen).toHaveLength(0);
        if (touch) await knop.tap();
        else await knop.press("Enter");
        await expect(speler).toBeVisible();
        await expect.poll(() => aanvragen.length).toBe(1);
        expect(popups).toHaveLength(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(breedte);

        if (!touch) {
          await expect(speler).toBeFocused();
          const dialoog = page.getByRole("dialog", { name: film.titel });
          await dialoog.getByRole("button", { name: "Sluiten" }).focus();
          await page.keyboard.press("Escape");
          await expect(dialoog).toHaveCount(0);
          await expect(knop).toBeFocused();
        }
      });
    }
  });
}

test("videolink wacht op toestemming en geeft bij een YouTube-fout een terugvallink", async ({ page }) => {
  await page.goto("/#/filmpjes/yt-Q43HA26tzlY");
  const dialoog = page.getByRole("dialog", { name: film.titel });
  await expect(dialoog.getByText(/Na je klik maakt de YouTube-speler verbinding/)).toBeVisible();
  await expect(dialoog.locator("iframe")).toHaveCount(0);
  await dialoog.getByRole("button", { name: `Speel af: ${film.titel}` }).click();
  const iframe = dialoog.locator("iframe");
  await expect(iframe).toBeFocused();
  await iframe.evaluate((el, origin) => {
    window.dispatchEvent(new MessageEvent("message", {
      origin, source: el.contentWindow, data: JSON.stringify({ event: "onError", info: 101 }),
    }));
  }, youtube);
  const link = dialoog.getByRole("link", { name: "Bekijk op YouTube" });
  await expect(link).toHaveAttribute("href", film.href);
  await expect(link).toBeFocused();
  await dialoog.getByRole("button", { name: "Sluiten" }).click();
  await expect(page).toHaveURL(/#\/filmpjes$/);
});
