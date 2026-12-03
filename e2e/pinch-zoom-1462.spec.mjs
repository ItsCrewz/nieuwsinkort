import { test, expect } from "@playwright/test";
import fixture from "../tests/regressie/fixtures/fotocarrousel-721.json" with { type: "json" };

test("mobiele zoom op foto en navigatie laat bediening bereikbaar", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.goto("/");
  await page.evaluate(async (urls) => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const { createRoot } = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    document.body.append(host);
    createRoot(host).render(React.createElement(Beelden, { urls }));
  }, fixture.oorspronkelijk);
  const track = page.locator(".bl-track").last();
  await expect(track).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  for (const doel of [track, page.locator(".topbar")]) {
    await cdp.send("Emulation.resetPageScaleFactor");
    const box = await doel.boundingBox();
    await cdp.send("Input.synthesizePinchGesture", { x: box.x + box.width / 2, y: box.y + box.height / 2, scaleFactor: 1.5, relativeSpeed: 800, gestureSourceType: "touch" });
    await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  }
  await track.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(1);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Vorige foto" }).last()).toBeFocused();
});
