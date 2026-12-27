import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// #302/#2712: de lazy weerkaart toont placeholder, gevulde kaart, leegstaat en foutuitkomst; sinds #2712 zonder vaste hoogte of interne scroll.
// Deterministisch: geen echte klok, geen waitForTimeout, geen extern netwerk; de chunk wordt met een handmatige poort vastgehouden.
// Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const GEVULD = JSON.parse(readFileSync("public/data.json", "utf8")).weer; // echte weerdata: de zwaarste inhoud die de kaart toont
const LEEG = { plaats: "Haarlem", bijgewerkt: "", nu: {}, vandaag: {}, verwachting: "", waarschuwing: "", dagen: [], bronnen: [] };
// Lage viewports: de kop (.nc-head) is dan hoger dan het scherm, dus een hoogteverschil schuift het eerste feeditem.
const VIEWPORTS = { mobiel: { width: 390, height: 600 }, desktop: { width: 1280, height: 500 } };
// Lange verwachting plus waarschuwing: natuurlijke hoogte ruim boven de vaste ruimte; de kaart scrolt dan zelf.
const ZIN = "In het noorden en westen is het wisselend bewolkt met af en toe een bui, elders blijft het overwegend droog met flinke opklaringen en een matige tot vrij krachtige wind uit zuidwest. ";
const LANG = { ...GEVULD, verwachting: ZIN.repeat(6).trim(), waarschuwing: "Code oranje: zware windstoten tot 100 km/u in de kustgebieden. " + ZIN.repeat(2).trim() };
const STATEN = { gevuld: GEVULD, leeg: LEEG, lang: LANG };

async function meet(page) {
  return page.evaluate(() => {
    const wx = document.querySelector(".wx");
    const item = document.querySelector(".nc");
    const kop = document.querySelector(".nc-head");
    const top = (el) => el.offsetTop;
    return { wx: Math.round(wx.getBoundingClientRect().height * 100) / 100, ph: wx.classList.contains("wx-ph"), item: top(item), kop: Math.round(kop.getBoundingClientRect().height * 100) / 100 };
  });
}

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
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  return poort;
}

for (const [naam, viewport] of Object.entries(VIEWPORTS)) {
  for (const [staat, weer] of Object.entries(STATEN)) {
    test(`weerkaart ${naam}, ${staat}: placeholder, daarna volledige inhoud zonder interne scroll`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const poort = await open(page, weer, "ok");
      await expect(page.locator(".wx.wx-ph")).toHaveCount(1);
      poort.resolve();
      await expect(page.locator(".wx:not(.wx-ph)")).toHaveCount(1);
      if (staat === "leeg") await expect(page.locator(".wx-empty")).toBeVisible();
      else await expect(page.locator(".wx-now")).toBeVisible();
      // Geen vaste hoogte of interne scroll meer (#2712): niets wordt afgekapt, de pagina scrolt.
      const scroll = await page.locator(".wx").evaluate((el) => ({ y: getComputedStyle(el).overflowY, past: el.scrollHeight <= el.clientHeight + 1 }));
      expect(scroll).toEqual({ y: "visible", past: true });
      if (staat === "lang") {
        await expect(page.locator(".wx-text")).toContainText("zuidwest");
        await page.locator(".wx-src").scrollIntoViewIfNeeded();
        await expect(page.locator(".wx-src")).toBeVisible();
      }
    });
  }

  test(`weerkaart ${naam}, foutuitkomst: melding in plaats van de kaart`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const poort = await open(page, GEVULD, "fout");
    poort.resolve();
    await expect(page.locator(".wx.wx-ph:not([aria-busy])")).toHaveCount(1);
  });
}
