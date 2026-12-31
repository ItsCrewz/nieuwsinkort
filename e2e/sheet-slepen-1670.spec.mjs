import { expect, test } from "@playwright/test";
import { animatiesKlaar, naVenster } from "./hulp.mjs";

const instellingen = (page) => page.locator(".leesinstellingen summary");

async function open(page, naam, toets = false) {
  const menu = instellingen(page);
  const knop = page.getByRole("button", { name: naam, exact: true });
  if (toets) {
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    if (naam === "Filters") await page.keyboard.press("Tab");
    await expect(knop).toBeFocused();
    await page.keyboard.press("Enter");
  } else {
    await menu.click();
    await knop.click();
  }
  const blad = page.getByRole("dialog", { name: naam });
  await expect(blad).toBeVisible();
  await animatiesKlaar(page);
  return blad;
}

const boven = (loc) => loc.evaluate((el) => el.getBoundingClientRect().top);
const dimming = (loc) => loc.evaluate((el) => Number(getComputedStyle(el).opacity));

async function sleep(page, kop, dy) {
  const { x, y, width, height } = await kop.boundingBox();
  const mx = x + width / 2, my = y + height / 2;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  await page.mouse.move(mx, my + dy, { steps: 4 });
}

for (const width of [375, 768, 1280]) {
  for (const colorScheme of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`Bronnen en Filters op ${width}px, ${colorScheme}, ${reducedMotion}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 812 });
        await page.emulateMedia({ colorScheme, reducedMotion });
        await page.addInitScript((theme) => localStorage.setItem("nieuwsinkort-thema", theme), colorScheme);
        await page.goto("#/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        for (const naam of ["Bronnen", "Filters"]) {
          const blad = await open(page, naam, true);
          const paneel = blad.locator(".sheet"), scherm = blad.locator(".scrim");
          const sluit = paneel.getByRole("button", { name: `Sluit ${naam.toLowerCase()}` });
          await expect(sluit).toBeFocused();
          await page.keyboard.press("Shift+Tab");
          await expect(paneel.locator(":focus")).toHaveCount(1);
          await page.keyboard.press("Tab");
          await expect(sluit).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(blad).toHaveCount(0);
          await expect(page.getByRole("button", { name: naam, exact: true })).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(instellingen(page)).toBeFocused();

          await open(page, naam);
          const hoog = await boven(paneel);
          const kop = paneel.locator(".sh-title");
          if (width > 640) {
            await expect(paneel.locator(".grab")).toBeHidden();
            await sleep(page, kop, 100);
            await page.mouse.up();
            expect(await boven(paneel)).toBe(hoog);
            expect(await dimming(scherm)).toBe(1);
          } else {
            const halfBoven = 812 - Math.min((812 - hoog) * 0.75, 406);
            const afstand = halfBoven - hoog;
            expect(afstand).toBeGreaterThan(30);
            await sleep(page, kop, afstand);
            if (reducedMotion === "reduce") {
              expect(await boven(paneel)).toBe(hoog);
              expect(await dimming(scherm)).toBe(1);
            } else {
              await expect.poll(async () => Math.abs(await boven(paneel) - halfBoven)).toBeLessThan(1.5);
              expect(await dimming(scherm)).toBeCloseTo(1 - afstand / (812 - hoog), 2);
            }
            await naVenster(page, 110);
            await page.mouse.up();
            await expect.poll(() => boven(paneel)).toBeCloseTo(halfBoven, 0);
            await expect(paneel).toHaveClass(/\bhalf\b/);
            expect(await dimming(scherm)).toBeLessThan(1);

            await sleep(page, kop, -afstand);
            await page.mouse.up();
            await expect(paneel).not.toHaveClass(/\bhalf\b/);
            await expect.poll(() => boven(paneel)).toBeCloseTo(hoog, 0);
          }
          await sluit.click();
          await expect(blad).toHaveCount(0);
          await expect(instellingen(page)).toBeFocused();
        }
      });
    }
  }
}

test.describe("aanraking op het mobiele blad", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test("lijst scrollt, een snelle veeg en een langzame diepe trek sluiten", async ({ page }) => {
    await page.goto("#/");
    const blad = await open(page, "Bronnen");
    const paneel = blad.locator(".sheet");
    const body = blad.locator(".sh-body");
    const cdp = await page.context().newCDPSession(page);
    const raak = (type, x, y) => cdp.send("Input.dispatchTouchEvent", {
      type, touchPoints: x === undefined ? [] : [{ x, y }],
    });
    const hoog = await boven(paneel);
    const lijst = await body.boundingBox();
    const y = Math.round(lijst.y + lijst.height / 2);
    await raak("touchStart", 100, y);
    await raak("touchMove", 100, y - 80);
    await raak("touchMove", 100, y - 120);
    await raak("touchEnd");
    await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await boven(paneel)).toBe(hoog);

    // Korte, snelle veeg sluit al voor het dichtstbijzijnde anker kan veranderen.
    const kop = Math.round(await boven(blad.getByRole("heading", { name: "Bronnen" }))) + 8;
    await raak("touchStart", 60, kop);
    await raak("touchMove", 60, kop + 64);
    await raak("touchEnd");
    await expect(blad).toHaveCount(0);

    await open(page, "Bronnen");
    const start = await boven(paneel);
    await sleep(page, paneel.locator(".sh-title"), 620 - start);
    await expect.poll(() => boven(paneel)).toBeCloseTo(620, 0);
    const opacity = await dimming(blad.locator(".scrim"));
    await naVenster(page, 110);
    await paneel.evaluate((el) => el.addEventListener("animationstart", (e) => {
      if (e.animationName !== "shd") return;
      for (const a of [...el.getAnimations(), ...el.previousElementSibling.getAnimations()]) {
        a.pause();
        a.currentTime = 0;
      }
    }));
    await page.mouse.up();
    await expect.poll(() => paneel.evaluate((el) => el.getAnimations().some((a) => a.playState === "paused"))).toBe(true);
    expect(await boven(paneel)).toBeCloseTo(620, 0);
    expect(await dimming(blad.locator(".scrim"))).toBeCloseTo(opacity, 2);
    await expect(blad).toHaveCount(0);
  });
});
