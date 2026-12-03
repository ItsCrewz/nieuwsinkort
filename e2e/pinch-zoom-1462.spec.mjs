import { test, expect } from "@playwright/test";

test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined } });
test("pinch op foto en navigatie vergroot de mobiele viewport", async ({ page, browserName, isMobile }) => {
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
    const vak = await doel.boundingBox();
    await cdp.send("Input.synthesizePinchGesture", { x: vak.x + vak.width / 2, y: vak.y + vak.height / 2, scaleFactor: 1.8, relativeSpeed: 500, gestureSourceType: "touch" });
    await expect.poll(() => page.evaluate(() => window.visualViewport.scale)).toBeGreaterThan(1);
  }
});
