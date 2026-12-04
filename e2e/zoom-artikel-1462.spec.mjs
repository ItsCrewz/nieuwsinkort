import { test, expect } from "@playwright/test";

test("artikel blijft open tijdens pinch en pan bij vergroting", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "mobiele Chromium-emulatie vereist");
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00Z"));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.goto("/#/");
  await page.locator(".nc-title a").first().click();
  const artikel = page.locator("article.detail");
  await expect(artikel).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const rect = await artikel.boundingBox();
  const y = Math.max(100, Math.min(rect.y + 100, 400));
  const punten = (d) => [{ x: 180 - d, y, id: 1 }, { x: 180 + d, y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
  for (let d = 15; d <= 100; d += 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(d) });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(artikel).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 60, y: 180 }] });
  for (let x = 80; x <= 180; x += 20) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: 180 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(artikel).toBeVisible();
  await expect(artikel).not.toHaveClass(/veegt/);
});
