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
  // Vang elke tijdelijke veeg op: de klasse `veegt` mag nooit verschijnen terwijl de pagina vergroot is.
  await page.evaluate(() => {
    window.__veegt = 0;
    new MutationObserver(() => { if (document.querySelector("article.detail.veegt")) window.__veegt++; })
      .observe(document.querySelector("article.detail"), { attributes: true, attributeFilter: ["class"] });
  });
  // Pan meerdere keren naar rechts tot de visuele viewport de linkerrand raakt; daar levert de browser de aanraakbeweging volledig door.
  for (let ronde = 0; ronde < 4; ronde++) {
    // Begin op lopende tekst (kop of lead): knoppen en links starten bewust geen veeg.
    const py = await page.evaluate(() => {
      for (let y = 20; y < 390; y += 10) if (document.elementFromPoint(40, y)?.closest("article.detail .d-title, article.detail .d-lead")) return y;
      return 0;
    });
    if (!py) break; // artikel is al weg: de asserties hieronder melden dat
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 40, y: py }] });
    for (let x = 60; x <= 400; x += 20) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: py }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.__veegt)).toBe(0);
  await expect(artikel).toBeVisible();
  await expect(artikel).not.toHaveClass(/veegt/);
});
