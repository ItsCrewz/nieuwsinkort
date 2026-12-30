import { test, expect } from "@playwright/test";
import { animatiesKlaar, frames } from "./hulp.mjs";

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`mobiel bronblad volgt de sleepbeweging (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion });
    await page.goto("#/");
    const instellingen = page.locator(".leesinstellingen summary");
    await instellingen.click();
    const bronnen = page.getByRole("button", { name: "Bronnen", exact: true });
    await bronnen.click();
    const blad = page.getByRole("dialog", { name: "Bronnen" });
    const panel = blad.locator(".sheet");
    const greep = blad.locator(".grab");
    await expect(greep).toBeVisible();
    await animatiesKlaar(page);
    const sleep = async (afstand) => {
      const box = await greep.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + afstand, { steps: 4 });
      await expect.poll(() => panel.evaluate((el) => el.style.transform))
        .toBe(reducedMotion === "reduce" ? "" : `translateY(${afstand}px)`);
      await page.mouse.up();
    };
    await sleep(36);
    await expect(blad).toBeVisible();
    await animatiesKlaar(page);
    await sleep(108);
    await expect(blad).toHaveCount(0);
    await expect(instellingen).toBeFocused();
  });
}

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
    await raak("touchEnd");
    await animatiesKlaar(page);
    await expect.poll(boven).toBeCloseTo(begin, 0);
  });
});

test.describe("filterblad met aanraking", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  for (const colorScheme of ["light", "dark"]) {
    test(`de greep volgt de vinger, veert terug en kan sluiten (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("#/");
      await page.locator(".leesinstellingen summary").tap();
      await page.getByRole("button", { name: "Filters", exact: true }).tap();
      const blad = page.getByRole("dialog", { name: "Filters" });
      const panel = blad.locator(".sheet");
      const greep = panel.locator(".grab");
      await expect(greep).toBeVisible();
      await animatiesKlaar(page);
      const cdp = await page.context().newCDPSession(page);
      const boven = () => panel.evaluate((el) => el.getBoundingClientRect().top);
      const begin = await boven();
      async function sleep(afstand) {
        const { x, y, width, height } = await greep.boundingBox();
        const raakX = Math.round(x + width / 2), raakY = Math.round(y + height / 2);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: raakX, y: raakY }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: raakX, y: raakY + afstand }] });
        await expect.poll(boven).toBeCloseTo(begin + afstand, 0);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
      await sleep(48);
      await expect.poll(boven).toBeCloseTo(begin, 0);
      await sleep(108);
      await expect(blad).toHaveCount(0);
    });
  }
});
