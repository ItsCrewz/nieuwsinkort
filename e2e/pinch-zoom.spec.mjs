import { test, expect } from "@playwright/test";

test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined } });

test("pinch op geopende videofeed en negatieve touch-actioncontrole", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  const tijd = Date.parse("2026-01-15T12:00:00Z");
  const items = Array.from({ length: 3 }, (_, n) => ({ titel: `Testfilmpje ${n}`, ai: "", bron: "Dumpert", href: `https://www.dumpert.nl/item/${n}_abc`, embed: `https://media.test/${n}.mp4`, thumb: "", populariteit: "1 views", tijd: "12:00", soort: "short", t: tijd - n * 60000 }));
  await page.route("**/data.json*", (route) => route.fulfill({ json: { gegenereerd: new Date(tijd).toISOString(), datum: "15 januari 2026", dag_samenvatting: "", weer: {}, items: [], dumpert: items, filmpjes: [] } }));
  await page.goto("/#/dumpert");
  await page.locator(".vcard-open").first().tap();
  const feed = page.locator(".feed");
  await expect(feed).toBeVisible();
  if (process.env.PINCH_ZONDER_FIX === "1") await feed.evaluate((el) => { el.style.touchAction = "pan-y"; });
  const cdp = await page.context().newCDPSession(page);
  async function pinch() {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await feed.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const punten = (d) => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
    for (let d = 15; d <= 100; d += 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(d) });
    const tijdens = await page.evaluate(() => visualViewport.scale);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return { tijdens, na: await page.evaluate(() => visualViewport.scale) };
  }
  const zoom = await pinch();
  expect(zoom.tijdens).toBeGreaterThan(1);
  expect(zoom.na).toBeGreaterThan(1);
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  const scroller = page.locator(".feed-scroll");
  const viewport = await page.evaluate(() => ({ width: visualViewport.width, height: visualViewport.height }));
  const x = viewport.width / 2;
  const y = viewport.height * 0.8;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let d = 30; d <= viewport.height * 0.65; d += 10) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - d }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await feed.evaluate((el) => { el.style.touchAction = "pan-y"; });
  expect(await pinch()).toEqual({ tijdens: 1, na: 1 });
});
