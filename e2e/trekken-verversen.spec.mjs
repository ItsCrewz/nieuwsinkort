import { test, expect } from "@playwright/test";
import { openKaartFeed } from "./hulp.mjs";

// Trekken om te verversen (#536) bestaat alleen in de optionele kaartfeed en alleen met aanraking: draait op het Pixel-project.
test("kaartfeed: trekken ververst eenmaal en werkt met verminderde beweging", async ({ page, context, isMobile }) => {
  test.skip(!isMobile, "touch-gebaar; draait op het Pixel-project");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.route("**/data.json*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.gegenereerd = new Date().toISOString();
    data.items = data.items.map((item, n) => ({ ...item, t: Date.now() - n * 1000 }));
    await route.fulfill({ response, json: data });
  });
  let verzoeken = 0;
  page.on("request", (r) => { if (new URL(r.url()).pathname === "/data.json") verzoeken++; });
  await openKaartFeed(page);
  await page.evaluate(() => { document.querySelector(".nf").scrollTop = 0; });
  const voor = verzoeken;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const box = await page.locator(".nf").boundingBox();
  const x = box.x + box.width / 2, y = box.y + 40;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 140 }] });
  await expect(page.locator(".ptr")).toContainText("Loslaten om te verversen");
  expect(await page.evaluate(() => document.getAnimations().filter((a) => (a.effect?.getTiming().duration ?? 0) > 0.01 && a.playState === "running").length)).toBe(0);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".ptr")).toContainText(/Je bent bij|Bijgewerkt om/);
  expect(verzoeken - voor).toBe(1);
  await expect(page.locator(".ptr")).not.toContainText(/Je bent bij|Bijgewerkt om/, { timeout: 5000 });
});
