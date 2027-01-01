import { test, expect, devices } from "@playwright/test";
import { eersteArtikel } from "./hulp.mjs";
// View Transitions bestaan alleen in Chromium: dit bestand draait alleen in het chromium-project (playwright.config.mjs).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.overgangen = 0;
    const start = document.startViewTransition?.bind(document);
    if (start) document.startViewTransition = (...args) => { window.overgangen++; return start(...args); };
  });
});

test("artikel openen en sluiten gebruikt overgangen", async ({ page }) => {
  await page.goto("#/");
  await eersteArtikel(page).click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.overgangen)).toBe(1);
  await page.locator(".detail .back").click();
  await expect(page.locator(".detail")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.overgangen)).toBe(2);
});

test("verminderde beweging navigeert zonder overgang", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("#/");
  await eersteArtikel(page).click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await page.locator(".detail .back").click();
  await expect(page.locator(".detail")).toHaveCount(0);
  expect(await page.evaluate(() => window.overgangen)).toBe(0);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().duration > 0.01).length)).toBe(0);
});

test("eerste keer openen met vertraagde detail-chunk geeft geen lege snapshot", async ({ page }) => {
  await page.route(/\/(src\/detail\.tsx|assets\/detail-[^/]*\.js)(\?.*)?$/, async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    window.legeSnapshot = null;
    document.startViewTransition = (cb) => start(async () => {
      await cb();
      window.legeSnapshot = !document.querySelector(".detail .d-title");
    });
  });
  await page.goto("#/");
  await expect(eersteArtikel(page)).toBeVisible();
  await eersteArtikel(page).click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  expect(await page.evaluate(() => window.legeSnapshot)).toBe(false);
});

test("sluiten via browser-terug eindigt in het overzicht met overgang", async ({ page }) => {
  await page.goto("#/");
  await eersteArtikel(page).click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".detail")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
  await expect(eersteArtikel(page)).toBeVisible();
  expect(await page.evaluate(() => window.overgangen)).toBe(2);
});

test("terugvegen klapt het artikel in met precies één overgang", async ({ browser, baseURL }) => {
  const { defaultBrowserType: _d, ...iphone } = devices["iPhone 15"];
  const context = await browser.newContext({ ...iphone, baseURL });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.overgangen = 0;
    const start = document.startViewTransition?.bind(document);
    if (start) document.startViewTransition = (...args) => { window.overgangen++; return start(...args); };
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
  await page.goto("#/");
  await eersteArtikel(page).click();
  await expect(page.locator("article.detail .d-lead").first()).toBeVisible();
  expect(await page.evaluate(() => window.overgangen)).toBe(1);
  // pas vegen als het startpunt echt op het artikel ligt (de intree-animatie is klaar); anders negeert de hook de aanraking
  let y = 0;
  await expect.poll(async () => {
    const b = await page.locator("article.detail .d-lead").first().boundingBox();
    y = Math.round(b.y + Math.min(b.height / 2, 12));
    return page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest("article.detail"), [60, y]);
  }).toBe(true);
  const cdp = await context.newCDPSession(page);
  const punt = (i) => [{ x: 60 + (240 * i) / 8, y: y + (10 * i) / 8 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punt(0) });
  for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punt(i) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("article.detail")).toHaveCount(0);
  await expect(eersteArtikel(page)).toBeVisible();
  expect(await page.evaluate(() => window.overgangen)).toBe(2);
  await context.close();
});
