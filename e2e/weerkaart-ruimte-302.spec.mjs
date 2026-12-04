import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// #302: de lazy weerkaart houdt per breedte dezelfde vaste ruimte (570 px op mobiel, 580 px op desktop): placeholder, gevulde kaart, leegstaat en foutuitkomst.
// Deterministisch: geen echte klok, geen waitForTimeout, geen extern netwerk; de chunk wordt met een handmatige poort vastgehouden.
// Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const GEVULD = JSON.parse(readFileSync("public/data.json", "utf8")).weer; // echte weerdata: de zwaarste inhoud die de kaart toont
const LEEG = { plaats: "Haarlem", bijgewerkt: "", nu: {}, vandaag: {}, verwachting: "", waarschuwing: "", dagen: [], bronnen: [] };
// Lage viewports: de kop (.nc-head) is dan hoger dan het scherm, dus een hoogteverschil schuift het eerste feeditem.
const VIEWPORTS = { mobiel: { width: 390, height: 600, ruimte: 570 }, desktop: { width: 1280, height: 500, ruimte: 580 } };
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

for (const [naam, { ruimte: RUIMTE, ...viewport }] of Object.entries(VIEWPORTS)) {
  for (const [staat, weer] of Object.entries(STATEN)) {
    test(`weerkaart ${naam}, ${staat}: geen verschuiving tussen placeholder en kaart`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const poort = await open(page, weer, "ok");
      await expect(page.locator(".wx.wx-ph")).toHaveCount(1);
      const voor = await meet(page);
      expect(voor.wx, "placeholder").toBe(RUIMTE);
      poort.resolve();
      await expect(page.locator(".wx:not(.wx-ph)")).toHaveCount(1);
      if (staat === "leeg") await expect(page.locator(".wx-empty")).toBeVisible();
      else await expect(page.locator(".wx-now")).toBeVisible();
      if (staat === "lang") {
        // Geen info kwijt: de inhoud is hoger dan de kaart, de kaart scrolt en de bron onderaan is bereikbaar.
        const scroll = await page.locator(".wx").evaluate((el) => ({ binnen: el.scrollHeight > el.clientHeight, y: getComputedStyle(el).overflowY, tab: el.tabIndex }));
        expect(scroll).toEqual({ binnen: true, y: "auto", tab: 0 });
        await page.locator(".wx-src").evaluate((el) => el.scrollIntoView({ block: "end" }));
        const bron = await page.locator(".wx-src").evaluate((el) => { const k = el.closest(".wx").getBoundingClientRect(), b = el.getBoundingClientRect(); return b.bottom <= k.bottom + 0.5 && b.top >= k.top; });
        expect(bron, "bron bereikbaar door te scrollen").toBe(true);
        await expect(page.locator(".wx-text")).toContainText("zuidwest");
      }
      const na = await meet(page);
      expect(na.wx, `${staat} kaart`).toBe(RUIMTE);
      expect(na.kop, "kop blijft even hoog").toBe(voor.kop);
      expect(na.item, "eerste feeditem blijft staan").toBe(voor.item);
    });
  }

  test(`weerkaart ${naam}, foutuitkomst: zelfde ruimte als de kaart`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const poort = await open(page, GEVULD, "fout");
    const voor = await meet(page);
    poort.resolve();
    await expect(page.locator(".wx.wx-ph:not([aria-busy])")).toHaveCount(1);
    const na = await meet(page);
    expect(na.wx, "foutuitkomst").toBe(RUIMTE);
    expect(na.kop, "kop blijft even hoog").toBe(voor.kop);
    expect(na.item, "eerste feeditem blijft staan").toBe(voor.item);
  });
}

// Over alle breedtes (ook de overgangen) past de gevulde kaart binnen de vaste ruimte: placeholder en kaart zijn even hoog.
for (const width of [320, 360, 375, 430, 768, 860, 862, 1000, 1099, 1100, 1600]) {
  test(`weerkaart ${width}px: gevulde kaart even hoog als de placeholder`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    const poort = await open(page, GEVULD, "ok");
    const voor = await meet(page);
    poort.resolve();
    await expect(page.locator(".wx:not(.wx-ph)")).toHaveCount(1);
    const na = await meet(page);
    expect(na.wx).toBe(voor.wx);
    expect(na.kop).toBe(voor.kop);
    expect(na.item).toBe(voor.item);
  });
}
