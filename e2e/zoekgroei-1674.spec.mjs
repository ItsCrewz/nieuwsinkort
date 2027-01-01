import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { testTerugNaarLeeskaart } from "../tests/regressie/zoek-leeskaart-1674.mjs";
import { testZoekenVanuitArtikel } from "../tests/regressie/zoek-artikelfocus-1674.mjs";
import { frames, layoutStil } from "./hulp.mjs";

const fixture = JSON.parse(readFileSync("tests/regressie/fixtures/zoeken-1629.json", "utf8"));
const basis = JSON.parse(readFileSync("public/data.json", "utf8"));

async function zoekFixture(page) {
  await page.clock.setFixedTime(Date.parse(fixture.gegenereerd));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, ...fixture, filmpjes: [] } }));
  await page.goto("/#/");
}

for (const width of [375, 768]) {
  test.describe(`Zoeken met aanraking op ${width}px`, () => {
    test.use({ isMobile: true, hasTouch: true, viewport: { width, height: 800 } });

    test("houdt het mobiele zoekscherm bruikbaar bij minder schermruimte", async ({ page }) => {
      await zoekFixture(page);
      const knop = page.getByRole("button", { name: "Zoek", exact: true });
      await knop.tap();
      const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
      await expect(veld).toBeFocused();
      await expect(veld).toHaveAttribute("enterkeyhint", "search");
      await expect(page.locator("main")).toBeHidden();
      await expect(page.getByRole("group", { name: "Rubrieken", exact: true })).toHaveCount(0);

      // Benader de beschikbare hoogte boven een schermtoetsenbord.
      await page.setViewportSize({ width, height: 480 });
      await expect(veld).toBeInViewport({ ratio: 1 });
      await page.keyboard.insertText("vuurwerk");
      await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
      await veld.press("Enter");
      await expect(veld).not.toBeFocused();
      await expect(veld).toHaveValue("vuurwerk");
      await page.setViewportSize({ width, height: 800 });
      await page.getByRole("button", { name: "Sluiten", exact: true }).tap();
      await expect(veld).toBeHidden();
      await expect(knop).toBeFocused();
      await expect(page.locator("article.verhaal").first()).toBeVisible();
    });
  });
}

test("Desktopzoeken keert ook na een geopend zoekresultaat terug naar dezelfde leeskaart", async ({ page }) => {
  await testTerugNaarLeeskaart(page, zoekFixture);
});

test("Ctrl+K vanuit een artikel focust het lege desktopzoekveld", async ({ page }) => {
  await testZoekenVanuitArtikel(page, zoekFixture);
});

test("Rubrieksnelkeuzes werken met de pijltjestoetsen als zoek-extra niet laadt", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route(/\/zoek-extra[.-]/, (route) => route.abort());
  await zoekFixture(page);
  const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(page.getByRole("button", { name: "Zoeken", exact: true })).toBeVisible();
  const laadfout = page.waitForEvent("requestfailed", (request) => /\/zoek-extra[.-]/.test(request.url()));
  await page.keyboard.press("Control+k");
  await laadfout;
  await expect(veld).toBeFocused();
  const keuzes = page.getByRole("group", { name: "Rubrieken", exact: true }).getByRole("button");
  await page.keyboard.press("ArrowDown");
  await expect(keuzes.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(keuzes.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(keuzes.nth(1)).toHaveAttribute("aria-pressed", "true");
});

for (const width of [375, 768, 1280]) {
  for (const thema of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`Zoekstart op ${width}px, ${thema}, ${reducedMotion}, met toetsenbord`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ reducedMotion });
        await page.clock.install({ time: Date.parse(fixture.gegenereerd) });
        await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
        await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
        await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, ...fixture, filmpjes: [] } }));
        await page.goto("/#/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        const kaart = page.locator("article.verhaal").first();
        await expect(kaart).toBeVisible();
        const kop = await kaart.locator("h2").innerText();
        const desktop = width > 1020;
        const knop = page.getByRole("button", { name: desktop ? "Zoeken" : "Zoek", exact: true });
        const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
        await layoutStil(page);
        const plek = await page.evaluate((breed) => {
          if (breed) window.scrollTo(0, 330);
          return window.scrollY;
        }, desktop);

        if (desktop) {
          expect(plek).toBeGreaterThan(0);
          await page.keyboard.press("Control+k");
          await expect(veld).toHaveCSS("animation-name", reducedMotion === "reduce" ? "none" : "zoek-groei");
          if (reducedMotion !== "reduce") {
            await expect(veld).toHaveCSS("animation-duration", "0.24s");
            const groeitUitKnop = await veld.evaluate((el) => {
              const positie = el.getBoundingClientRect();
              const knop = document.querySelector(".zoek-knop").getBoundingClientRect();
              const matrix = new DOMMatrix(getComputedStyle(el).transform);
              const begin = new DOMMatrix(getComputedStyle(el).getPropertyValue("--zoek-groei"));
              return Math.abs(el.offsetWidth * begin.a - knop.width) < 1 &&
                Math.abs(positie.x + positie.width / 2 - matrix.e + begin.e - (knop.x + knop.width / 2)) < 1 &&
                Math.abs(positie.y + positie.height / 2 - matrix.f + begin.f - (knop.y + knop.height / 2)) < 1;
            });
            expect(groeitUitKnop).toBe(true);
          }
          await expect(kaart).toBeVisible();
          expect(await page.evaluate(() => scrollY)).toBe(plek);
        } else {
          for (let i = 0; i < 80 && !(await knop.evaluate((el) => el === document.activeElement)); i++) {
            await page.keyboard.press("Tab");
          }
          await expect(knop).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page.locator("main")).toBeHidden();
          await expect(page.getByRole("group", { name: "Rubrieken", exact: true })).toHaveCount(0);
        }

        await expect(veld).toBeFocused();
        await page.keyboard.type("vuurwerk");
        await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
        await expect(page).toHaveURL(/\?q=vuurwerk#\/$/);
        await page.keyboard.press("Control+a");
        await page.keyboard.press("Backspace");
        await expect(veld).toHaveValue("");
        await expect(page).not.toHaveURL(/\?q=/);
        if (desktop) {
          await expect(kaart.locator("h2")).toHaveText(kop);
          await frames(page);
          expect(await page.evaluate(() => scrollY)).toBe(plek);
          await page.keyboard.press("ArrowDown");
          const keuzes = page.getByRole("group", { name: "Rubrieken", exact: true }).getByRole("button");
          await expect(keuzes.nth(0)).toBeFocused();
          await page.keyboard.press("ArrowRight");
          await expect(keuzes.nth(1)).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(veld).toBeFocused();
          await expect(keuzes.nth(1)).toHaveAttribute("aria-pressed", "true");
          await expect(page.locator("#zoek-resultaten")).toBeVisible();
        } else await expect(page.locator("main")).toBeHidden();
        await page.keyboard.press("Escape");
        await expect(knop).toBeFocused();
        await expect(veld).toBeHidden();
        await expect(kaart).toBeVisible();
        if (desktop) expect(await page.evaluate(() => scrollY)).toBe(plek);
      });
    }
  }
}

test("Leeg desktopzoeken bedekt de actieve rubriektab niet bij verder tabben", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install({ time: Date.parse(basis.gegenereerd) });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, filmpjes: [] } }));
  await page.goto("/#/");
  const tabs = page.getByRole("tablist").first();
  await tabs.getByRole("tab", { name: "Tech & AI" }).click();
  await page.getByRole("button", { name: "Zoeken", exact: true }).click();
  const veld = page.getByRole("searchbox");
  await expect(veld).toBeFocused();
  const actief = tabs.getByRole("tab", { selected: true });
  for (let i = 0; i < 30 && !(await actief.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(actief).toBeFocused();
  await expect(actief).toHaveText(/Tech & AI/);
  await expect(veld).toBeHidden();
  expect(await actief.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
});

test("Desktopzoeken bewaart extra berichten en de positie bij losse tekens en wissen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: Date.parse(basis.gegenereerd) });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, filmpjes: [] } }));
  await page.goto("/#/");
  const kaarten = page.locator("article.verhaal");
  const meer = page.getByRole("button", { name: "Meer berichten tonen" });
  await expect(meer).toBeVisible();
  const eersteAantal = await kaarten.count();
  await meer.click();
  const aantal = await kaarten.count();
  expect(aantal).toBeGreaterThan(eersteAantal);
  await expect(page.locator('style[data-vite-dev-id$="/uitgesteld.css"]:not([media="not all"]), link[href*="/uitgesteld-"]:not([media="not all"])')).toBeAttached();
  await page.evaluate(async () => { await document.fonts.ready; });
  await kaarten.nth(eersteAantal + 1).scrollIntoViewIfNeeded();
  await layoutStil(page);
  const plek = await page.evaluate(() => scrollY);
  await page.keyboard.press("Control+k");
  const veld = page.getByRole("searchbox");
  for (const teken of ["!", "-"]) {
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText(teken);
    await expect(kaarten).toHaveCount(aantal);
    await expect(page.getByRole("group", { name: "Rubrieken", exact: true })).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBe(plek);
  }
  await page.keyboard.press("Z");
  await expect(page.locator("#zoek-resultaten")).toBeVisible();
  await expect(veld).toHaveValue("-Z");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await expect(kaarten).toHaveCount(aantal);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(plek);
  await layoutStil(page);
  const plekVoorSluiten = await page.evaluate(() => scrollY);
  await page.keyboard.insertText("9");
  await expect(page.locator("#zoek-resultaten")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(kaarten).toHaveCount(aantal);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(plekVoorSluiten);
});

test("Zoekgroei begint vóór de uitgestelde CSS en loopt door als die actief wordt", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    document.addEventListener("focusin", ({ target }) => {
      if (!target.matches(".zoek-invoer")) return;
      window.zoekAnimatie = target.getAnimations().find((a) => a.animationName === "zoek-groei");
      window.zoekAnimatie?.pause();
    });
  });
  const wachtOpKlik = Promise.withResolvers();
  await page.route(/\/(src\/uitgesteld\.css|assets\/uitgesteld-)/, async (route) => {
    await wachtOpKlik.promise;
    await route.continue();
  });
  await page.goto("/#/");
  try {
    await page.getByRole("button", { name: "Zoeken", exact: true }).click();
    await expect(page.getByRole("searchbox")).toBeFocused();
    await expect(page.locator(".zoek-snelkeuzes")).toHaveCSS("display", "block");
    expect(await page.evaluate(() => window.zoekAnimatie?.effect.getTiming().duration)).toBe(240);
  } finally {
    wachtOpKlik.resolve();
  }
  await expect(page.locator(".zoek-snelkeuzes")).toHaveCSS("display", "flex");
  expect(await page.evaluate(() => document.getAnimations().includes(window.zoekAnimatie))).toBe(true);
});

for (const doel of ["rubriektab", "artikellink"]) {
  test(`Ctrl+K werkt met toetsenbordfocus op een ${doel}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await zoekFixture(page);
    const element = doel === "rubriektab"
      ? page.getByRole("tablist").first().getByRole("tab", { selected: true })
      : page.locator("article.verhaal a[href]").first();
    await expect(element).toBeVisible();
    // Met Tab, zodat :focus-visible geldt zoals bij een echte toetsenbordgebruiker.
    for (let i = 0; i < 60 && !(await element.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(element).toBeFocused();
    expect(await element.evaluate((el) => !!el.closest("main") && el.matches(":focus-visible"))).toBe(true);
    // De uitgestelde CSS met de verbergregel moet actief zijn.
    await expect(page.locator('style[data-vite-dev-id$="/uitgesteld.css"]:not([media="not all"]), link[href*="/uitgesteld-"]:not([media="not all"])')).toBeAttached();
    await page.keyboard.press("Control+k");
    const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
    await expect(veld).toBeVisible();
    await expect(veld).toBeFocused();
  });
}
