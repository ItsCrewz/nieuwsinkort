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
            const halfBoven = 406;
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
            await expect.poll(() => dimming(scherm)).toBeLessThan(1);

            await paneel.locator(".sh-body").evaluate((el) => { el.scrollTop = 0; });
            await sluit.focus();
            await page.keyboard.press("Shift+Tab");
            const laatste = paneel.locator(".sh-body").locator(":focus");
            await expect(laatste).toBeInViewport({ ratio: 0.95 });
            await expect.poll(() => laatste.evaluate((el) => {
              const knop = el.getBoundingClientRect();
              const lijst = el.closest(".sh-body").getBoundingClientRect();
              return knop.top >= lijst.top && knop.bottom <= lijst.bottom + 1;
            })).toBe(true);
            await page.keyboard.press("Tab");
            await expect(sluit).toBeFocused();

            await sleep(page, kop, -afstand);
            await page.mouse.up();
            await expect(paneel).not.toHaveClass(/\bhalf\b/);
            await expect.poll(() => boven(paneel)).toBeCloseTo(hoog, 0);
            await expect.poll(() => paneel.evaluate((el) => el.style.getPropertyValue("--sh-trek"))).toBe("");

            if (reducedMotion === "reduce") {
              await sleep(page, kop, 620 - hoog);
              expect(await boven(paneel)).toBe(hoog);
              await naVenster(page, 110);
              await page.mouse.up();
              await expect(blad).toHaveCount(0);
              await expect(instellingen(page)).toBeFocused();
              continue;
            }
          }
          await sluit.click();
          await expect(blad).toHaveCount(0);
          await expect(instellingen(page)).toBeFocused();
        }
      });
    }
  }
}

test("het korte filterblad bij Filmpjes opent op inhoudshoogte en slaat de tussenstand over", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("#/filmpjes");
  await page.locator("button.fpill").first().click();
  const blad = page.getByRole("dialog", { name: "Filters" });
  const paneel = blad.locator(".sheet");
  await expect(blad.getByRole("heading", { name: "Tijd", exact: true })).toBeVisible();
  await expect(blad.getByRole("heading", { name: "Regio", exact: true })).toHaveCount(0);
  await animatiesKlaar(page);
  const hoog = await boven(paneel);
  expect(hoog).toBeGreaterThan(406);
  await sleep(page, paneel.locator(".sh-title"), 18);
  await naVenster(page, 110);
  await page.mouse.up();
  await expect.poll(() => boven(paneel)).toBeCloseTo(hoog, 0);
  await expect(paneel).not.toHaveClass(/\bhalf\b/);
});

for (const tekst of [100, 150]) {
  test(`Bronnen houdt op 320×568 bij ${tekst}% tekst ruimte voor de lijst`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route("**/bronnen.json", (route) => route.abort());
    await page.goto("#/");
    await page.evaluate((grootte) => { document.documentElement.style.fontSize = `${grootte}%`; }, tekst);
    const blad = await open(page, "Bronnen");
    await expect(blad.getByRole("alert")).toBeVisible();
    const paneel = blad.locator(".sheet");
    const hoog = await boven(paneel);
    const kop = paneel.locator(".sh-title");
    await sleep(page, kop, tekst === 100 ? 135 : 30);
    await naVenster(page, 110);
    await page.mouse.up();
    const lijst = paneel.locator(".sh-body");
    if (tekst === 100) {
      await expect(paneel).toHaveClass(/\bhalf\b/);
      expect((await lijst.boundingBox()).height).toBeGreaterThanOrEqual(112);
      expect(await boven(paneel)).toBeLessThan(284);
    } else {
      await expect.poll(() => boven(paneel)).toBeCloseTo(hoog, 0);
      await expect(paneel).not.toHaveClass(/\bhalf\b/);
    }
    expect(await lijst.evaluate((el) => {
      el.scrollTop = 100;
      return el.scrollTop;
    })).toBeGreaterThan(0);
  });
}

test.describe("aanraking op het mobiele blad", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test("een tik tijdens het openen laat het blad open", async ({ page }) => {
    await page.goto("#/");
    await instellingen(page).tap();
    await page.evaluate(() => document.addEventListener("animationstart", (e) => {
      if (e.animationName !== "shu") return;
      const open = e.target.getAnimations()[0];
      open.pause();
      for (let tijd = 0; tijd <= 240; tijd += 4) {
        open.currentTime = tijd;
        if (e.target.getBoundingClientRect().top < 700) break;
      }
    }));
    await page.getByRole("button", { name: "Bronnen", exact: true }).tap();
    const paneel = page.getByRole("dialog", { name: "Bronnen" }).locator(".sheet");
    await expect.poll(() => paneel.evaluate((el) => el.getAnimations().some((a) => a.playState === "paused"))).toBe(true);
    expect(await boven(paneel)).toBeGreaterThan(600);
    const { x, y, width, height } = await paneel.locator(".grab").boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    expect(await paneel.evaluate((el) => el.getAnimations().map((a) => a.animationName))).toEqual(["shu"]);
    await paneel.evaluate((el) => el.getAnimations()[0].play());
    await expect.poll(() => boven(paneel)).toBeLessThan(406);
    await expect(paneel).not.toHaveClass(/\bhalf\b/);
  });

  for (const naam of ["Bronnen", "Filters"]) {
    test(`${naam}: aanraking scrolt de lijst en kan het blad dichtvegen`, async ({ page }) => {
      await page.goto("#/");
      const blad = await open(page, naam);
      const paneel = blad.locator(".sheet");
      const kop = paneel.locator(".sh-title");
      const body = blad.locator(".sh-body");
      const cdp = await page.context().newCDPSession(page);
      const raak = (type, x, y) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: x === undefined ? [] : [{ x, y }],
      });
      await sleep(page, kop, 406 - await boven(paneel));
      await naVenster(page, 110);
      await page.mouse.up();
      await expect(paneel).toHaveClass(/\bhalf\b/);

      const lijst = await body.boundingBox();
      const y = Math.round(lijst.y + lijst.height / 2);
      await raak("touchStart", 100, y);
      await raak("touchMove", 100, y - 80);
      await raak("touchMove", 100, y - 120);
      await raak("touchEnd");
      await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await boven(paneel)).toBe(406);

      const onder = await body.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      const kopY = Math.round(await boven(kop)) + 8;
      await raak("touchStart", 60, kopY);
      expect(await body.evaluate((el) => el.scrollTop)).toBe(onder);
      await raak("touchEnd");
      await expect(paneel).toHaveClass(/\bhalf\b/);
      expect(await body.evaluate((el) => el.scrollTop)).toBe(onder);

      await raak("touchStart", 60, kopY);
      await raak("touchMove", 60, kopY - 55);
      await expect.poll(() => boven(paneel)).toBeCloseTo(351, 0);
      await raak("touchCancel");
      await expect(paneel).toHaveClass(/\bhalf\b/);
      expect(await body.evaluate((el) => el.scrollTop)).toBe(onder);

      await raak("touchStart", 60, kopY);
      await raak("touchMove", 60, kopY + 18);
      await expect.poll(() => boven(paneel)).toBeCloseTo(424, 0);
      await naVenster(page, 110);
      await raak("touchEnd");
      await expect(paneel).toHaveClass(/\bhalf\b/);
      expect(await body.evaluate((el) => el.scrollTop)).toBe(onder);

      // De veeg blijft ruim boven de sluitdrempel voor een langzame trek.
      await raak("touchStart", 60, kopY);
      await raak("touchMove", 60, kopY + 64);
      await raak("touchEnd");
      await expect(blad).toHaveCount(0);
    });
  }

  test("een langzame diepe trek sluit zonder sprong", async ({ page }) => {
    await page.goto("#/");
    const blad = await open(page, "Bronnen");
    const paneel = blad.locator(".sheet");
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
