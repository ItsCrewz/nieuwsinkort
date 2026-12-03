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

test("viewport en gebaren laten zoomen op foto's en navigatie toe", async ({ page }) => {
  await bereidVoor(page);
  const viewport = page.locator('meta[name="viewport"]');
  await expect(viewport).toHaveCount(1);
  const inhoud = (await viewport.getAttribute("content")).toLowerCase();
  expect(inhoud).not.toMatch(/user-scalable\s*=\s*(no|0)/);
  expect(inhoud).not.toMatch(/maximum-scale\s*=\s*1(?:\.0*)?(?:\s*,|\s*$)/);
  for (const selector of ["#zoom-test .bl-track", ".topbar", ".tabs"]) {
    const doel = page.locator(selector).first();
    const acties = await doel.evaluate((el) => {
      const gevonden = [];
      for (let node = el; node; node = node.parentElement) gevonden.push(getComputedStyle(node).touchAction);
      return gevonden;
    });
    expect(acties).not.toContain("none");
    await page.evaluate(() => {
      window.geblokkeerdeGebaren = [];
      const origineel = Event.prototype.preventDefault;
      Event.prototype.preventDefault = function () {
        if (/^(touch|gesture)/.test(this.type)) window.geblokkeerdeGebaren.push(this.type);
        return origineel.call(this);
      };
    });
    const box = await doel.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const punten = (d) => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punten(10)[0]] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(30) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) await doel.dispatchEvent(type, { bubbles: true, cancelable: true });
    expect(await page.evaluate(() => window.geblokkeerdeGebaren)).toEqual([]);
    await cdp.detach();
  }
});

test("één vinger en toetsen blijven foto's wisselen", async ({ page }) => {
  await bereidVoor(page);
  const track = page.locator("#zoom-test .bl-track");
  const box = await track.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const y = Math.round(box.y + box.height / 2);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.8, y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * (0.8 - 0.06 * i), y }] }); await page.waitForTimeout(20); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(1);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  await track.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(0);
  await cdp.detach();
});
