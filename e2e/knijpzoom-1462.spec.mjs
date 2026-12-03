import { test, expect, devices } from "@playwright/test";
import fixture from "../tests/regressie/fixtures/fotocarrousel-721.json" with { type: "json" };

// CDP levert echte aanraakgebaren aan de mobiele Chromium-renderer.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "mobiele Chromium-emulatie"); });
const { defaultBrowserType: _browser, ...mobiel } = devices["Pixel 7"];
test.use({ ...mobiel, launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

async function bereidVoor(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.goto("#/");
  await page.evaluate(async (urls) => {
    const React = (await import("/node_modules/.vite/deps/react.js")).default;
    const { createRoot } = (await import("/node_modules/.vite/deps/react-dom_client.js")).default;
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.id = "zoom-test";
    host.className = "nc-in";
    host.style.cssText = "position:fixed;top:200px;left:0;width:100%;height:250px;z-index:30;background:white";
    document.body.append(host);
    createRoot(host).render(React.createElement(Beelden, { urls }));
  }, fixture.oorspronkelijk);
  await expect(page.locator("#zoom-test .bl-track")).toBeVisible();
}

async function knijp(page, selector, factor) {
  const box = await page.locator(selector).last().boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  const start = factor > 1 ? 20 : 80, einde = start * factor;
  const punten = (afstand) => [{ x: x - afstand, y, id: 1 }, { x: x + afstand, y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punten(start)[0]] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(start) });
  for (let i = 1; i <= 10; i++) {
    await page.waitForTimeout(30);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(start + (einde - start) * i / 10) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

for (const selector of ["#zoom-test .bl-track", ".topbar", ".tabs"]) {
  test(`knijpen vanaf ${selector} vergroot en verkleint de pagina`, async ({ page }) => {
    await bereidVoor(page);
    await knijp(page, selector, 2);
    await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1.2);
    await knijp(page, selector, 0.5);
    await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeLessThan(1.1);
  });
}

test("één vinger en toetsen blijven foto's wisselen", async ({ page }) => {
  await bereidVoor(page);
  const track = page.locator("#zoom-test .bl-track");
  const box = await track.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const y = Math.round(box.y + box.height / 2);
  await cdp.send("Input.synthesizeScrollGesture", { x: Math.round(box.x + box.width * 0.8), y, xDistance: -Math.round(box.width * 0.7), yDistance: 0, speed: 500, gestureSourceType: "touch" });
  await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(1);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  await track.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(0);
  await cdp.detach();
});
