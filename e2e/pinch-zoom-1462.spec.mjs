import { test, expect } from "@playwright/test";

test("mobiele zoom op foto en navigatie laat bediening bereikbaar", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.goto("/");
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "bl multi";
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    host.innerHTML = '<div class="bl-track"><div class="bl-slide"><img alt="" src="/apple-touch-icon.png"></div></div>';
    document.body.append(host);
  });
  const track = page.locator(".bl-track").last();
  await expect(track).toBeVisible();
  for (const doel of [track, page.locator(".topbar"), page.locator(".tabs")]) {
    await expect(doel).toHaveCSS("touch-action", /pinch-zoom|manipulation/);
  }
  await expect(page.locator(".topbar")).toBeVisible();
});

test("toetsenbord bedient foto's bij vergrote viewport", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele emulatie vereist");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.goto("/");
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:100px 0 0;z-index:9999;background:white";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  const groep = page.getByRole("group", { name: "Foto's" }).last();
  await expect(groep).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  expect(await page.evaluate(() => window.visualViewport.scale)).toBe(2);
  await groep.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  await expect(groep).toBeFocused();
});

test("echt pinchgebaar vergroot foto en navigatie", async ({ page, browserName, isMobile }) => {
  test.skip(process.env.PW_PINCH_EXPERIMENT !== "1", "Experimenteel: headless Chromium verandert de schaal hier niet");
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.goto("/");
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "bl multi";
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    host.innerHTML = '<div class="bl-track"><div class="bl-slide"><img alt="" src="/apple-touch-icon.png"></div></div>';
    document.body.append(host);
  });
  const cdp = await page.context().newCDPSession(page);
  for (const doel of [page.locator(".bl-track").last(), page.locator(".topbar")]) {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await doel.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send("Input.synthesizePinchGesture", { x, y, scaleFactor: 2, relativeSpeed: 800, gestureSourceType: "touch" });
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  }
});
