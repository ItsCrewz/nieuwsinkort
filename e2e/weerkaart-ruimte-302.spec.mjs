import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// #302/#2812: de lazy weerstrook in de footer toont placeholder, gevulde strook, lege staat en foutuitkomst; één regel, nooit horizontale overflow.
// Deterministisch: geen echte klok, geen waitForTimeout, geen extern netwerk; de chunk wordt met een handmatige poort vastgehouden.
// Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const GEVULD = JSON.parse(readFileSync("public/data.json", "utf8")).weer; // echte weerdata
const VIEWPORTS = { mobiel: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
// Lange verwachting plus waarschuwing: de verwachting hoort niet in de footer, de waarschuwing wel.
const ZIN = "In het noorden en westen is het wisselend bewolkt met af en toe een bui, elders blijft het overwegend droog met flinke opklaringen en een matige tot vrij krachtige wind uit zuidwest. ";
const LANG = { ...GEVULD, verwachting: ZIN.repeat(6).trim(), waarschuwing: "Code oranje: zware windstoten tot 100 km/u in de kustgebieden." };
// Gevuld op mobiel en desktop; de lange variant alleen op mobiel, waar de strook het krapst is.
const STATEN = { gevuld: GEVULD, lang: LANG };

async function open(page, weer, chunk) {
  const poort = Promise.withResolvers();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort("blockedbyclient"));
  await page.route("**/data.json*", async (route) => {
    const r = await route.fetch();
    const d = await r.json();
    d.gegenereerd = new Date().toISOString();
    d.weer = weer;
    await route.fulfill({ response: r, json: d });
  });
  await page.route(/\/(src\/app-weer\.tsx|assets\/app-weer[^/]*\.js)(\?.*)?$/, async (route) => {
    await poort.promise;
    if (chunk === "fout") await route.abort("failed"); else await route.continue();
  });
  await page.goto("/");
  await page.locator("footer.foot .wx.wx-ph").waitFor(); // pas na het laden van de data staat het weervak er
  await page.locator("footer.foot").scrollIntoViewIfNeeded();
  return poort;
}

for (const [naam, viewport] of Object.entries(VIEWPORTS)) {
  for (const [staat, weer] of Object.entries(STATEN)) {
    if (staat === "lang" && naam !== "mobiel") continue;
    test(`weerstrook ${naam}, ${staat}: placeholder, daarna compacte strook in de footer`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const poort = await open(page, weer, "ok");
      await expect(page.locator("footer.foot .wx.wx-ph")).toHaveCount(1);
      poort.resolve();
      await expect(page.locator(".wx:not(.wx-ph)")).toHaveCount(1); // één keer, niet dubbel
      await expect(page.locator("footer.foot .wx:not(.wx-ph)")).toBeVisible();
      await expect(page.locator(".wx-nu")).toContainText("°");
      await expect(page.getByText("De dag in het kort")).toHaveCount(0);
      await expect(page.locator(".wx-text, .wx-stats, .wx-days")).toHaveCount(0);
      const m = await page.evaluate(() => ({ b: document.documentElement.scrollWidth - document.documentElement.clientWidth, h: document.querySelector(".wx").getBoundingClientRect().height }));
      expect(m.b).toBeLessThanOrEqual(0);
      // Mobiel zijn alle footerlinks minimaal 44px hoog; langere bronnamen kunnen daardoor extra afbreken.
      expect(m.h).toBeLessThan(staat === "lang" ? 400 : naam === "mobiel" ? 140 : 110);
      if (staat === "lang") {
        await expect(page.locator(".wx .alert")).toContainText("zware windstoten");
        await expect(page.locator(".wx")).not.toContainText("opklaringen");
      }
    });
  }

  test(`weerstrook ${naam}, foutuitkomst: melding in plaats van de kaart`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const poort = await open(page, GEVULD, "fout");
    poort.resolve();
    await expect(page.locator(".wx.wx-ph:not([aria-busy])")).toHaveCount(1);
  });
}
