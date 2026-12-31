import { test, expect } from "@playwright/test";
import { animatiesKlaar, frames, naVenster } from "./hulp.mjs";

test.describe("bronblad met aanraking", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("de greep volgt de vinger al tijdens het openen", async ({ page }) => {
    await page.goto("#/");
    await page.locator(".leesinstellingen summary").tap();
    await page.evaluate(() => document.addEventListener("animationstart", (e) => {
      if (e.animationName !== "shu") return;
      const open = e.target.getAnimations()[0];
      open.pause();
      open.currentTime = 120;
    }));
    await page.getByRole("button", { name: "Bronnen", exact: true }).tap();
    const panel = page.getByRole("dialog", { name: "Bronnen" }).locator(".sheet");
    const boven = () => panel.evaluate((el) => el.getBoundingClientRect().top);
    await expect.poll(() => panel.evaluate((el) => el.getAnimations().some((a) => a.playState === "paused"))).toBe(true);
    const begin = await boven();
    const { x, y, width, height } = await panel.locator(".grab").boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const raak = (type, dy) => cdp.send("Input.dispatchTouchEvent", {
      type, touchPoints: dy === undefined ? [] : [{ x: Math.round(x + width / 2), y: Math.round(y + height / 2 + dy) }],
    });
    await raak("touchStart", 0);
    expect(await boven()).toBeCloseTo(begin, 0);
    await raak("touchMove", 48);
    await expect.poll(boven).toBeCloseTo(begin + 48, 0);
    await naVenster(page, 110);
    await raak("touchEnd");
    await expect.poll(boven).toBeLessThan(begin);
  });

  test("de greep volgt de vinger bij opnieuw pakken tijdens het terugveren", async ({ page }) => {
    await page.goto("#/");
    await page.locator(".leesinstellingen summary").tap();
    await page.getByRole("button", { name: "Bronnen", exact: true }).tap();
    const panel = page.getByRole("dialog", { name: "Bronnen" }).locator(".sheet");
    const greep = panel.locator(".grab");
    await expect(greep).toBeVisible();
    await frames(page);
    await animatiesKlaar(page);
    const cdp = await page.context().newCDPSession(page);
    const raak = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    const midden = async () => {
      const { x, y, width, height } = await greep.boundingBox();
      return [Math.round(x + width / 2), Math.round(y + height / 2)];
    };
    const boven = () => panel.evaluate((el) => el.getBoundingClientRect().top);
    const begin = await boven();
    const [x, y] = await midden();
    await raak("touchStart", x, y);
    await raak("touchMove", x, y + 66);
    await expect.poll(boven).toBeCloseTo(begin + 66, 0);
    // Houd het terugveren halverwege vast zodat CDP op een trage machine ook nog tijd heeft om de greep te pakken.
    await panel.evaluate((el) => window.addEventListener("pointerup", () => {
      const terug = el.getAnimations().find((a) => !(a instanceof CSSAnimation));
      terug.pause();
      terug.currentTime = 20;
    }, { once: true }));
    await naVenster(page, 110);
    await raak("touchEnd");
    await frames(page);
    const halverwege = await boven();
    expect(halverwege).toBeGreaterThan(begin);
    expect(halverwege).toBeLessThan(begin + 66);
    const [x2, y2] = await midden();
    await raak("touchStart", x2, y2);
    expect(await boven()).toBeCloseTo(halverwege, 0);
    await raak("touchMove", x2, y2 + 42);
    await expect.poll(boven).toBeCloseTo(halverwege + 42, 0);
    await naVenster(page, 110);
    await raak("touchEnd");
    await animatiesKlaar(page);
    await expect.poll(boven).toBeCloseTo(begin, 0);
  });
});
