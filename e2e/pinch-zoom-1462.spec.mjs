import { test, expect } from "@playwright/test";

test("mobiele zoom op foto en navigatie laat bediening bereikbaar", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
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
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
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
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  await expect(groep).toBeFocused();
});

test("echt pinchgebaar vergroot foto en navigatie", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  await expect(page.getByRole("group", { name: "Foto's" }).last()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  for (const doel of [page.locator(".bl-track").last(), page.locator(".topbar"), page.locator(".tabs")]) {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await doel.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const points = (distance) => [{ x: x - distance, y, id: 1 }, { x: x + distance, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(10) });
    for (let distance = 15; distance <= 100; distance += 5) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(distance) });
    }
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await page.locator(".bl-track").last().focus();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  const box = await page.locator(".bl-track").last().boundingBox();
  const y = box.y + box.height / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.8, y }] });
  for (let d = 30; d <= 240; d += 30) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.8 - d, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
});

// OPEN #1462: nulmeting blijft op foto 1; herhaalde pogingen waren wisselvallig.
test.skip("reproductie: fotoveeg bij behouden pinchvergroting", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  await expect(page.getByRole("group", { name: "Foto's" }).last()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  for (const doel of [page.locator(".bl-track").last(), page.locator(".topbar"), page.locator(".tabs")]) {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await doel.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const points = (distance) => [{ x: x - distance, y, id: 1 }, { x: x + distance, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(10) });
    for (let distance = 15; distance <= 100; distance += 5) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(distance) });
    }
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await page.locator(".bl-track").last().focus();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  // Een nieuwe veeg begint terwijl de echte pinchvergroting nog actief is.
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  const box = await page.locator(".bl-track").last().boundingBox();
  const viewport = await page.evaluate(() => ({ width: visualViewport.width, height: visualViewport.height, scale: visualViewport.scale, x: visualViewport.offsetLeft, y: visualViewport.offsetTop }));
  const x = (Math.min(box.x + box.width, viewport.x + viewport.width) - viewport.x) * viewport.scale - 20;
  const y = (Math.max(box.y, viewport.y) + 30 - viewport.y) * viewport.scale;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let d = 10; d <= 120; d += 10) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - d, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
});
