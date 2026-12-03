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
